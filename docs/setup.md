# Setup & Onboarding

Zero-to-running guide for the Ibrahim Mobiles monorepo.

---

## Prerequisites

| Tool        | Requirement                                                  |
| ----------- | ------------------------------------------------------------ |
| **Node.js** | 22.x (see `.nvmrc` / `.node-version`; `engines` pins `22.x`) |
| **npm**     | 10+                                                          |
| **Git**     | Recent stable                                                |
| **MongoDB** | Atlas cluster or local                                       |

Optional for production parity:

- Cloudflare R2 (or any S3-compatible) credentials (images and uploads)
- SMTP (admin password reset + staff email alerts)
- OpenAI, Google AI or Anthropic key (chat assistant)
- Connectivity.pk WhatsApp gateway account (production OTP)
- Docker (optional) — `docker compose up -d mongo` for a local MongoDB replica set
- A Redis REST store (optional — rate limits are shared through MongoDB by default)

Checkout is bank transfer and/or COD only (online card gateways were removed). In local dev, OTP codes print to the `@store/web` terminal (console provider).

---

## Boot sequence

```mermaid
flowchart TD
  CLONE[Clone + npm install] --> ENV[Copy .env.local]
  ENV --> MONGO[MongoDB URI + IP allowlist]
  MONGO --> DEV[npm run dev]
  DEV --> ADMIN[Admin :3001 sign-in]
  ADMIN --> SETTINGS[Fill settings tabs]
  SETTINGS --> CATALOG[Create catalog]
  CATALOG --> TEST[Storefront :3000 smoke test]
  TEST --> GOLIVE[go-live.md production checklist]
```

**Production launch:** follow [go-live.md](go-live.md) after local smoke test passes.

---

## 1. Clone and install

```bash
git clone <repository-url>
cd ibrahimMobiles
npm install
```

---

## 2. Environment variables

```bash
cp .env.example .env.local
```

Production (configure in **Admin → Settings → Integrations** + deploy env):

| Area        | Required for                                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------------------------- |
| **OTP**     | Connectivity.pk WhatsApp gateway — Integrations or `CONNECTIVITY_*` env                                             |
| **SMTP**    | Admin password reset + staff email alerts (Gmail / Google Workspace / any SMTP host) — Integrations or `SMTP_*` env |
| **Storage** | Cloudflare R2 (S3-compatible) uploads — Integrations or `AWS_S3_*` env                                              |

Integration env vars in `.env.example` are bootstrap fallbacks only. `AUTH_*`, `MONGODB_URI`, `REVALIDATE_SECRET`, `CRON_SECRET`, `SETTINGS_ENCRYPTION_KEY`, `CLIENT_IP_HEADER` and `REDIS_REST_*` must stay on the host. Per-app production lists: [go-live.md § 2](go-live.md#2-environment-variables-per-app).

Minimum to boot locally:

| Variable                                      | Required?           | Purpose                                                                                            |
| --------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------- |
| `AUTH_SECRET`                                 | **Yes**             | Session encryption — `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `AUTH_URL`                                    | **Yes**             | App origin — `http://localhost:3000` (storefront) or `http://localhost:3001` (admin-only dev)      |
| `AUTH_TRUST_HOST`                             | **Yes**             | `true`                                                                                             |
| `MONGODB_URI`                                 | **Yes**             | Connection string **with database name** in path                                                   |
| `AWS_S3_BUCKET` / `AWS_S3_REGION`             | **Yes** for uploads | S3-compatible bucket (Cloudflare R2: region `auto`)                                                |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | **Yes** for uploads | R2/S3 API token credentials                                                                        |
| `AWS_S3_ENDPOINT`                             | **Yes** for R2      | `https://<account-id>.r2.cloudflarestorage.com` (blank = native AWS S3)                            |
| `AWS_S3_PUBLIC_URL_BASE`                      | Optional            | Public/CDN base URL for stored objects                                                             |

OTP (storefront `@store/web`):

| Variable                                                                                                   | Purpose                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `OTP_PROVIDER`                                                                                             | `connectivity-pk` (production) or `console` (dev only — throws in production). Unset + Integrations `auto` → Connectivity.pk when a key exists |
| `CONNECTIVITY_API_KEY` / `CONNECTIVITY_INSTANCE_ID` (or `CONNECTIVITY_SENDER_ID`) / `CONNECTIVITY_API_URL` | Gateway credentials when not saved in Admin → Integrations (URL must be https on `connectivity.pk`)                                            |
| `OTP_GLOBAL_HOURLY_CAP`                                                                                    | Store-wide OTP sends per hour (default 300)                                                                                                    |

Production (admin `@store/admin`):

| Variable                                                            | Required?   | Purpose                                                                  |
| ------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------ |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | **Yes**     | Outbound email (Gmail / Workspace / any SMTP)                            |
| `ADMIN_SITE_URL`                                                    | **Yes**     | Reset links and inquiry deep links — e.g. `https://admin.yourdomain.com` |
| `STAFF_NOTIFY_EMAIL`                                                | Recommended | Extra staff inbox; **all active admin users** also receive email alerts  |

Common optional:

| Variable                                                                                  | Purpose                                                                                             |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `STOREFRONT_BASE_URL`                                                                     | Canonical URL when Admin → Site URLs empty                                                          |
| `ATLAS_SEARCH_ENABLED`                                                                    | `false` forces regex search                                                                         |
| `MONGODB_SEARCH_INDEX`                                                                    | Atlas index name (default `products_search`)                                                        |
| `OPENAI_API_KEY` / `GOOGLE_AI_API_KEY` / `ANTHROPIC_API_KEY`                              | Chat assistant                                                                                      |
| `MERCHANT_FEED_TOKEN`                                                                     | Optional bearer for `GET /api/feeds/merchant`                                                       |
| `CRON_SECRET`                                                                             | Bearer token for the scheduled jobs (`seo-reconcile`, `expire-orders`) — without it they return 401 |
| `ORDER_RESERVATION_HOURS`                                                                 | Hours an unpaid bank-transfer order holds stock (default 48)                                        |
| `REVALIDATE_SECRET`                                                                       | Same value in both apps — admin → storefront cache busting                                          |
| `REDIS_REST_URL` / `REDIS_REST_TOKEN`                                                     | Optional Redis REST rate-limit store (`UPSTASH_REDIS_REST_*` aliases); otherwise shared via MongoDB |
| `CLIENT_IP_HEADER` / `REQUEST_ID_HEADER`                                                  | Trusted client-IP / request-id header for your host (see `.env.example`)                            |
| `NEXT_PUBLIC_STORE_TIME_ZONE` / `_CURRENCY` / `_CURRENCY_SYMBOL` / `_LOCALE` / `_COUNTRY` | Store locale (build time; defaults `Asia/Karachi` / `PKR` / `Rs` / `en-PK` / `PK`)                  |
| `ORDER_NUMBER_PREFIX`                                                                     | Order-number prefix (default `IM`)                                                                  |
| `SETTINGS_ENCRYPTION_KEY`                                                                 | 32-byte base64 key; encrypts integration secrets in Mongo. Same value in both apps                  |
| `ASSISTANT_DAILY_CAP` / `ASSISTANT_DAILY_PER_IP` / `ASSISTANT_DAILY_PER_CUSTOMER`         | AI reply budgets (500 / 60 / 40)                                                                    |
| `AWS_S3_*` / `AWS_S3_ENDPOINT`                                                            | S3-compatible media storage (Cloudflare R2)                                                         |
| `DEV_SKIP_PUBLIC_DNS`                                                                     | `true` if local DNS blocks public resolvers                                                         |

Full list: [.env.example](../.env.example).

---

## 3. MongoDB

Checkout, inventory and order transitions use transactions, so MongoDB must run as a **replica set** (Atlas always is).

**Local, with Docker** — `docker-compose.yml` ships MongoDB 7 as a single-node replica set (`rs0`, initiated automatically by its health check):

```bash
docker compose up -d mongo
# .env.local — directConnection lets the host reach the container's replica set member
MONGODB_URI=mongodb://localhost:27017/mobile-store?replicaSet=rs0&directConnection=true
```

The same file also builds and runs both apps (`docker compose --env-file .env.local up -d --build`) — see [go-live.md § 7](go-live.md#docker--vps-docker-compose).

**Atlas:**

1. Create database (e.g. `mobile-store`).
2. Whitelist IP in Atlas → Network Access (serverless/PaaS hosts without static egress IPs need `0.0.0.0/0` with a strong password).
3. URI includes database name:

   `mongodb+srv://user:pass@cluster.mongodb.net/mobile-store?retryWrites=true&w=majority`

**Catalog** is created in Admin or restored from backup — not bundled in the repo.

**Indexes:** `autoIndex` is on in development (indexes build on start) but **off in production**. Against a production (or production-like) database run `npm run db:indexes:dry` to see the per-model diff, then `npm run db:indexes` to create / replace indexes for every model (extras are only dropped with `npm run db:indexes -- --drop-extra`). Existing databases: run `node scripts/migrate-customer-phones.mjs` (merge duplicate customers) and `node scripts/backfill-product-price-summary.mjs` first, and `node scripts/migrate-inquiry-messages.mjs` after — see [go-live.md § 5](go-live.md#5-build-and-deploy) for the order. `scripts/migrate-order-indexes.mjs` is folded into `db:indexes` but still works.

### Atlas Search (optional)

```mermaid
flowchart LR
  IDX[Create products_search index] --> ON[ATLAS_SEARCH_ENABLED true]
  ON --> RANK[Ranked shop + chat search]
  OFF[ATLAS_SEARCH_ENABLED false] --> REGEX[Regex search]
```

---

## 4. Run development servers

```bash
npm run dev          # both apps
npm run dev:web      # storefront → http://localhost:3000
npm run dev:admin    # admin      → http://localhost:3001
```

---

## 5. First-time operator checklist

| #   | Task                                                                                                                                                                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Admin sign-in                                                                                                                                                           |
| 2   | **Settings → Site URLs** — public storefront URL                                                                                                                        |
| 3   | **Store / Contact / Payments / Delivery / Policies** — bank transfer and/or COD, COD %, policy HTML                                                                     |
| 4   | **Catalog** — categories → grades → attributes → brands → products ([catalog.md](catalog.md))                                                                           |
| 5   | Upload test product image — confirms R2/S3 credentials                                                                                                                  |
| 6   | Storefront OTP sign-in — locally the code prints in the `@store/web` terminal; in production it arrives on WhatsApp (Connectivity.pk under **Settings → Integrations**) |

---

## 6. Quality commands

```bash
npm run format:check # Prettier (npm run format to fix)
npm run typecheck    # apps + packages
npm run lint         # apps + packages
npm test             # Vitest — root vitest.config.ts, colocated *.test.ts
npm run build
```

CI (`.github/workflows/ci.yml`) runs exactly these five steps on pushes/PRs to `main`, with a dummy `MONGODB_URI`.

**Production build:** static generation reads MongoDB when reachable. SEO/metadata loaders, `SiteJsonLd` and the `/` redirect **fall back** when Mongo is unavailable, so the build completes without a database (CI proves this). Set `MONGODB_URI` on each Vercel project for both **Build** and **Runtime** so production prerender uses live admin settings.

Per-app builds:

```bash
npm run build --workspace=@store/web
npm run build --workspace=@store/admin
```

---

## 7. Go-live

Full production checklist — hosting (Vercel, Docker / VPS, other Node hosts), env vars, scheduled jobs, Admin Integrations, Shop Health, smoke test:

**[go-live.md](go-live.md)**

---

## Repository structure

```
ibrahimMobiles/
├── apps/
│   ├── web/          # Storefront — port 3000
│   └── admin/        # Admin — port 3001
├── packages/
│   ├── db/           # Mongoose models
│   ├── shared/       # Domain logic
│   └── ui/           # Shared components
├── scripts/          # Ops scripts (db:indexes sync, data migrations, key rotation, cron runner, hero video optimizer, offer rebuild)
├── .github/          # CI, nightly DB backup, Dependabot
├── docs/
└── README.md         # Domain specification
```

---

## Further reading

- [Go-live runbook](go-live.md)
- [Architecture](architecture.md)
- [Catalog operations](catalog.md)
- [Engineering handbook](engineering-handbook.md) — standards, optimizations, rule gaps (read before new features)
- [Website audit guide](website-audit.md)
- [README](../README.md)

---

## Troubleshooting

| Symptom                                        | Likely cause                                                                    | Fix                                                                                                                                                   |
| ---------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth redirect loop                             | Missing `AUTH_SECRET` or wrong `AUTH_URL`                                       | Match port 3000                                                                                                                                       |
| DB connection fail                             | IP block or missing DB name in URI                                              | Atlas Network Access                                                                                                                                  |
| SRV DNS `EREFUSED`                             | Local DNS cannot resolve Atlas SRV                                              | Standard connection string or `DEV_SKIP_PUBLIC_DNS=true`                                                                                              |
| Image 500 on R2 host (`ENOTFOUND` in terminal) | Browser resolves the R2 public host but Node could not — local DNS/router issue | Dev loads product images directly (pre-sized WebP). Fix DNS or set `DEV_SKIP_PUBLIC_DNS=false` (default). Restart `npm run dev` after `.env` changes. |
| No OTP code locally                            | Console provider only runs in dev                                               | Check the `@store/web` terminal for the `[OTP]` line                                                                                                  |
| OTP fails in production                        | Connectivity.pk key / instance ID missing, or console provider selected         | Admin → Integrations; `OTP_PROVIDER=connectivity-pk`                                                                                                  |
| Chat assistant silent                          | No AI API key                                                                   | Add key or use human-only (Admin → Inquiries)                                                                                                         |
| Product missing on shop                        | Failed visibility cascade                                                       | [README § visibility](../README.md#1-catalog--domain-rules)                                                                                           |
| Weak local search                              | No Atlas index                                                                  | Create index or set `ATLAS_SEARCH_ENABLED=false`                                                                                                      |
| Production build fails prerender               | Rare after SEO fallbacks; still check Atlas + CI allowlist                      | [go-live.md](go-live.md)                                                                                                                              |
| No staff notifications                         | SMTP unset                                                                      | Admin Integrations + Shop Health                                                                                                                      |
| Admin edits not on storefront                  | `REVALIDATE_SECRET` mismatch or Site URLs empty                                 | Same secret in both projects; set Settings → Site URLs                                                                                                |
