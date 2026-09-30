# Go-live runbook

Production launch checklist — deploy both apps, set env vars, schedule the jobs, configure integrations, verify Shop Health, run one end-to-end order.

The apps are plain Next.js 16 on Node 22 and are **host-agnostic**: nothing in the code depends on a specific platform. The common checklist (§1–§6) applies everywhere; §7 has the host-specific steps for [Vercel](#vercel), [Docker / VPS (docker-compose)](#docker--vps-docker-compose) and [other Node hosts](#other-node-hosts-renderrailwayflynetlify).

| Doc                                                | Purpose                                                  |
| -------------------------------------------------- | -------------------------------------------------------- |
| [README](../README.md)                             | Domain rules (checkout, orders, notifications)           |
| [setup.md](setup.md)                               | Install, env vars, local dev                             |
| [architecture.md](architecture.md)                 | Stack, packages, boundaries                              |
| [website-audit.md](website-audit.md)               | Full QA pass after go-live smoke test                    |
| [engineering-handbook.md](engineering-handbook.md) | Standards, optimizations inventory, vibeCodingRules gaps |

---

## Launch readiness summary

| Criterion  | Status in codebase                                                                                                                                                |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Fast**   | Static/ISR pages (1h) with tag-based cross-app revalidation, CDN-cached catalog JSON, pre-sized R2 WebP, deferred hero video, idle prefetch, animations preserved |
| **Secure** | Server-side pricing, transactional + idempotent checkout, shared rate limits (MongoDB, optional Redis REST), encrypted integration secrets, RBAC on admin         |
| **Light**  | Client bundle split (`@store/shared` vs `@store/shared/server` — no Mongo in browser); auth proxy only on `/account/*`                                            |
| **Clean**  | CI: format check, typecheck, lint, Vitest, build; Admin Shop Health card surfaces misconfig before customers hit it                                               |

**You are ready to go public after:** env vars set for both apps, scheduled jobs running, order-index migration run, integrations filled, Shop Health clear (or only `info`), one real test order completes.

---

## Go-live flow

```mermaid
flowchart TD
  PROJ[Two app deployments + env vars] --> MIG[Run order index migration]
  MIG --> DEPLOY[Deploy storefront + admin]
  DEPLOY --> CRON[Schedule cron jobs]
  CRON --> INT[Admin Integrations + Settings]
  INT --> HEALTH[Shop Health all clear]
  HEALTH --> SMOKE[One E2E order + notifications]
  SMOKE --> MON[Uptime monitor + backups]
  MON --> LIVE[Public launch]
```

---

## 1. Hosting prerequisites (any host)

| Requirement              | Notes                                                                                                                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Node.js 22.x**         | `engines` pins `22.x`; use the same on your host (Docker images use `node:22-alpine`)                                                                                                    |
| **MongoDB replica set**  | Transactions need a replica set: MongoDB Atlas, or the single-node set in `docker-compose.yml`. Hosts without static egress IPs need Atlas Network Access `0.0.0.0/0` + a strong DB user |
| **Two deployments**      | Storefront (`apps/web`, port 3000) and Admin (`apps/admin`, port 3001) — separate origins                                                                                                |
| **HTTPS**                | Required for Auth.js secure cookies — terminate TLS at your host/edge/reverse proxy                                                                                                      |
| **S3-compatible bucket** | Cloudflare R2 / AWS S3 / MinIO: public base URL + API credentials. **CORS** must allow `PUT` with `Content-Type` from the admin origin — uploads go browser → bucket via presigned URLs  |
| **A scheduler**          | Something that can make an HTTPS request on a schedule — see [§6](#6-scheduled-jobs)                                                                                                     |

Admin uploads never pass through the app (presigned PUT), so hosts with small request-body limits (e.g. 4.5 MB on Vercel functions) are fine.

---

## 2. Environment variables (per app)

**Req** = required · **Rec** = recommended in production · **Opt** = optional. Integration values saved in **Admin → Settings → Integrations** win over env (env is the fallback). Full template: [.env.example](../.env.example).

### Both apps

| Variable                                                                                  |              Web              |                Admin                | Purpose                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------- | :---------------------------: | :---------------------------------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_SECRET`                                                                             |              Req              |                 Req                 | 32+ bytes — `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` (different value per app is fine)                                                                                                                   |
| `AUTH_URL`                                                                                | Req (`https://yourstore.com`) | Req (`https://admin.yourstore.com`) | Canonical origin per app                                                                                                                                                                                                                      |
| `AUTH_TRUST_HOST`                                                                         |         Req (`true`)          |            Req (`true`)             | Required behind any proxy / platform edge                                                                                                                                                                                                     |
| `MONGODB_URI`                                                                             |              Req              |                 Req                 | URI **with database name** in path; set for Build + Runtime                                                                                                                                                                                   |
| `REVALIDATE_SECRET`                                                                       |              Req              |                 Req                 | **Same value** — admin busts storefront cache via `POST /api/revalidate`. Without it storefront edits wait for the 1h TTL                                                                                                                     |
| `SETTINGS_ENCRYPTION_KEY`                                                                 |              Rec              |                 Rec                 | **Same value** — AES-256-GCM for integration secrets and admin 2FA secrets in Mongo (`enc:v2:<keyId>:…`). Rotate with `SETTINGS_ENCRYPTION_KEY_PREVIOUS` + `scripts/rotate-settings-key.mjs` ([runbook](#rotate-the-settings-encryption-key)) |
| `SETTINGS_ENCRYPTION_KEY_ID` / `SETTINGS_ENCRYPTION_KEY_PREVIOUS`                         |              Opt              |                 Opt                 | **Same values** — label for the current key (default: key fingerprint) / the key being rotated out (read-only, remove after rotation)                                                                                                         |
| `CLIENT_IP_HEADER`                                                                        |              Rec              |                 Rec                 | The one header your edge sets to the client IP (`x-vercel-forwarded-for`, `cf-connecting-ip`, `fly-client-ip`, `x-real-ip`, `x-forwarded-for`). Unset = default chain + warning                                                               |
| `REDIS_REST_URL` / `REDIS_REST_TOKEN`                                                     |              Opt              |                 Opt                 | Redis REST store (Upstash-compatible; `UPSTASH_REDIS_REST_*` aliases) for rate limits. Without it limits are shared through MongoDB                                                                                                           |
| `REQUEST_ID_HEADER`                                                                       |              Opt              |                 Opt                 | Header used as `requestId` in error logs (default chain: `x-request-id`, `x-vercel-id`, `cf-ray`, `x-amzn-trace-id`, `fly-request-id`)                                                                                                        |
| `NEXT_PUBLIC_STORE_TIME_ZONE` / `_CURRENCY` / `_CURRENCY_SYMBOL` / `_LOCALE` / `_COUNTRY` |              Opt              |                 Opt                 | Store locale, **build time**, same in both apps (defaults `Asia/Karachi` / `PKR` / `Rs` / `en-PK` / `PK`). Phone rules are implemented for `PK`                                                                                               |
| `ORDER_NUMBER_PREFIX`                                                                     |              Opt              |                 Opt                 | Order number prefix (default `IM` → `IM-2026-0001`)                                                                                                                                                                                           |
| `STOREFRONT_BASE_URL`                                                                     |              Rec              |                 Rec                 | Canonical storefront URL when **Settings → Site URLs** is empty; admin uses it as the revalidate target. `NEXT_PUBLIC_STOREFRONT_URL` / `NEXT_PUBLIC_SITE_URL` are equivalent fallbacks                                                       |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM`                       |              Rec              |                 Req                 | Staff alerts (web: order placed / chat) + password reset (admin), unless saved in Integrations                                                                                                                                                |
| `ADMIN_SITE_URL`                                                                          |              Rec              |                 Req                 | **Absolute** admin origin for links in staff alerts + password-reset emails (falls back to `AUTH_URL`; admin warns at boot when neither is an absolute URL, and reset emails are not sent without one)                                        |
| `STAFF_NOTIFY_EMAIL`                                                                      |              Opt              |                 Opt                 | Extra staff inbox (all active admin users already receive alerts)                                                                                                                                                                             |
| `AWS_S3_PUBLIC_URL_BASE` (+ `AWS_S3_ENDPOINT`, `AWS_S3_BUCKET`/`REGION`)                  |              Rec              |                 Rec                 | Read **at build** to pin CSP `img-src` / `media-src` / admin `connect-src` to your storage. Unset = common S3/R2 wildcards. `CSP_EXTRA_MEDIA_HOSTS` adds origins                                                                              |
| `OPENAI_API_KEY` / `GOOGLE_AI_API_KEY` / `ANTHROPIC_API_KEY` (+ `*_CHAT_MODEL`)           |              Opt              |                 Opt                 | Chat assistant (keys can also live in Admin → Chat)                                                                                                                                                                                           |
| `LOG_LEVEL` / `APP_NAME`                                                                  |              Opt              |                 Opt                 | Log verbosity; `app` field on each log line                                                                                                                                                                                                   |

### Storefront only (`apps/web`)

| Variable                                                                                                   | Req?                             | Purpose                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CRON_SECRET`                                                                                              | Req                              | Schedulers send `Authorization: Bearer $CRON_SECRET`; both jobs return 401 without it                                                                                    |
| `OTP_PROVIDER`                                                                                             | Rec                              | `connectivity-pk`. `console` is dev-only and **throws in production**                                                                                                    |
| `CONNECTIVITY_API_KEY` / `CONNECTIVITY_INSTANCE_ID` (or `CONNECTIVITY_SENDER_ID`) / `CONNECTIVITY_API_URL` | Req unless saved in Integrations | Connectivity.pk WhatsApp OTP gateway                                                                                                                                     |
| `OTP_GLOBAL_HOURLY_CAP`                                                                                    | Opt                              | Store-wide OTP sends per hour (default 300) — gateway cost guard                                                                                                         |
| `ORDER_RESERVATION_HOURS`                                                                                  | Opt                              | Unpaid bank-transfer hold before auto-cancel (default 48, 1–336)                                                                                                         |
| `ASSISTANT_DAILY_CAP` / `ASSISTANT_DAILY_PER_IP` / `ASSISTANT_DAILY_PER_CUSTOMER`                          | Opt                              | AI reply budgets (500 / 60 / 40)                                                                                                                                         |
| `ATLAS_SEARCH_ENABLED` / `MONGODB_SEARCH_INDEX`                                                            | Opt                              | Atlas Search (`products_search`); `false` forces regex                                                                                                                   |
| `MERCHANT_FEED_TOKEN`                                                                                      | Opt                              | Bearer for `GET /api/feeds/merchant`                                                                                                                                     |
| `CRON_HEARTBEAT_URL_<JOB>`                                                                                 | Opt                              | Heartbeat URL pinged (GET) after each successful run, e.g. `CRON_HEARTBEAT_URL_EXPIRE_ORDERS`, `CRON_HEARTBEAT_URL_HEALTH_DIGEST` (healthchecks.io / Better Stack style) |

### Admin only (`apps/admin`)

| Variable                                                                                                              | Req?                             | Purpose                             |
| --------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ----------------------------------- |
| `AWS_S3_BUCKET` / `AWS_S3_REGION` (`auto` for R2) / `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / `AWS_S3_ENDPOINT` | Req unless saved in Integrations | Media uploads (presigned PUT to R2) |

`NODE_ENV` and `NEXT_RUNTIME` are set by the runtime. `NEXT_OUTPUT=standalone` is set by the Dockerfiles (leave unset on Vercel).

---

## 3. Admin configuration (before launch)

Work through in order. **Dashboard → Shop Health** should trend toward all clear.

| #   | Location                     | Action                                                                                         |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------------- |
| 1   | **Settings → Site URLs**     | Public storefront URL (`publicSiteUrl`) — also the admin → storefront revalidate target        |
| 2   | **Settings → Store details** | Site name, tagline, logos, favicons                                                            |
| 3   | **Settings → Contact**       | Support phone, WhatsApp (customer link), email, address, hours                                 |
| 4   | **Settings → Payments**      | Enable bank transfer and/or COD; bank name + account/IBAN; COD %                               |
| 5   | **Settings → Delivery**      | Courier fee + free-delivery threshold                                                          |
| 6   | **Settings → Policies**      | Return + privacy HTML (checkout modals), moneyback days                                        |
| 7   | **Settings → Integrations**  | Connectivity.pk OTP key + instance ID, SMTP, staff notify email, admin URL, R2 storage, pixels |
| 8   | **Catalog**                  | Active categories, products with images + in-stock variants ([catalog.md](catalog.md))         |
| 9   | **Team**                     | Active admin users with correct emails for staff alerts                                        |

### Shop Health — resolve before launch

| Check ID                                        | Severity  | Fix                                                  |
| ----------------------------------------------- | --------- | ---------------------------------------------------- |
| `settings-storefront-url-local`                 | error     | Save the live URL under Site URLs                    |
| `settings-no-contact`                           | error     | Add a support phone / WhatsApp / email               |
| `payments-none-enabled`                         | error     | Enable at least one payment method (bank and/or COD) |
| `payments-bank-details-missing`                 | warn      | Bank name + account when bank transfer on            |
| `notify-smtp-missing`                           | warn      | SMTP host + user + password                          |
| `notify-admin-url-missing`                      | warn      | `ADMIN_SITE_URL` in Integrations or env              |
| `storage-not-ready`                             | error     | Complete R2 credentials                              |
| `catalog-empty`                                 | error     | Add at least one active product                      |
| Catalog hygiene (no images, no variants, stock) | warn/info | Fix in Products / Inventory                          |

Shop Health does not check OTP delivery — verify it in the smoke test.

---

## 4. Payments

Bank transfer and cash on delivery only. All online card / PayFast / Rapid Gateway / Stripe code, webhooks, settings and env vars were removed. Legacy orders stored with `card` display **“Message us to pay”**.

---

## 5. Build and deploy

```bash
# From repo root — same steps as CI
npm run format:check && npm run typecheck && npm run lint && npm test && npm run build

# Existing database — run in this order (take a backup first; every step is idempotent and has --dry-run):
node scripts/migrate-customer-phones.mjs --dry-run      # 1. merge duplicate customers (same phone)
node scripts/migrate-customer-phones.mjs
node scripts/backfill-product-price-summary.mjs         # 2. Product.minPriceRupees / maxPriceRupees for the price sort
node scripts/backfill-phone-digits.mjs --dry-run        #    Order / Customer `phoneDigits` for the admin phone search
node scripts/backfill-phone-digits.mjs
npm run db:indexes:dry                                   # 3. review the index diff for every model
npm run db:indexes                                       #    create / replace indexes (incl. unique customer phone); seeds order counters
npm run db:indexes -- --drop-extra                       #    optional: drop indexes no schema declares (old AnalyticsEvent / Product / Order ones)
node scripts/migrate-inquiry-messages.mjs --dry-run     # 4. move embedded chat history into `inquirymessages`
node scripts/migrate-inquiry-messages.mjs
```

The rate-limit collection (`ratelimitbuckets`) creates its own TTL index on first use.

**Chat message migration** (`scripts/migrate-inquiry-messages.mjs`): chat messages now live in the `inquirymessages` collection instead of the embedded `inquiries.messages` array. The script creates the `{ inquiryId, createdAt, _id }` index, copies every embedded message by its original `_id` (idempotent upserts — safe to re-run), sets `messageCount` / `messagesMigratedAt`, and clears the embedded array only after the copy succeeded (`--keep-embedded` skips the clear, `--batch=N` sets threads per batch, default 100). It can run before or after deploying this code and while traffic is live: the apps read-merge both sources for any thread not yet migrated and migrate a thread lazily on its next message. Exit code 3 means some threads changed during the run — run it again.

**Indexes** (`npm run db:indexes`, `scripts/sync-indexes.mjs`): `autoIndex` is off in production, so indexes are never created implicitly — run this after every deploy that changes a schema index (and once now). It imports every Mongoose model from `@store/db` (models added later are picked up automatically), and per model creates missing indexes and replaces indexes whose options changed (e.g. `customers.phoneNumber` becoming unique — if the build fails on duplicate data the old index is restored and the script exits non-zero). Indexes in the DB that no schema declares are only **reported** unless you pass `--drop-extra` (Atlas Search indexes are never touched). `--model=Order,Customer` limits the run. It also folds in the old order migration: drops the legacy global `orders.idempotencyKey_1` once the per-customer `{ customerId, idempotencyKey }` index exists and seeds the per-year order-number counter (`scripts/migrate-order-indexes.mjs` still works for existing runbooks).

**Customer phones** (`scripts/migrate-customer-phones.mjs`): customers are unique by canonical phone (`+92…`). The script groups customers by normalised phone, keeps the oldest, re-points every `customerId` reference (orders, reviews, returns, stock alerts — any model with a `customerId` path), folds loyalty accounts (balances summed, histories merged) and chat threads (messages moved), merges profile fields, deletes the duplicates and normalises the kept phone. `--create-index` builds the unique index right after. Sign-in and admin "create customer" are race-safe once the index exists (upsert + duplicate-key re-read).

**Product price summary** (`scripts/backfill-product-price-summary.mjs`): the storefront price sort uses the stored `Product.minPriceRupees` (indexed). Product middleware keeps it current on every variant write; run the backfill once so existing products sort correctly (products without it sort first on "price: low to high" until backfilled).

**Phone search digits** (`scripts/backfill-phone-digits.mjs`): admin order / customer search matches the last 10 digits of any typed number through the indexed `phoneDigits` field (`Order.phoneDigits[]` = customer + recipient phones, `Customer.phoneDigits`). Schema hooks keep it current on new writes; run the backfill once so older orders and customers are found by phone (then `npm run db:indexes` for the `phoneDigits_1` indexes).

| App            | Post-deploy                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------- |
| `@store/web`   | Verify CSP allows your storage/CDN host; `GET /api/health` returns `{ ok: true, db: "up" }`       |
| `@store/admin` | Restrict admin origin; no public indexing; test one image upload (bucket CORS); `GET /api/health` |

### Hero video

The storefront defers the hero video (`preload="none"`, attached after load + idle, skipped on Save-Data / 2g / 3g / reduced motion) and shows the default banner until the first frame. Before uploading a new clip: `npm run optimize:video -- <file> [--upload]` (Full HD, CRF 25 film tune, 2s GOP, 4 Mbps peak, no audio, no sharpening).

---

## 6. Scheduled jobs

Storefront endpoints, plain HTTPS `GET` with `Authorization: Bearer $CRON_SECRET` — any scheduler works. All are safe to run more often than listed or to overlap: `expire-orders` claims each order atomically (and re-checks the deadline), `seo-reconcile` recomputes and overwrites derived stats, `loyalty-expiry` replays each ledger FIFO (points already expired are never debited twice) and debits with a conditional update. `seo-reconcile` also expires the `catalog` cache tag, so keep it about daily.

| Job                            | Recommended schedule (UTC)    | What it does                                                                                                                                                                                                                                |
| ------------------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/cron/expire-orders`  | hourly (`5 * * * *`)          | Cancel unpaid bank-transfer orders past `ORDER_RESERVATION_HOURS`; releases stock, offer usage and redeemed points                                                                                                                          |
| `GET /api/cron/seo-reconcile`  | daily (`0 21 * * *`)          | Refresh intent-landing `SeoSurface` stats and the catalog cache                                                                                                                                                                             |
| `GET /api/cron/loyalty-expiry` | daily (`15 22 * * *`)         | Debit unspent loyalty points older than **Settings → Loyalty → Points expire after (months)** (oldest first); skipped while the setting is `0` (never)                                                                                      |
| `GET /api/cron/notifications`  | every 15 min (`*/15 * * * *`) | Retry failed customer WhatsApp / staff email sends from the `NotificationOutbox` (5 min → 6 h backoff, 6 tries); each row is leased so overlapping runs never double-send                                                                   |
| `GET /api/cron/health-digest`  | daily (`0 3 * * *`)           | Email staff a health digest: orders confirmed > 24h, awaiting payment / COD confirmation > 24h, low stock, failed notifications, OTP failure rate, and scheduled jobs that haven't succeeded in 26h. `?dryRun=1` returns it without sending |

Scheduler options (pick one per deployment — running two is harmless):

| Option                                         | Setup                                                                                                                                                                             |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **GitHub Actions** (any host)                  | `.github/workflows/scheduled-jobs.yml` — set repo **variable** `STOREFRONT_URL` and **secret** `CRON_SECRET`. Skips cleanly until both are set; runs can be delayed a few minutes |
| **System cron / any job runner** (any host)    | `STOREFRONT_URL=https://yourstore.com CRON_SECRET=… node scripts/run-cron.mjs expire-orders` — Node built-ins only, exits non-zero on failure so the scheduler can alert          |
| **Vercel Cron** (Vercel only)                  | `apps/web/vercel.json` — an optional adapter. Hobby allows once-per-day crons only, so it runs `expire-orders` daily; add GitHub Actions for hourly                               |
| **Platform cron** (Render / Railway / Fly / …) | A cron job/service running `node scripts/run-cron.mjs <job>`, or `curl -fsS -H "Authorization: Bearer $CRON_SECRET" "$STOREFRONT_URL/api/cron/<job>"`                             |

Example crontab on a VPS:

```cron
5 * * * *  cd /srv/store && STOREFRONT_URL=https://yourstore.com CRON_SECRET=… node scripts/run-cron.mjs expire-orders
0 21 * * * cd /srv/store && STOREFRONT_URL=https://yourstore.com CRON_SECRET=… node scripts/run-cron.mjs seo-reconcile
15 22 * * * cd /srv/store && STOREFRONT_URL=https://yourstore.com CRON_SECRET=… node scripts/run-cron.mjs loyalty-expiry
*/15 * * * * cd /srv/store && STOREFRONT_URL=https://yourstore.com CRON_SECRET=… node scripts/run-cron.mjs notifications
0 3 * * *  cd /srv/store && STOREFRONT_URL=https://yourstore.com CRON_SECRET=… node scripts/run-cron.mjs health-digest
```

On Vercel Hobby the `notifications` cron runs once a day — add the GitHub Actions workflow (or any 15-minute scheduler) so failed WhatsApp / email sends are retried within minutes.

**Run records and heartbeats.** Every cron run writes a `CronRun` row (kept 30 days); the daily health digest flags any job whose last success is older than 26h. For alerting that doesn't depend on the digest itself, set `CRON_HEARTBEAT_URL_<JOB>` (job upper-cased, `-` → `_`) to a healthchecks.io-style URL — the storefront GETs it after each successful run, and the monitor alerts when pings stop. Set one at least for `HEALTH_DIGEST` and `EXPIRE_ORDERS`.

---

## 7. Hosting

### Caching on multiple instances

Next's data cache / ISR (`unstable_cache`, `revalidateTag`, page ISR) lives **per instance** unless the platform provides a shared cache (Vercel does). A **single instance** (one container, one VPS process) works as-is. If you run **several instances** of the same app on a self-managed host, configure a shared [`cacheHandler`](https://nextjs.org/docs/app/api-reference/config/next-config-js/incrementalCacheHandlerPath) (e.g. Redis) in `next.config.ts` — otherwise admin edits revalidate only the instance that received `POST /api/revalidate` and others serve stale pages until their TTL (≤ 1h). Rate limits are already shared (MongoDB / Redis REST).

### Vercel

| Step           | Notes                                                                                                                                                 |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Projects       | Two projects: Root Directory `apps/web` and `apps/admin`. Node.js Version 22.x (Settings → General)                                                   |
| Skipped builds | Both `vercel.json` files set `ignoreCommand: npx turbo-ignore@2 <package>`                                                                            |
| Env            | §2 for **Build + Runtime**; `CLIENT_IP_HEADER=x-vercel-forwarded-for`, `REQUEST_ID_HEADER=x-vercel-id`                                                |
| Region         | `vercel.json` sets **no** `regions` — set **Settings → Functions → Region** close to your Atlas cluster in both projects                              |
| Scheduler      | `apps/web/vercel.json` crons (daily on Hobby) and/or GitHub Actions for hourly `expire-orders`                                                        |
| Plan           | **Hobby is non-commercial only** — a store taking orders should be on **Pro** (Hobby also allows 1 concurrent build: deploy apps one after the other) |
| Rollback       | Promote the previous deployment                                                                                                                       |

### Docker / VPS (docker-compose)

`apps/web/Dockerfile` and `apps/admin/Dockerfile` are multi-stage (`turbo prune --docker` → `npm ci` → `next build` with `NEXT_OUTPUT=standalone` → `node:22-alpine` runtime as a non-root user, `HEALTHCHECK` on `/api/health`). `docker-compose.yml` runs both plus MongoDB 7 as a single-node replica set (`rs0`, initiated by its health check) so transactions work.

```bash
cp .env.example .env.local        # fill it in; add WEB_AUTH_URL / ADMIN_AUTH_URL
docker compose --env-file .env.local up -d --build
docker compose ps                 # web/admin become "healthy" once Mongo answers
```

| Topic       | Notes                                                                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build args  | `NEXT_PUBLIC_*` and the storage vars for the CSP are baked in at **build** — compose passes them from `--env-file`. Rebuild after changing them                                       |
| Runtime env | `env_file: .env.local`; compose sets `MONGODB_URI` (bundled `mongo`, or `COMPOSE_MONGODB_URI`), `AUTH_TRUST_HOST=true`, and per-app `AUTH_URL` from `WEB_AUTH_URL` / `ADMIN_AUTH_URL` |
| TLS + proxy | Put Caddy / nginx / Traefik in front of 3000/3001 for HTTPS and set `CLIENT_IP_HEADER` to the header it sets (nginx: `proxy_set_header X-Real-IP $remote_addr;` → `x-real-ip`)        |
| Mongo       | Bound to `127.0.0.1:27017`, data in the `mongo-data` volume. Back it up (`mongodump`), or use Atlas via `COMPOSE_MONGODB_URI`                                                         |
| Scheduler   | Host crontab with `scripts/run-cron.mjs` (above) or GitHub Actions                                                                                                                    |
| Scaling     | One container per app works as-is; for several replicas see [Caching on multiple instances](#caching-on-multiple-instances)                                                           |
| Rollback    | Re-deploy the previous image tag (`docker compose up -d` with the old tag)                                                                                                            |

Single images without compose: `docker build -f apps/web/Dockerfile -t store-web .` then `docker run --env-file .env.local -p 3000:3000 store-web`.

### Other Node hosts (Render/Railway/Fly/Netlify)

| Host        | Build / start                                                                                                                                                   | Scheduler                                                                         | `CLIENT_IP_HEADER`                 |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------- |
| **Render**  | Docker service per app (`apps/<app>/Dockerfile`, context = repo root), or Node: build `npm ci && npm run build:web`, start `npm run start:web` (same for admin) | Render Cron Job running `node scripts/run-cron.mjs <job>`, or GitHub Actions      | `x-forwarded-for` (Render sets it) |
| **Railway** | Service per app from the Dockerfile (set the Dockerfile path per service)                                                                                       | Railway cron service running `node scripts/run-cron.mjs <job>`, or GitHub Actions | `x-real-ip` / `x-forwarded-for`    |
| **Fly.io**  | `fly launch` per app with the Dockerfile (`--dockerfile apps/web/Dockerfile`, internal port 3000 / 3001)                                                        | GitHub Actions, or a scheduled Machine running `run-cron.mjs`                     | `fly-client-ip`                    |
| **Netlify** | Next.js runtime, base directory `apps/web` / `apps/admin`, build `npm run build`                                                                                | GitHub Actions (or a Netlify Scheduled Function calling the endpoint)             | `x-nf-client-connection-ip`        |

Set every §2 variable for build **and** runtime, keep Node 22, and point `/api/health` at the host's health check where supported.

---

## 8. Smoke test (mandatory)

Run on **production URLs** with a real phone number.

### Storefront

| Step | Verify                                                                                         |
| ---- | ---------------------------------------------------------------------------------------------- |
| 1    | Home → category → PDP loads; filters work; scroll reveals animate                              |
| 2    | Add to cart → cart page → checkout                                                             |
| 3    | Sign in via phone OTP — code arrives on **WhatsApp**                                           |
| 4    | Place **COD** order → success page → account order detail                                      |
| 5    | Place **bank transfer** order → `pending-payment`; WhatsApp screenshot to contact number works |
| 6    | Cancel the `pending-payment` order from the account page                                       |
| 7    | Open chat → send message → staff receives email (if SMTP configured)                           |

### Admin

| Step | Verify                                                                     |
| ---- | -------------------------------------------------------------------------- |
| 1    | Dashboard Shop Health — no `error` items                                   |
| 2    | New order appears in Orders; status stepper works                          |
| 3    | Bank transfer: confirm payment → `confirmed`                               |
| 4    | Edit a product price → storefront shows it on next load (revalidate works) |
| 5    | Upload an image and a video (presigned R2 PUT)                             |
| 6    | Password reset email delivers (SMTP)                                       |

### Notifications matrix

Staff get email (SMTP); customers get WhatsApp order updates through the same Connectivity.pk gateway as sign-in codes (**Settings → Customer Notifications** — toggle, editable `{{placeholder}}` templates with preview; nothing is sent until Connectivity.pk is configured). Failed sends on either channel are queued in `NotificationOutbox` and retried by `/api/cron/notifications`.

| Event                                                        | Staff email                                            | Customer WhatsApp                                   |
| ------------------------------------------------------------ | ------------------------------------------------------ | --------------------------------------------------- |
| Order placed                                                 | All active admins + `staffNotifyEmail` + support email | "Placed" template                                   |
| Confirmed (bank transfer verified / COD confirmed)           | Same                                                   | "Confirmed"                                         |
| Packed                                                       | Same                                                   | "Packed" — only when enabled                        |
| Dispatched                                                   | Same                                                   | "Dispatched" with courier, tracking number and link |
| Delivered / refunded                                         | Same                                                   | "Delivered" / "Refunded"                            |
| Cancelled (staff, customer, or payment/confirmation expired) | Same                                                   | "Cancelled" with the reason                         |
| Customer uploaded a bank-transfer screenshot                 | Same (with screenshot link + reference)                | —                                                   |
| Customer chat message / inquiry escalated                    | Same                                                   | —                                                   |
| Agent reply                                                  | —                                                      | —                                                   |

Smoke test: place a test order with your own WhatsApp number and check the "placed" message arrives; move it through Confirmed → Dispatched (with a courier + tracking number) and check the tracking link opens the right courier page (the seeded courier URLs in **Settings → Delivery** are marked "verify").

### Email deliverability (SPF, DKIM, DMARC)

Staff alerts and password resets go out through your SMTP host with the store name as the From name and the support email (**Settings → Contact**) as Reply-To. Without DNS authentication they land in spam — set these on the domain of the `SMTP_FROM` address before launch:

| Record | Where                            | Value (example)                                                                                                  |
| ------ | -------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| SPF    | `TXT` on the sending domain      | `v=spf1 include:_spf.google.com ~all` (Google Workspace) — use your SMTP provider's include; one SPF record only |
| DKIM   | `TXT` at `<selector>._domainkey` | Generate in the SMTP provider (Google Admin → Apps → Gmail → Authenticate email) and publish the key it shows    |
| DMARC  | `TXT` at `_dmarc.<domain>`       | Start with `v=DMARC1; p=none; rua=mailto:dmarc@<domain>`; move to `p=quarantine` once reports look clean         |

Verify by sending a password-reset email to a Gmail address → **Show original**: SPF, DKIM and DMARC should all say `PASS`. SMTP connection, greeting and socket timeouts are 10 s, so a slow mail host never stalls a request.

---

## 9. Security verification (quick)

| Check                     | How                                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Prices not client-trusted | Tamper cart in DevTools → server rejects or recalculates on place order                                       |
| Offers                    | Expired/ineligible offer IDs rejected; usage counts atomic                                                    |
| Checkout spam             | 5 placements / 15 min; max 3 open unpaid orders; idempotency key required                                     |
| OTP abuse                 | 6th send from one IP within 15 min → 429; number outside `STORE_COUNTRY` (PK) rejected                        |
| Admin RBAC                | Support staff cannot mutate catalog without permission                                                        |
| Sessions                  | Password change invalidates existing admin sessions                                                           |
| Headers                   | CSP, HSTS (prod), `X-Frame-Options: DENY`; API responses `Cache-Control: no-store` unless public catalog JSON |
| Secrets                   | Cron / revalidate endpoints return 401 without the bearer secret                                              |

Full pass: [website-audit.md](website-audit.md).

---

## 10. Performance verification (quick)

| Check       | Expected                                                                                                          |
| ----------- | ----------------------------------------------------------------------------------------------------------------- |
| Navigation  | Progress bar + route cross-fade (not removed)                                                                     |
| Scroll      | `.reveal` elements animate in; watchdog shows stuck elements after 4s                                             |
| Cache       | Category/PDP HTML served from cache on repeat (Vercel: `x-vercel-cache: HIT`; self-hosted: `x-nextjs-cache: HIT`) |
| Images      | WebP straight from object storage (no `/_next/image`)                                                             |
| Hero video  | Not requested until after load; never on Save-Data / slow networks                                                |
| Chat/search | Deferred ~1.5s after idle on first paint                                                                          |

---

## 11. Post-launch monitoring

| Signal                  | Action                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Uptime                  | Point a free monitor (UptimeRobot / Better Stack) at `GET /api/health` (503 when Mongo is down)                                                                                                                                                                                                                                                                                                                                                                                         |
| Server errors           | `onRequestError` in both apps logs structured JSON with `requestId` from `REQUEST_ID_HEADER` (default chain `x-request-id` → `x-vercel-id` → `cf-ray` → `x-amzn-trace-id` → `fly-request-id` → UUID). Search it in your host's logs                                                                                                                                                                                                                                                     |
| Browser errors          | Uncaught client errors / unhandled rejections / error-boundary renders are beaconed to `POST /api/client-errors` in each app and logged as `"client error"` warn lines (`clientError.message/stack/digest`, `path` without query, `ua`, `requestId`). Max 5 per page load, 20 per IP per 10 min                                                                                                                                                                                         |
| Backups                 | `.github/workflows/db-backup.yml` dumps Mongo nightly, encrypts it with `age` and uploads to R2 `backups/` — set repo secrets `BACKUP_MONGODB_URI`, `BACKUP_R2_ENDPOINT`, `BACKUP_R2_BUCKET`, `BACKUP_R2_ACCESS_KEY_ID`, `BACKUP_R2_SECRET_ACCESS_KEY` (job skips until configured) plus `BACKUP_AGE_RECIPIENT` (job fails without it); optional `BACKUP_RETENTION_DAYS` (default 30). See [Backups: encryption, retention, restore drill](#backups-encryption-retention-restore-drill) |
| Dependencies            | Dependabot (`.github/dependabot.yml`) — weekly npm, monthly Actions                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Shop Health warnings    | Fix in Admin before they become customer-facing                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| OTP failures            | Connectivity.pk balance / key / instance ID; `global-limit-reached` → raise `OTP_GLOBAL_HOURLY_CAP`                                                                                                                                                                                                                                                                                                                                                                                     |
| Daily health digest     | `/api/cron/health-digest` emails every active team member at ~08:00 PKT — stuck orders, low stock, failed notifications, OTP failure rate (daily `opscounters`), stale cron jobs. Add `CRON_HEARTBEAT_URL_*` for independent job alerts                                                                                                                                                                                                                                                 |
| Admin sign-in           | Audit log (Admin → Activity, resource "auth") records sign-in success / failure, own email / password changes, password reset request / completion, 2FA on / off, and media uploads / deletes. Repeated failures lock the email progressively (1 min doubling to 1 h)                                                                                                                                                                                                                   |
| Mongo connection errors | Atlas Network Access + URI database name; 5s timeouts fail fast                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Rate limit 429s         | Check `CLIENT_IP_HEADER` matches your proxy (a wrong header can key everyone on one IP); tune limits in code if shared-NAT false positives                                                                                                                                                                                                                                                                                                                                              |

### Admin sign-in security

- **Two-factor sign-in (TOTP):** each admin enables it in **Account → Two-factor sign-in** (authenticator app via the `otpauth://` link or the manual key; 8 one-time recovery codes shown once). Owners can require it per role in **Account → Team two-factor policy** (`security.require2faForRoles`); members in a required role who haven't enrolled can only reach their account page until they do. Needs `SETTINGS_ENCRYPTION_KEY` (secrets are stored encrypted). Lost phone + no recovery codes: an owner can't disable another member's 2FA from the UI — clear `twoFactorEnabled` / `twoFactorSecret` on that `users` document directly.
- **Passwords:** new passwords (account, reset, team invite) must be 12+ characters and not a common / trivially guessable password. Existing passwords keep working until changed. Changing your own email or password requires the current password.
- **Lockout:** besides the per-IP+email rate limit, each email is locked progressively after 5 consecutive failures (1 min, doubling to 1 h; resets after a quiet day). The login page shows a generic "too many attempts" message, identical for unknown emails.

### Rotate the settings encryption key

1. Generate a new key: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
2. On **both** apps set `SETTINGS_ENCRYPTION_KEY_PREVIOUS` = the old key, `SETTINGS_ENCRYPTION_KEY` = the new key (optionally `SETTINGS_ENCRYPTION_KEY_ID`, e.g. `2026-10`), and redeploy. Reads accept `enc:v1` and `enc:v2` values under either key; new writes use the new key.
3. `node scripts/rotate-settings-key.mjs --dry-run`, then without `--dry-run` — re-encrypts integration secrets and admin 2FA secrets under the new key (and encrypts any legacy plaintext secrets). It exits non-zero listing anything it couldn't decrypt.
4. Remove `SETTINGS_ENCRYPTION_KEY_PREVIOUS` from both apps and redeploy.

### Backups: encryption, retention, restore drill

**One-time setup**

1. On a trusted machine: `age-keygen -o backup-key.txt`. It prints the public key (`age1…`); the file holds the private key (`AGE-SECRET-KEY-…`).
2. Store `backup-key.txt` **offline** (password manager attachment + an offline copy). Never commit it or add it to GitHub/the host — anyone holding it plus R2 read access can read every customer record.
3. GitHub → Settings → Secrets and variables → Actions: add secret `BACKUP_AGE_RECIPIENT` = the `age1…` public key, alongside the `BACKUP_MONGODB_URI` / `BACKUP_R2_*` secrets. Optionally add repository variable `BACKUP_RETENTION_DAYS` (default `30`).
4. Run the workflow once via **Run workflow** and confirm `backups/backup-<stamp>.archive.gz.age` appears in the bucket.

The job skips while `BACKUP_MONGODB_URI` is empty; once it is set, a missing `BACKUP_AGE_RECIPIENT` fails the run with an `::error::` and nothing is uploaded. After each upload, objects under `backups/` older than `BACKUP_RETENTION_DAYS` are deleted (never the one just uploaded). Alternative: set a large `BACKUP_RETENTION_DAYS` and add an R2 **lifecycle rule** (bucket → Settings → Object lifecycle rules → prefix `backups/`, delete after N days) — R2 then enforces retention even if the workflow stops running.

**Restore drill (run quarterly, and before relying on the backups)**

```bash
# 1. Download the latest archive (R2 S3 API credentials with read access)
aws s3 ls "s3://$BUCKET/backups/" --endpoint-url "$R2_ENDPOINT" | sort | tail -n 3
aws s3 cp "s3://$BUCKET/backups/backup-<stamp>.archive.gz.age" . --endpoint-url "$R2_ENDPOINT"

# 2. Decrypt with the offline private key
age -d -i backup-key.txt -o backup.archive.gz backup-<stamp>.archive.gz.age

# 3. Restore into a scratch database (never over production)
mongorestore --uri="$SCRATCH_URI" --gzip --archive=backup.archive.gz \
  --nsFrom='<prodDb>.*' --nsTo='restore_drill.*'
#   (or only some collections: --nsInclude='<prodDb>.orders')

# 4. Verify counts against production
mongosh "$SCRATCH_URI" --quiet --eval 'const d = db.getSiblingDB("restore_drill"); ["orders", "customers", "products"].forEach((c) => print(c, d[c].countDocuments()))'
mongosh "$PROD_READONLY_URI" --quiet --eval '["orders", "customers", "products"].forEach((c) => print(c, db[c].countDocuments()))'

# 5. Clean up
mongosh "$SCRATCH_URI" --quiet --eval 'db.getSiblingDB("restore_drill").dropDatabase()'
rm -f backup.archive.gz backup-*.archive.gz.age
```

Counts should match, give or take documents created since the dump time. For a real recovery, run the same restore against production without `--nsFrom/--nsTo` (add `--drop` only after the archive has been verified in a scratch DB).

---

## 12. Rollback

| Scenario          | Action                                                                                                                                              |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bad deploy        | Vercel: promote the previous deployment · Docker: redeploy the previous image tag · other hosts: roll back to the previous release                  |
| Payment misconfig | Disable the affected method in Settings → Payments                                                                                                  |
| OTP cost spike    | Lower `OTP_GLOBAL_HOURLY_CAP`; rotate the Connectivity.pk key                                                                                       |
| Notification spam | Clear SMTP / staff notify email in Integrations; fix; re-enable                                                                                     |
| Catalog mistake   | Archive product in Admin — hidden from storefront on next request                                                                                   |
| Data loss         | Decrypt the latest `backups/*.age` archive (`age -d -i key.txt`) and restore it with `mongorestore --gzip --archive` — see the restore drill in §11 |

---

## Troubleshooting (production)

| Symptom                               | Likely cause                                                                                                    | Fix                                                                                                      |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Build fails during static generation  | Rare — loaders fall back without Mongo                                                                          | Check build logs; CI builds with a dummy URI                                                             |
| Customer OTP fails                    | Connectivity.pk not configured, or `OTP_PROVIDER=console`                                                       | Integrations → WhatsApp OTP Gateway                                                                      |
| Admin edits not visible on storefront | `REVALIDATE_SECRET` differs / missing, Site URLs empty, or several self-hosted instances without a shared cache | Same secret in both apps; set Site URLs; see §7 caching                                                  |
| Crons return 401                      | `CRON_SECRET` missing on the web app, or scheduler secret differs                                               | Set the same value in both places and redeploy                                                           |
| Admin upload fails (CORS / CSP)       | Bucket CORS missing admin origin, or storage host not in the build-time CSP                                     | Allow `PUT` + `Content-Type` from the admin origin; set `AWS_S3_*` / `CSP_EXTRA_MEDIA_HOSTS` and rebuild |
| No staff email                        | SMTP host/user/password missing                                                                                 | Integrations + Shop Health                                                                               |
| Slow first requests                   | App region far from the database                                                                                | Deploy near your Atlas region (Vercel: Settings → Functions → Region)                                    |
| Blank reveals on first paint          | JS disabled or extreme blocker                                                                                  | Normal with `no-js` stripped by `RevealRoot`                                                             |
