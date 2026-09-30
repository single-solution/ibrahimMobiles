# Architecture

Technical map of the Ibrahim Mobiles monorepo — apps, packages, MongoDB, security boundaries, and performance.

---

## Stack

| Layer            | Choice                                                                                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Runtime          | Node.js 22.x (`engines`, `.nvmrc`, `.node-version`)                                                                                                                                              |
| Monorepo         | npm workspaces + Turborepo                                                                                                                                                                       |
| Framework        | Next.js 16 (App Router), React 19                                                                                                                                                                |
| Database         | MongoDB via Mongoose (`packages/db`)                                                                                                                                                             |
| Auth             | Auth.js — separate sessions for customers and admin                                                                                                                                              |
| Storage          | Cloudflare R2 (S3-compatible, `AWS_S3_ENDPOINT`)                                                                                                                                                 |
| Styling          | Tailwind CSS 4                                                                                                                                                                                   |
| Hosting          | Any Node 22 host — two deployments (`apps/web`, `apps/admin`): Vercel, Docker / VPS (`docker-compose.yml`, `apps/*/Dockerfile`), Render / Railway / Fly / Netlify — see [go-live.md](go-live.md) |
| Customer OTP     | Connectivity.pk WhatsApp gateway (`apps/web/src/lib/otp/connectivityPkProvider.ts`); console provider is dev-only                                                                                |
| Payments         | Bank transfer and/or cash on delivery only — online card / gateway code removed                                                                                                                  |
| Staff alerts     | SMTP email to all active team members                                                                                                                                                            |
| Customer contact | Store WhatsApp number as a link; order-status WhatsApp messages via the Connectivity.pk gateway (`sendCustomerWhatsApp` in `@store/shared/server`, Settings → Customer Notifications)            |
| AI chat          | OpenAI, Google Gemini, or Anthropic (optional; DB or env keys)                                                                                                                                   |
| Rate limits      | Shared across instances: Redis REST when configured, else MongoDB (`RateLimitBucket`, TTL); memory only as fail-open fallback                                                                    |
| Tests            | Vitest (`vitest.config.ts`, colocated `*.test.ts`)                                                                                                                                               |

---

## Applications

| App        | Package        | Dev port | Role                                         |
| ---------- | -------------- | -------- | -------------------------------------------- |
| Storefront | `@store/web`   | 3000     | Shop, cart, checkout, account, chat          |
| Admin      | `@store/admin` | 3001     | Catalog, orders, customers, offers, settings |

Both share one MongoDB database and one Cloudflare R2 bucket.

```mermaid
graph TB
  subgraph deploy [Deployments]
    WEB[Storefront :3000]
    ADM[Admin :3001]
  end
  subgraph data [Shared data]
    MONGO[(MongoDB)]
    BLOB[Cloudflare R2]
  end
  subgraph external [External services]
    RS[SMTP]
    OTP[Connectivity.pk WhatsApp]
    RL[Redis REST - optional]
  end
  WEB --> MONGO
  ADM --> MONGO
  WEB --> BLOB
  ADM --> BLOB
  ADM --> RS
  WEB --> RS
  WEB --> OTP
  WEB --> RL
  ADM --> RL
  ADM -->|POST /api/revalidate| WEB
```

---

## Packages

| Package                | Purpose                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `@store/db`            | Models, connection, inventory, order numbers (counter), order transitions + expiry, integration settings (encrypted), staff notify contacts |
| `@store/shared`        | Client-safe domain logic — pricing, offers, attributes, chat, validation, formatters                                                        |
| `@store/shared/server` | **Server-only** — notifications (SMTP email), `assertServerEnv`, `resolveStorageProvider`                                                   |
| `@store/ui`            | Buttons, selects, quantity stepper                                                                                                          |

**Import rule:** Client components and shared UI **must not** import `@store/shared/server` or anything that pulls Mongo into the browser bundle. Server route handlers and `packages/db` use `@store/shared/server` for outbound notifications.

Apps import from package barrels — avoid deep internal paths unless splitting client/server boundaries.

---

## Request flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Storefront API
  participant A as Admin API
  participant D as MongoDB
  participant N as Notifications

  B->>W: Cart / checkout / chat / OTP
  W->>D: Validate + read/write
  W-->>N: void order/chat notify (fire-and-forget)
  B->>A: Catalog / orders / inquiries
  A->>D: Permission check + mutate
  A-->>N: void staff/customer notify
```

| App        | API location              | Rules                                                                                            |
| ---------- | ------------------------- | ------------------------------------------------------------------------------------------------ |
| Storefront | `apps/web/src/app/api/`   | Prices + stock re-validated at order placement (one Mongo transaction); idempotency key required |
| Admin      | `apps/admin/src/app/api/` | Permission per handler; activity log non-blocking                                                |

**Serializers** per app — different DTO shapes for the same Mongo documents.

### Storefront API handler sequence (mutations)

1. Rate limit (public endpoints)
2. Authenticate customer (when required)
3. Parse + validate body (shared Zod-style validators)
4. Execute business logic + DB (atomic where status/stock/offers change)
5. Fire-and-forget side effects (`void` / `after()` — never block response)
6. Respond with safe DTO

### Admin API handler sequence

1. `requireSession` / `getVerifiedSession`
2. `hasPermission` for action
3. Parse + validate
4. Execute + DB
5. Side effects (activity log, notifications) — non-blocking
6. Respond

---

## Security boundaries

| Concern            | Implementation                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout pricing   | Server-only; offers filtered by eligibility + schedule; `incrementOfferUsageCounts` atomic                                                                                                                                                                                                                                                                                                     |
| Order status races | `claimOrderStatusTransition` conditional updates + `canTransitionOrderStatus` matrix; loyalty / offer-usage / stock side effects guarded by idempotent order flags                                                                                                                                                                                                                             |
| Order idempotency  | Compound unique index `{ customerId, idempotencyKey }` (created by `npm run db:indexes`)                                                                                                                                                                                                                                                                                                       |
| Secrets at rest    | Integration secrets + admin TOTP secrets AES-256-GCM (`enc:v2:<keyId>:…`, `packages/db/src/settingsCrypto.ts`) with `SETTINGS_ENCRYPTION_KEY`; `SETTINGS_ENCRYPTION_KEY_PREVIOUS` for rotation (`scripts/rotate-settings-key.mjs`); `enc:v1` and plaintext legacy values still read                                                                                                            |
| Cron / revalidate  | `CRON_SECRET` / `REVALIDATE_SECRET` bearer tokens, constant-time compare                                                                                                                                                                                                                                                                                                                       |
| Admin sessions     | JWT includes `passwordChangedAtMs`; invalidated on reset. Optional TOTP 2FA (per-admin, policy `security.require2faForRoles` enforced in `getVerifiedSession` → `requirePageSession` / `requireSession`); per-email progressive lockout (`AdminLoginThrottle`) on top of the IP+email rate limit; new passwords 12+ chars and not common (`validateNewPassword`); auth events in the audit log |
| Settings writes    | Allowlisted keys per route (e.g. SEO fields scoped)                                                                                                                                                                                                                                                                                                                                            |
| Settings reads     | Client components get only `CLIENT_STORE_SETTING_KEYS` (`toClientStoreSettings` in both root layouts → `StoreSettingsProvider` / `useStoreSettings(): ClientStoreSettings`); message templates, policy HTML, COD thresholds and tag config stay server-side                                                                                                                                    |
| Storefront headers | CSP (`'unsafe-inline'` scripts still required), HSTS (prod), `X-Frame-Options: DENY`, `nosniff`                                                                                                                                                                                                                                                                                                |
| Rate limiting      | `@store/shared` `checkRateLimit` — Redis REST when `REDIS_REST_URL/TOKEN` (or `UPSTASH_*`) set, else the MongoDB store registered via `setRateLimitStore()` in each `instrumentation.ts`, memory as fail-open fallback. Client IP from `CLIENT_IP_HEADER` (default header chain)                                                                                                               |
| API caching        | `responseHelpers` default to `Cache-Control: no-store`; public catalog JSON opts in to `s-maxage`                                                                                                                                                                                                                                                                                              |
| Error logging      | `onRequestError` in both `instrumentation.ts` → structured pino log with `requestId` (`REQUEST_ID_HEADER`, default `x-request-id` / `x-vercel-id` / `cf-ray` / … → UUID); browser errors (window `error` / `unhandledrejection` + error boundaries with `digest`) → `POST /api/client-errors` in each app → pino warn `"client error"` (deduped, ≤5/page, 20/IP/10 min, 16 KB cap, no DB)      |

---

## Performance (storefront)

| Mechanism                                 | Location                                                                                                           | Effect                                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `unstable_cache` 1h (offers 5 min) + tags | `apps/web/src/lib/core/cached.ts`                                                                                  | Tags `storefront` / `settings` / `catalog` / `offers`; freshness is tag-driven, not time-driven |
| Cross-app revalidate                      | Admin `bustAdminCaches()` → `after()` → storefront `POST /api/revalidate` (Bearer `REVALIDATE_SECRET`, `{ tags }`) | Admin edits visible on next storefront request                                                  |
| Static routes                             | `/` (ISR redirect), `/{category}` (SSG/ISR + `generateStaticParams`), `/deals`, `/about`                           | CDN-served; filters resolve client-side via `/api/products` + `/api/facets`                     |
| Rewrites                                  | `next.config.ts`                                                                                                   | `/?q=` → `/_search` (noindex); filtered document URLs → dynamic `/_listing/{category}`          |
| Proxy                                     | `apps/web/src/proxy.ts` matcher `/account/:path*` only                                                             | No JWT decode on public pages                                                                   |
| `IdleRoutePrefetch`                       | `AppShell`                                                                                                         | Prefetch catalog home + `/deals` after idle (fast connections only)                             |
| Images                                    | `next.config` `images.unoptimized`                                                                                 | Pre-sized R2 WebP served directly                                                               |
| Motion                                    | `RevealRoot`, `NavigationProgress`, `RouteTransition`                                                              | UX polish — separate from data caching                                                          |

Mongo connection (`packages/db/src/connection.ts`): 5s selection/connect timeouts, `maxPoolSize` 5, zlib compression, IPv4. No query warming at boot — `instrumentation.ts` only validates env and opens the connection.

---

## Notifications architecture

```mermaid
flowchart LR
  subgraph triggers [Triggers]
    OP[Order place/status/payment/cancel]
    CH[Customer chat message]
    ES[Inquiry escalation]
    AR[Agent reply]
  end
  subgraph dbpkg [packages/db]
    FIRE[fireOrderEventNotifications]
    TARGETS[staffNotifyContacts]
  end
  subgraph sharedsrv [@store/shared/server]
    OEN[orderEventNotify]
    ISN[inquiryStaffNotify]
    STAFF[staffAlertDispatch]
    RS[smtpEmail]
    WA[whatsappCloudApi — dormant]
  end
  OP --> FIRE --> OEN --> STAFF
  CH --> ISN --> STAFF
  ES --> ISN
  AR --> ISN
  STAFF --> RS
  STAFF --> WA
  FIRE --> TARGETS
```

Configuration merges **Integrations** document (Mongo) with env fallbacks. Shop Health (`apps/admin/src/lib/server/shopHealth.ts`) reads the same sources. Staff get email; customers get WhatsApp order updates from `fireOrderEventNotifications` → `sendCustomerWhatsApp` (same Connectivity.pk client as OTP, `messaging/connectivityPk.ts`, which parses the gateway's response body so an HTTP 200 carrying an error counts as a failure). Failed email / WhatsApp sends go to the `notificationoutboxes` collection and are retried with backoff by `/api/cron/notifications`. The legacy Meta Cloud API dispatch stays dormant.

The delivered message carries a `{{reviewUrl}}` link to the order's review section (`reviewRequestUrl`). Back-in-stock / price-drop alerts (`packages/db/src/stockAlerts.ts`) fire on every restock path: admin variant / stock edits and CSV import apply (`dispatchStockAlertsForProduct` with a pre-write `snapshotVariantCommerce`), and stock released by order cancel / expiry / refund / deletion, return-claim restock and removed order lines (`applyOrderTransition` returns `releasedStock` → `dispatchStockAlertsForReleasedStock`, merged per product, from `after()` or the end of the expiry cron batch).

---

## MongoDB collections

| Collection             | Domain                                                                                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `categories`           | Catalog groupings                                                                                                                                                |
| `brands`               | Brands per category                                                                                                                                              |
| `grades`               | Condition tiers                                                                                                                                                  |
| `attributes`           | Filter/config dimensions                                                                                                                                         |
| `products`             | Listings + embedded `variants[]`                                                                                                                                 |
| `offers`               | Promotional rules + usage counters                                                                                                                               |
| `orders`               | Checkout snapshots + status + idempotency key + reservation expiry; `payments[]` / `refunds[]` money ledger; COD `codAdvanceRupees`, `returnReason`              |
| `returnrequests`       | Customer return / warranty / exchange claims (status machine + history, photos, restock flags)                                                                   |
| `counters`             | Per-year order-number sequence                                                                                                                                   |
| `customers`            | Phone identity, addresses                                                                                                                                        |
| `loyaltyaccounts`      | Balances + ledger                                                                                                                                                |
| `inquiries`            | Chat threads + bot pause fields                                                                                                                                  |
| `inquirymessages`      | Chat messages, one doc per message (`inquiryId` → `inquiries`)                                                                                                   |
| `users`                | Admin accounts                                                                                                                                                   |
| `settings`             | Store configuration                                                                                                                                              |
| `otpcodes`             | Customer sign-in codes                                                                                                                                           |
| `activityentries`      | Admin audit log                                                                                                                                                  |
| `analyticsevents`      | Storefront telemetry (TTL 90 days)                                                                                                                               |
| `reviews`              | Verified-purchase product reviews (one per customer + product + order; moderated in admin → Reviews; approved ones feed `Product.ratingAverage` / `ratingCount`) |
| `stockalerts`          | Back-in-stock / price-drop WhatsApp alerts (one pending per phone + variant; TTL 90 days after sending)                                                          |
| `notificationoutboxes` | Failed email / WhatsApp sends awaiting retry (TTL 7 days after sent, 30 days after giving up)                                                                    |
| `seosurfaces`          | Intent-landing SEO stats (nightly reconcile)                                                                                                                     |

### Product document

```mermaid
classDiagram
  class Product {
    slug name categorySlug brandSlug
    images[] attributeSlugs
    attributeOptionPool
    attributeCustomOptions
    variants[]
  }
  class Variant {
    gradeSlug priceRupees quantity
    forceOutOfStock warrantyDays
    attributes
  }
  Product --> Variant
```

### Inquiry chat fields

| Field                    | Purpose                   |
| ------------------------ | ------------------------- |
| `assistantMuted`         | Bot paused on thread      |
| `assistantMuteReason`    | `escalation` or `manual`  |
| `assistantMutedAt`       | When paused               |
| `assistantMutedByUserId` | Admin who paused (manual) |
| `escalatedAt`            | Escalation timestamp      |

### Inquiry messages (`InquiryMessage`)

Messages are stored one document per message in `inquirymessages` (`packages/db/src/models/InquiryMessage.ts`, same shape as the old embedded subdocument plus `inquiryId`), indexed `{ inquiryId: 1, createdAt: 1, _id: 1 }` so the latest page, `before` pages and `since` polls are range queries — no thread is loaded whole. The `Inquiry` keeps the denormalised summary (`lastMessage*`, unread counters, `messageCount`, `messagesMigratedAt`). All reads/writes go through `packages/db/src/inquiryMessages.ts` (`appendInquiryMessage(s)`, `listInquiryMessages`, `markAgentMessagesReadByCustomer`, `mergeInquiryMessagesInto`, `deleteInquiryMessages`): appends migrate a legacy thread lazily first, and threads without `messagesMigratedAt` (or with leftover embedded messages) are read-merged from both sources, de-duplicated by `_id`. Deleting an `Inquiry` must also delete its messages. Existing data is moved by `scripts/migrate-inquiry-messages.mjs` (see [go-live](go-live.md)).

---

## Search

```mermaid
flowchart LR
  Q[Search query] --> ATLAS{Atlas index exists?}
  ATLAS -->|Yes| RANK[Ranked results]
  ATLAS -->|No| REGEX[Regex fallback]
```

- Shop filters: compound indexes on `products`.
- Atlas index created in Atlas UI (`products_search` by default).

---

## What is not in this repo

| Item                     | Note                                                                                                                                                                                                                                                                   |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seed scripts             | Catalog via Admin                                                                                                                                                                                                                                                      |
| Standalone API server    | Next.js route handlers                                                                                                                                                                                                                                                 |
| Job queue                | Inline / `after()` side effects; HTTP cron endpoints (`seo-reconcile`, `expire-orders`, `loyalty-expiry`, `notifications`) called by any scheduler — GitHub Actions, `scripts/run-cron.mjs`, Vercel Cron                                                               |
| Migration framework      | `npm run db:indexes` (`scripts/sync-indexes.mjs` — schema index sync for every model) + idempotent one-off data scripts in `scripts/` (`migrate-customer-phones.mjs`, `migrate-inquiry-messages.mjs`, `backfill-product-price-summary.mjs`, `rotate-settings-key.mjs`) |
| Low-stock email/WhatsApp | Dashboard + bell only                                                                                                                                                                                                                                                  |

---

## Related docs

- [README](../README.md) — business rules
- [go-live.md](go-live.md) — production launch
- [website-audit.md](website-audit.md) — audit checklist
- [setup.md](setup.md) — install

---

## Orders: COD safety, money ledger, returns

- **COD confirmation.** Plain cash-on-delivery orders start `awaiting-confirmation` (stock reserved, customer can cancel) and may only become `confirmed` or `cancelled` (`canTransitionOrderStatus`). Their `reservationExpiresAt` comes from the `codConfirmationHours` setting (default 24, 0 = never); the `expire-orders` cron cancels unconfirmed COD orders the same way as unpaid bank transfers. The open-order cap (3) counts `pending-payment` + `awaiting-confirmation` (`UNCONFIRMED_ORDER_STATUSES`).
- **COD limits** (`packages/shared/src/codSafety.ts`, Settings → Payments → COD safety): `codMaxOrderRupees` cap (0 = none); `codAdvanceRupees` / `codAdvancePercent` advance paid by bank transfer before dispatch — such orders start `pending-payment` with `Order.codAdvanceRupees`, staff record the advance (Record payment & confirm) and the balance is cash on delivery; `rtoWarningThreshold` flags repeat return-to-origin customers; `rtoRequireAdvance` makes flagged customers pay the advance (or bank transfer when no advance is set). `Customer.isBlocked` stops checkout with a WhatsApp contact message.
- **RTO.** Marking an order `returned` requires `returnReason` (`rto` only from `dispatched`); an RTO bumps `Customer.returnToOriginCount` once (`rtoCounted` flag) in `applyOrderTransition`.
- **Money ledger** (`packages/shared/src/orderPayments.ts`, `packages/db/src/orderPayments.ts`): `Order.payments[]` / `refunds[]`; refunds are atomically capped at Σ payments − Σ refunds; a refund covering everything paid moves the order to `refunded`, a partial one keeps the status ("Partially refunded" badge). Manual `refunded` status is refused while recorded refunds are below payments. Admin routes: `POST /api/orders/[id]/payments` (`payments_record`), `POST /api/orders/[id]/refunds` (`order_refund`).
- **Returns / warranty** (`packages/shared/src/returnRequests.ts`, `ReturnRequest` model): customers raise claims on delivered orders (`POST /api/orders/[orderNumber]/return-requests`, photos via `POST /api/account/return-photos` presigned, customer-scoped uploads); windows are `moneybackDays` (return / exchange) and the line's `warrantyDays` snapshot (warranty). Staff work the admin `/returns` queue (`returns_view` / `returns_update`): `requested → approved | rejected → received → refunded | replaced | repaired → closed`, per-line restock on receipt, refunds recorded on the order ledger. Staff get an email per new claim; customers get a WhatsApp per status change (`sendCustomerWhatsApp`).

---

## Admin operations: reports, CSV, bulk tools

- **Revenue definition.** `REVENUE_STATUSES` (`packages/shared/src/orderRevenue.ts`: confirmed, packed, dispatched, delivered — not `pending-payment` / `awaiting-confirmation` / cancelled / refunded / returned) drives every sales, units-sold, lifetime-spend and "orders" KPI (dashboard, performance panel, orders-workspace net revenue, customer lifetime spend, storefront "Total spent", Reports). Figures are net of `Order.refunds[]` (`ORDER_NET_REVENUE_EXPR`; missing field = nothing to subtract).
- **Stock figures.** `apps/admin/src/lib/server/inventoryStock.ts` — sellable = `forceOutOfStock !== true && quantity > 0`; low stock = sellable and `quantity ≤ lowStockThreshold` (store setting, default 2). Shared by the dashboard KPIs, the bell alert summary and Shop Health.
- **Order filters** (`apps/admin/src/lib/orders/orderListFilter.ts`): one parser/builder for the SSR seed, `GET /api/orders`, CSV export and print views — `query` (phone-normalized via `phoneDigits`), `status` (comma list), `payment`, `delivery`, `city`, `from` / `to` (store-calendar days in `STORE_TIME_ZONE`), URL-synced in the workspace.
- **Status rules.** `apps/admin/src/lib/orders/statusChange.ts` (`validateAdminStatusChange`) is the one set of staff status rules — lifecycle matrix, one-step fulfillment, no backward moves after dispatch, dispatch video for `packed`, IMEI / serials for `dispatched`, return reason + RTO rule, refunded-only-when-refunds-cover-payments, cancel / refund permissions — used by both `PUT /api/orders/[id]` and bulk status.
- **Bulk & print.** `POST /api/orders/bulk-status` (`order_update`; ≤ 100 orders; per-order validation via `validateAdminStatusChange`, atomic claim + `applyOrderTransition` + notifications + activity log; per-order results). Paper views `/orders/print/packing-slips?ids=` and `/orders/print/pick-list?ids=` render without admin chrome (print CSS in `globals.css`).
- **CSV** (`packages/shared/src/csv.ts` — RFC 4180 writer/parser, formula-injection guard): streamed, `no-store` exports `GET /api/orders/export`, `/api/customers/export`, `/api/products/export` (SKU level, incl. cost) and `/api/reports/export`, gated by the view permission **and** `data_export` and audit-logged (`exported`). Variant bulk update `POST /api/products/import` (`product_update`): preview (dry-run diff + row errors) → apply, one conditional `updateOne` per row guarded on the quantity seen in the preview, activity log (`imported`), storefront `catalog` tag busted. Template: `GET /api/products/import/template`.
- **Reports** (`/reports`, `data_export`; `apps/admin/src/lib/server/reports.ts`): sales by brand / grade / category (line sales) and city / payment (net revenue), gross margin from the admin-only variant `costRupees`, sell-through by brand, stock age (`restockedAt` → variant `_id` time), return rate (returned orders + non-rejected return/exchange `ReturnRequest`s ÷ delivered).
- **Variant fields** (admin-only): `costRupees` (editor + CSV; storefront `toStorefrontVariant` whitelists fields so it never ships) and `restockedAt` (set when an edit / import increases `quantity`).
