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
| Customer contact | Store WhatsApp number as a link (not Meta Cloud API)                                                                                                                                             |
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

| Concern            | Implementation                                                                                                                                                                                                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout pricing   | Server-only; offers filtered by eligibility + schedule; `incrementOfferUsageCounts` atomic                                                                                                                                                                                       |
| Order status races | `claimOrderStatusTransition` conditional updates + `canTransitionOrderStatus` matrix; loyalty / offer-usage / stock side effects guarded by idempotent order flags                                                                                                               |
| Order idempotency  | Compound unique index `{ customerId, idempotencyKey }` (migrate with `scripts/migrate-order-indexes.mjs`)                                                                                                                                                                        |
| Secrets at rest    | Integration secrets AES-256-GCM encrypted with `SETTINGS_ENCRYPTION_KEY`; plaintext legacy values still read                                                                                                                                                                     |
| Cron / revalidate  | `CRON_SECRET` / `REVALIDATE_SECRET` bearer tokens, constant-time compare                                                                                                                                                                                                         |
| Admin sessions     | JWT includes `passwordChangedAtMs`; invalidated on reset                                                                                                                                                                                                                         |
| Settings writes    | Allowlisted keys per route (e.g. SEO fields scoped)                                                                                                                                                                                                                              |
| Storefront headers | CSP (`'unsafe-inline'` scripts still required), HSTS (prod), `X-Frame-Options: DENY`, `nosniff`                                                                                                                                                                                  |
| Rate limiting      | `@store/shared` `checkRateLimit` — Redis REST when `REDIS_REST_URL/TOKEN` (or `UPSTASH_*`) set, else the MongoDB store registered via `setRateLimitStore()` in each `instrumentation.ts`, memory as fail-open fallback. Client IP from `CLIENT_IP_HEADER` (default header chain) |
| API caching        | `responseHelpers` default to `Cache-Control: no-store`; public catalog JSON opts in to `s-maxage`                                                                                                                                                                                |
| Error logging      | `onRequestError` in both `instrumentation.ts` → structured pino log with `requestId` (`REQUEST_ID_HEADER`, default `x-request-id` / `x-vercel-id` / `cf-ray` / … → UUID)                                                                                                         |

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

Configuration merges **Integrations** document (Mongo) with env fallbacks. Shop Health (`apps/admin/src/lib/server/shopHealth.ts`) reads the same sources. WhatsApp dispatch returns early because no template names are configured — email is the only live channel.

---

## MongoDB collections

| Collection        | Domain                                                             |
| ----------------- | ------------------------------------------------------------------ |
| `categories`      | Catalog groupings                                                  |
| `brands`          | Brands per category                                                |
| `grades`          | Condition tiers                                                    |
| `attributes`      | Filter/config dimensions                                           |
| `products`        | Listings + embedded `variants[]`                                   |
| `offers`          | Promotional rules + usage counters                                 |
| `orders`          | Checkout snapshots + status + idempotency key + reservation expiry |
| `counters`        | Per-year order-number sequence                                     |
| `customers`       | Phone identity, addresses                                          |
| `loyaltyaccounts` | Balances + ledger                                                  |
| `inquiries`       | Chat threads + bot pause fields                                    |
| `users`           | Admin accounts                                                     |
| `settings`        | Store configuration                                                |
| `otpcodes`        | Customer sign-in codes                                             |
| `activityentries` | Admin audit log                                                    |
| `analyticsevents` | Storefront telemetry (TTL 90 days)                                 |
| `seosurfaces`     | Intent-landing SEO stats (nightly reconcile)                       |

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

| Item                     | Note                                                                                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seed scripts             | Catalog via Admin                                                                                                                                                         |
| Standalone API server    | Next.js route handlers                                                                                                                                                    |
| Job queue                | Inline / `after()` side effects; two HTTP cron endpoints (`seo-reconcile`, `expire-orders`) called by any scheduler — GitHub Actions, `scripts/run-cron.mjs`, Vercel Cron |
| Migration framework      | One-off scripts in `scripts/` (e.g. `migrate-order-indexes.mjs`)                                                                                                          |
| Low-stock email/WhatsApp | Dashboard + bell only                                                                                                                                                     |

---

## Related docs

- [README](../README.md) — business rules
- [go-live.md](go-live.md) — production launch
- [website-audit.md](website-audit.md) — audit checklist
- [setup.md](setup.md) — install
