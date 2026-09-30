# Go-live runbook

Production launch checklist for Ibrahim Mobiles — create both Vercel projects, set env vars, configure integrations, verify Shop Health, run one end-to-end order.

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
| **Secure** | Server-side pricing, transactional + idempotent checkout, shared rate limits (Upstash), encrypted integration secrets, RBAC on admin                              |
| **Light**  | Client bundle split (`@store/shared` vs `@store/shared/server` — no Mongo in browser); auth proxy only on `/account/*`                                            |
| **Clean**  | CI: format check, typecheck, lint, Vitest, build; Admin Shop Health card surfaces misconfig before customers hit it                                               |

**You are ready to go public after:** env vars set in both projects, order-index migration run, integrations filled, Shop Health clear (or only `info`), one real test order completes.

---

## Go-live flow

```mermaid
flowchart TD
  PROJ[Two Vercel projects + env vars] --> MIG[Run order index migration]
  MIG --> DEPLOY[Deploy storefront + admin]
  DEPLOY --> INT[Admin Integrations + Settings]
  INT --> HEALTH[Shop Health all clear]
  HEALTH --> SMOKE[One E2E order + notifications]
  SMOKE --> MON[Uptime monitor + backups]
  MON --> LIVE[Public launch]
```

---

## 1. Hosting prerequisites

| Requirement              | Notes                                                                                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Node.js 22.x**         | `engines` pins `22.x`; set the same in each Vercel project (Settings → General → Node.js Version)                                                                         |
| **MongoDB Atlas**        | Production cluster. Vercel has no static egress IPs on Hobby → Network Access `0.0.0.0/0` with a strong, least-privilege DB user                                          |
| **Two Vercel projects**  | Storefront (Root Directory `apps/web`) and Admin (`apps/admin`) — separate origins                                                                                        |
| **HTTPS**                | Required for Auth.js secure cookies                                                                                                                                       |
| **Cloudflare R2 bucket** | Public base URL (custom domain or `r2.dev`) + API token. **CORS** must allow `PUT` with `Content-Type` from the admin origin — uploads go browser → R2 via presigned URLs |

Both `vercel.json` files set `ignoreCommand: npx turbo-ignore@2 <package>`, so a push that doesn't touch an app (or its workspace deps) skips that project's build.

### Vercel plan (Hobby vs Pro)

**Vercel's Hobby plan is for non-commercial use only.** A live store taking orders should run on **Pro**; running it on Hobby risks suspension. The code is tuned to fit Hobby limits:

| Hobby limit                                                          | How this repo fits                                                                                                                                      |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Crons at most **once per day** (fire time can drift within the hour) | Two daily jobs in `apps/web/vercel.json` — see [§5](#5-build-and-deploy)                                                                                |
| **1** concurrent build                                               | `turbo-ignore` skips unaffected projects; deploy admin and web one after the other                                                                      |
| **4.5 MB** request body (all plans)                                  | Admin images + videos upload straight to R2 via presigned PUT; the function only signs                                                                  |
| Function region                                                      | `vercel.json` sets **no** `regions` on purpose — set **Settings → Functions → Region** to the region closest to your Atlas cluster in **both** projects |

---

## 2. Environment variables (per Vercel project)

**Req** = required · **Rec** = recommended in production · **Opt** = optional. Integration values saved in **Admin → Settings → Integrations** win over env (env is the fallback). Full template: [.env.example](../.env.example).

### Both projects

| Variable                                                                        |             Web              |               Admin                | Purpose                                                                                                                                                                                 |
| ------------------------------------------------------------------------------- | :--------------------------: | :--------------------------------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_SECRET`                                                                   |             Req              |                Req                 | 32+ bytes — `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` (different value per app is fine)                                                             |
| `AUTH_URL`                                                                      | Req (`https://yourstore.pk`) | Req (`https://admin.yourstore.pk`) | Canonical origin per app                                                                                                                                                                |
| `AUTH_TRUST_HOST`                                                               |         Req (`true`)         |            Req (`true`)            | Required behind Vercel's proxy                                                                                                                                                          |
| `MONGODB_URI`                                                                   |             Req              |                Req                 | URI **with database name** in path; set for Build + Runtime                                                                                                                             |
| `REVALIDATE_SECRET`                                                             |             Req              |                Req                 | **Same value** — admin busts storefront cache via `POST /api/revalidate`. Without it storefront edits wait for the 1h TTL                                                               |
| `SETTINGS_ENCRYPTION_KEY`                                                       |             Rec              |                Rec                 | **Same value** — AES-256-GCM for integration secrets in Mongo. Never rotate without re-saving secrets in Admin                                                                          |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`                           |             Rec              |                Rec                 | Shared rate limits + OTP/AI budgets (free tier). Without them limits are per-instance memory                                                                                            |
| `STOREFRONT_BASE_URL`                                                           |             Rec              |                Rec                 | Canonical storefront URL when **Settings → Site URLs** is empty; admin uses it as the revalidate target. `NEXT_PUBLIC_STOREFRONT_URL` / `NEXT_PUBLIC_SITE_URL` are equivalent fallbacks |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM`             |             Rec              |                Req                 | Staff alerts (web: order placed / chat) + password reset (admin), unless saved in Integrations                                                                                          |
| `ADMIN_SITE_URL`                                                                |             Rec              |                Req                 | Links in staff alerts + reset emails                                                                                                                                                    |
| `STAFF_NOTIFY_EMAIL`                                                            |             Opt              |                Opt                 | Extra staff inbox (all active admin users already receive alerts)                                                                                                                       |
| `AWS_S3_PUBLIC_URL_BASE`                                                        |             Rec              |                Rec                 | R2 public/CDN base — read **at build** for CSP `img-src` / `media-src`                                                                                                                  |
| `OPENAI_API_KEY` / `GOOGLE_AI_API_KEY` / `ANTHROPIC_API_KEY` (+ `*_CHAT_MODEL`) |             Opt              |                Opt                 | Chat assistant (keys can also live in Admin → Chat)                                                                                                                                     |
| `LOG_LEVEL` / `APP_NAME`                                                        |             Opt              |                Opt                 | Log verbosity; `app` field on each log line                                                                                                                                             |

### Storefront only (`apps/web`)

| Variable                                                                                                   | Req?                             | Purpose                                                                                  |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------- |
| `CRON_SECRET`                                                                                              | Req                              | Vercel Cron sends `Authorization: Bearer $CRON_SECRET`; both crons return 401 without it |
| `OTP_PROVIDER`                                                                                             | Rec                              | `connectivity-pk`. `console` is dev-only and **throws in production**                    |
| `CONNECTIVITY_API_KEY` / `CONNECTIVITY_INSTANCE_ID` (or `CONNECTIVITY_SENDER_ID`) / `CONNECTIVITY_API_URL` | Req unless saved in Integrations | Connectivity.pk WhatsApp OTP gateway                                                     |
| `OTP_GLOBAL_HOURLY_CAP`                                                                                    | Opt                              | Store-wide OTP sends per hour (default 300) — gateway cost guard                         |
| `ORDER_RESERVATION_HOURS`                                                                                  | Opt                              | Unpaid bank-transfer hold before auto-cancel (default 48, 1–336)                         |
| `ASSISTANT_DAILY_CAP` / `ASSISTANT_DAILY_PER_IP` / `ASSISTANT_DAILY_PER_CUSTOMER`                          | Opt                              | AI reply budgets (500 / 60 / 40)                                                         |
| `ATLAS_SEARCH_ENABLED` / `MONGODB_SEARCH_INDEX`                                                            | Opt                              | Atlas Search (`products_search`); `false` forces regex                                   |
| `MERCHANT_FEED_TOKEN`                                                                                      | Opt                              | Bearer for `GET /api/feeds/merchant`                                                     |

### Admin only (`apps/admin`)

| Variable                                                                                                              | Req?                             | Purpose                             |
| --------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ----------------------------------- |
| `AWS_S3_BUCKET` / `AWS_S3_REGION` (`auto` for R2) / `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / `AWS_S3_ENDPOINT` | Req unless saved in Integrations | Media uploads (presigned PUT to R2) |

`NODE_ENV`, `VERCEL_*` and `NEXT_RUNTIME` are set by Vercel.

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

# Existing database: order indexes + counter (before or with the first deploy of this code)
node scripts/migrate-order-indexes.mjs --dry-run
node scripts/migrate-order-indexes.mjs
```

The migration creates the per-customer `{ customerId, idempotencyKey }` unique index and the reservation-expiry index, drops the old global idempotency index, and seeds the per-year order-number counter. `autoIndex` is off in production, so indexes are never created implicitly.

| App            | Post-deploy                                                                            |
| -------------- | -------------------------------------------------------------------------------------- |
| `@store/web`   | Verify CSP allows your R2/CDN host; `GET /api/health` returns `{ ok: true, db: "up" }` |
| `@store/admin` | Restrict admin origin; no public indexing; test one image upload (R2 CORS)             |

### Crons (`apps/web/vercel.json`)

| Path                      | Schedule (UTC)            | Job                                                                                                                |
| ------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `/api/cron/seo-reconcile` | `0 21 * * *` (02:00 PKT)  | Refresh intent-landing `SeoSurface` stats                                                                          |
| `/api/cron/expire-orders` | `30 21 * * *` (02:30 PKT) | Cancel unpaid bank-transfer orders past `ORDER_RESERVATION_HOURS`; releases stock, offer usage and redeemed points |

Both require `CRON_SECRET`. Check **Settings → Cron Jobs** after the first deploy.

### Hero video

The storefront defers the hero video (`preload="none"`, attached after load + idle, skipped on Save-Data / 2g / 3g / reduced motion) and shows the default banner until the first frame. Before uploading a new clip: `npm run optimize:video -- <file> [--upload]` (Full HD, CRF 25 film tune, 2s GOP, 4 Mbps peak, no audio, no sharpening).

---

## 6. Smoke test (mandatory)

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

Email is the only staff/customer notification channel.

| Event                                                        | Staff email                                            |
| ------------------------------------------------------------ | ------------------------------------------------------ |
| Order placed / status change / payment confirmed / cancelled | All active admins + `staffNotifyEmail` + support email |
| Customer chat message / inquiry escalated                    | Same                                                   |
| Agent reply                                                  | —                                                      |

---

## 7. Security verification (quick)

| Check                     | How                                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Prices not client-trusted | Tamper cart in DevTools → server rejects or recalculates on place order                                       |
| Offers                    | Expired/ineligible offer IDs rejected; usage counts atomic                                                    |
| Checkout spam             | 5 placements / 15 min; max 3 open unpaid orders; idempotency key required                                     |
| OTP abuse                 | 6th send from one IP within 15 min → 429; non-PK number rejected                                              |
| Admin RBAC                | Support staff cannot mutate catalog without permission                                                        |
| Sessions                  | Password change invalidates existing admin sessions                                                           |
| Headers                   | CSP, HSTS (prod), `X-Frame-Options: DENY`; API responses `Cache-Control: no-store` unless public catalog JSON |
| Secrets                   | Cron / revalidate endpoints return 401 without the bearer secret                                              |

Full pass: [website-audit.md](website-audit.md).

---

## 8. Performance verification (quick)

| Check       | Expected                                                              |
| ----------- | --------------------------------------------------------------------- |
| Navigation  | Progress bar + route cross-fade (not removed)                         |
| Scroll      | `.reveal` elements animate in; watchdog shows stuck elements after 4s |
| Cache       | Category/PDP HTML served from CDN (`x-vercel-cache: HIT` on repeat)   |
| Images      | WebP straight from R2 (no `/_next/image`)                             |
| Hero video  | Not requested until after load; never on Save-Data / slow networks    |
| Chat/search | Deferred ~1.5s after idle on first paint                              |

---

## 9. Post-launch monitoring

| Signal                  | Action                                                                                                                                                                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Uptime                  | Point a free monitor (UptimeRobot / Better Stack) at `GET /api/health` (503 when Mongo is down)                                                                                                                                                 |
| Server errors           | `onRequestError` in both apps logs structured JSON with `requestId` = `x-vercel-id`. Vercel returns that header on every response — search it in **Logs**                                                                                       |
| Backups                 | `.github/workflows/db-backup.yml` dumps Mongo nightly to R2 `backups/` — set repo secrets `BACKUP_MONGODB_URI`, `BACKUP_R2_ENDPOINT`, `BACKUP_R2_BUCKET`, `BACKUP_R2_ACCESS_KEY_ID`, `BACKUP_R2_SECRET_ACCESS_KEY` (job skips until configured) |
| Dependencies            | Dependabot (`.github/dependabot.yml`) — weekly npm, monthly Actions                                                                                                                                                                             |
| Shop Health warnings    | Fix in Admin before they become customer-facing                                                                                                                                                                                                 |
| OTP failures            | Connectivity.pk balance / key / instance ID; `global-limit-reached` → raise `OTP_GLOBAL_HOURLY_CAP`                                                                                                                                             |
| Mongo connection errors | Atlas Network Access + URI database name; 5s timeouts fail fast                                                                                                                                                                                 |
| Rate limit 429s         | Confirm Upstash is configured; tune limits in code if shared-NAT false positives                                                                                                                                                                |

---

## 10. Rollback

| Scenario          | Action                                                                     |
| ----------------- | -------------------------------------------------------------------------- |
| Bad deploy        | Promote the previous deployment in Vercel                                  |
| Payment misconfig | Disable the affected method in Settings → Payments                         |
| OTP cost spike    | Lower `OTP_GLOBAL_HOURLY_CAP`; rotate the Connectivity.pk key              |
| Notification spam | Clear SMTP / staff notify email in Integrations; fix; re-enable            |
| Catalog mistake   | Archive product in Admin — hidden from storefront on next request          |
| Data loss         | Restore the latest `backups/` archive with `mongorestore --gzip --archive` |

---

## Troubleshooting (production)

| Symptom                               | Likely cause                                              | Fix                                                |
| ------------------------------------- | --------------------------------------------------------- | -------------------------------------------------- |
| Build fails during static generation  | Rare — loaders fall back without Mongo                    | Check build logs; CI builds with a dummy URI       |
| Customer OTP fails                    | Connectivity.pk not configured, or `OTP_PROVIDER=console` | Integrations → WhatsApp OTP Gateway                |
| Admin edits not visible on storefront | `REVALIDATE_SECRET` differs / missing, or Site URLs empty | Same secret in both projects; set Site URLs        |
| Crons return 401                      | `CRON_SECRET` missing on the web project                  | Set it and redeploy                                |
| Admin upload fails (CORS)             | R2 bucket CORS missing admin origin                       | Allow `PUT` + `Content-Type` from the admin origin |
| No staff email                        | SMTP host/user/password missing                           | Integrations + Shop Health                         |
| Slow first requests                   | Function region far from Atlas                            | Settings → Functions → Region (both projects)      |
| Blank reveals on first paint          | JS disabled or extreme blocker                            | Normal with `no-js` stripped by `RevealRoot`       |
