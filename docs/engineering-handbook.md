# Engineering handbook

Project-specific engineering standards, optimizations inventory, and vibeCodingRules alignment notes for Ibrahim Mobiles. **Read this before adding features** so patterns stay consistent and regressions are avoided.

| Document                        | Purpose                                         |
| ------------------------------- | ----------------------------------------------- |
| [Setup & onboarding](setup.md)  | Install, env, local dev                         |
| [Go-live runbook](go-live.md)   | Production deploy and smoke test                |
| [Architecture](architecture.md) | Monorepo, packages, request flow                |
| [README](../README.md)          | Domain rules (checkout, orders, loyalty, admin) |

**Universal rules (all projects):** `/Users/macbookpro/Github/vibeCodingRules/AGENTS.md` — routing authority for security, patterns, naming, caching, testing, etc. This repo mirrors those rules in `.cursor/rules/*.mdc`. **When this handbook and vibeCodingRules disagree on universal behavior, vibeCodingRules wins** unless this document records an explicit, reviewed project exception.

**Future:** Sections marked _candidate for vibeCodingRules_ may be promoted upstream after the team stabilizes this format.

---

## 1. Rules for new functionality

Every new feature, route, or UI surface **must** follow these project rules in addition to vibeCodingRules.

### 1.1 Before you code

| Step | Action                                                                                                                 |
| ---- | ---------------------------------------------------------------------------------------------------------------------- |
| 1    | Read relevant domain rules in [README](../README.md) (checkout, orders, offers, chat, etc.)                            |
| 2    | Read [architecture.md](architecture.md) for boundaries (`@store/shared` vs `@store/shared/server`)                     |
| 3    | Skim vibeCodingRules per task type (`/Users/macbookpro/Github/vibeCodingRules/AGENTS.md` routing matrix)               |
| 4    | Run `npm run format:check && npm run typecheck && npm run lint && npm test && npm run build` before merge (same as CI) |

### 1.2 Placement

| Surface                | Where code lives                                                            |
| ---------------------- | --------------------------------------------------------------------------- |
| Storefront route UI    | `apps/web/src/app/<url-segment>/` — colocate `_components/` with the route  |
| Admin route UI         | `apps/admin/src/app/<route>/_components/`                                   |
| Shared primitives only | `components/ui/`, `components/layout/`, `components/forms/`                 |
| Cross-app domain logic | `packages/shared` (client-safe) or `packages/shared/server` (Node/DB only)  |
| DB models & atomic ops | `packages/db`                                                               |
| API handlers           | `apps/*/src/app/api/` — thin handlers; business logic in `lib/` or packages |

**Do not** import `@store/shared/server` or `@store/db` from client components (except `import type`).

### 1.3 Storefront API mutations (required sequence)

1. Rate limit (when public or abuse-sensitive)
2. `enforceSameOrigin` (when session cookie auth)
3. `getVerifiedCustomer()` (when customer auth required) — **never trust JWT claims alone**
4. `parseBody` + shared validators
5. Execute + DB (atomic for stock, offers, status)
6. Side effects (`void` notifications — never block response)
7. Safe DTO response

### 1.4 Admin API mutations (required sequence)

1. `requireSession(permission)` — auth, authZ, origin check, rate limit in one gate
2. `parseBody` + validators
3. Execute + DB
4. `bustAdminCaches()` when storefront-visible catalog/settings change
5. Fire-and-forget activity log / notifications
6. Safe DTO response

### 1.5 Security non-negotiables

| Rule                | Implementation                                                                                                                                                                                                                                     |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server-side pricing | Never trust client `unitPriceRupees` at checkout                                                                                                                                                                                                   |
| Stock               | Reserve at order placement; release on cancel/refund/return                                                                                                                                                                                        |
| Idempotency         | `idempotencyKey` on `POST /api/orders`                                                                                                                                                                                                             |
| Sessions            | `getVerifiedCustomer()` / `getVerifiedSession()` with DB enrichment                                                                                                                                                                                |
| Secrets             | Env or encrypted Integrations doc (`SETTINGS_ENCRYPTION_KEY`); mask in admin JSON serializers                                                                                                                                                      |
| Auth responses      | `responseHelpers` default to `Cache-Control: no-store` — only opt in to public caching for anonymous catalog JSON                                                                                                                                  |
| Payments            | Bank transfer / COD only — online gateway code was removed; do not reintroduce without review                                                                                                                                                      |
| Rate limits         | `checkRateLimit` / `enforcePublicRateLimit` (shared: Redis REST or MongoDB) on every public or cost-bearing route                                                                                                                                  |
| Indexes             | `autoIndex` is off in production — declare indexes in the schema (no `unique` + `index` duplicates) and ship them with `npm run db:indexes`; data changes that block an index (e.g. uniqueness) need an idempotent `scripts/*.mjs` migration first |

### 1.6 Performance expectations for new work

| Area                                | Expectation                                                                                                                                                                |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| List pages                          | SSR seed + client pagination where applicable                                                                                                                              |
| Catalog reads                       | Use existing `cached.ts` helpers or extend with `unstable_cache` + one of the `CACHE_TAGS`                                                                                 |
| Admin writes that affect storefront | Call `bustAdminCaches(tags)` (local `revalidateTag` + storefront `POST /api/revalidate` in `after()`); admin-only data → `bustAdminOnlyCaches()`                           |
| Public routes                       | Keep them static/ISR — never read `cookies()` / `searchParams` on a cached page; filters go client-side or through the `/_listing` rewrite                                 |
| Images                              | Use `ProductImage` / upload pipeline variants (pre-sized WebP; optimizer is off)                                                                                           |
| Client polling                      | Avoid it. If unavoidable: **one** shared store per resource (`useActiveOffers`, `unreadStore`), paused when hidden (`useVisibleInterval` in admin) — never per-card timers |
| Slow work in handlers               | `after()` for notifications, LLM calls, cache busts                                                                                                                        |
| Heavy UI                            | `next/dynamic` + idle deferral pattern from `AppShell`                                                                                                                     |
| Motion                              | Keep `RevealRoot` / route transitions; respect `prefers-reduced-motion`                                                                                                    |

### 1.7 Naming & files (project + vibeCodingRules)

| Prefer                                            | Avoid                                                                    |
| ------------------------------------------------- | ------------------------------------------------------------------------ |
| Domain verb names (`CreateProduct`, `TeamInvite`) | `*Panel`, `*Drawer`, `*Modal` on domain screens (legacy debt)            |
| PascalCase component files                        | `camelCase.tsx` for components (legacy in admin)                         |
| Plural REST nouns for new routes                  | Bare verbs in URL segments (`/cancel`, `/reconcile`) — legacy APIs exist |
| Co-locate route-only UI                           | New domain screens at `components/shared/` root                          |

### 1.8 Testing & CI today

| Status        | Policy                                                                                                                                                                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Unit tests    | **Vitest** — root `vitest.config.ts`, colocated `*.test.ts` in `packages/*/src` and `apps/*/src` (pricing, offers, order lifecycle, validation, rate limit, OTP hash, …). `TZ=UTC` pinned so Asia/Karachi logic is proven host-independent |
| CI runs       | `.github/workflows/ci.yml` on pushes/PRs to `main`: `format:check` → `typecheck` (apps + packages) → `lint` (apps + packages) → `npm test` → `build` (dummy `MONGODB_URI`; Node from `.nvmrc`, 22), then the `e2e` job (Playwright; report + traces uploaded on failure)                                         |
| E2E tests     | **Playwright** — `e2e/` (`npm run test:e2e`): in-memory MongoDB replica set + deterministic seed, both apps via `next build`/`next start`, OTP via the fenced test-only `e2e-capture` provider. Covers storefront smoke/SEO/a11y/consent, COD + bank-transfer checkout, cancel, admin fulfilment to delivered + loyalty, offer parity, wishlist, reviews, role permissions. See [setup.md → E2E tests](setup.md#e2e-tests) |

Behavior changes **must** include tests per vibeCodingRules `testing.md`. New customer- or staff-facing flows also get an E2E spec: role/label locators (`data-testid` only as a last resort), web-first assertions, no fixed sleeps, and a dedicated seeded product + customer phone per mutating flow.

---

## 2. Optimizations & improvements inventory (done)

Everything below is **already implemented**. Do not remove or bypass without updating this document and README/architecture.

### 2.1 Performance & caching

| Done                      | Detail                                                                                                                                    | Location / notes                                                           |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Long data cache + tags    | `unstable_cache` 1h (offers 5 min); tags `storefront` / `settings` / `catalog` / `offers`                                                 | `apps/web/src/lib/core/cached.ts`                                          |
| Cross-app revalidate      | Admin → storefront `POST /api/revalidate` (Bearer `REVALIDATE_SECRET`, `{ tags }`, `expire: 0`) inside `after()`                          | `bustAdminCaches()` in `apps/admin/src/lib/cached.ts`                      |
| Static routes             | `/` ISR redirect, `/{category}` SSG/ISR (`generateStaticParams`), `/deals`, `/about` 1h; PDP 60s; sitemap/robots 1h; OG images 1 day      | Route `export const revalidate`                                            |
| Filter rewrites           | `/?q=` → `/_search` (noindex); filtered document URLs → dynamic `/_listing/{category}`; soft navigations filter client-side               | `next.config.ts` `rewrites()`                                              |
| Proxy scope               | Auth proxy matcher `/account/:path*` only                                                                                                 | `apps/web/src/proxy.ts` (admin: `apps/admin/src/proxy.ts`)                 |
| Public CDN headers        | `s-maxage` + SWR on `/api/products`, `/api/facets`, `/api/search`, `/api/search/hints`, `/api/offers`                                     | Route handlers                                                             |
| Sold-out refresh          | Order that zeroes a variant expires `catalog` in `after()`                                                                                | `apps/web/src/lib/orders/notifications.ts`                                 |
| Two-tier server cache     | `React.cache()` per request + `unstable_cache` cross-request (admin: 30s tag `admin`)                                                     | Both `cached.ts`                                                           |
| Router stale cache        | `staleTimes` dynamic 30s / static 60s                                                                                                     | `experimental.staleTimes` in both `next.config.ts`                         |
| Idle route prefetch       | Catalog home + `/deals` only, fast connections only                                                                                       | `IdleRoutePrefetch.tsx`                                                    |
| Prefetch on intent        | Product cards / nav hover intent                                                                                                          | `usePrefetchOnIntent.ts`                                                   |
| Deferred client islands   | Chat, search, heavy drawers                                                                                                               | `next/dynamic` in `AppShell`, `ChatFabShell`, admin catalogs               |
| Package import tree-shake | Smaller lucide + shared imports                                                                                                           | `optimizePackageImports`                                                   |
| Bundle analyzer (web)     | `npm run analyze -w @store/web`                                                                                                           | `apps/web/next.config.ts`                                                  |
| Server externals          | pino, mongoose out of bundles                                                                                                             | `serverExternalPackages`                                                   |
| Infinite scroll           | SSR seed + client pages                                                                                                                   | `useInfiniteProducts`, `useInfiniteList`                                   |
| Offers: no polling        | One shared store; loaded once, re-checked on visibility at most every 5 min                                                               | `useActiveOffers.ts`                                                       |
| Chat polling budget       | Open chat ≥10s, idle back-off, parks when hidden / 15 min idle; unread badge one 5-min poller for signed-in / thread-marker visitors only | `@store/shared` `chatTransport.ts`, `apps/web/src/lib/chat/unreadStore.ts` |
| Admin polling             | Paused when the tab is hidden                                                                                                             | `useVisibleInterval.ts`                                                    |
| 304 / ETag polling        | Chat/inquiry `If-None-Match` / `?since`                                                                                                   | Chat API routes                                                            |
| Telemetry                 | One batched beacon on page hide → `/api/telemetry`; vitals sampled 10%; `AnalyticsEvent` TTL 90 days (`/api/vitals` removed)              | `StorefrontTelemetry.tsx`                                                  |
| Hero video                | `preload="none"`, attached after load + idle, skipped on Save-Data / 2g / 3g / reduced motion; `scripts/optimize-hero-video.mjs` encoder  | `HeroBackgroundVideo.tsx`                                                  |
| Content visibility        | `cv-auto-*` on long listings                                                                                                              | Shop/deals sections                                                        |
| Priority images           | `priority` + `sizes` on above-fold cards                                                                                                  | `ProductCard`, `ProductImage`                                              |
| Mongo connection          | 5s timeouts, `maxPoolSize` 5, zlib, IPv4; no boot-time query warming                                                                      | `packages/db/src/connection.ts`                                            |

### 2.2 Images & media

| Done                 | Detail                                                                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pre-sized R2 WebP    | Browser canvas ladder (thumb / card / detail / full + blur); `images.unoptimized: true` on web + admin                                                  |
| Direct-to-R2 uploads | Presigned PUT signs `content-type` + `content-length`; bodies never pass through the function (4.5 MB limit). Bucket CORS must allow admin-origin `PUT` |
| CSP                  | `img-src` / `media-src` / admin `connect-src` allowlist for R2 hosts + `AWS_S3_PUBLIC_URL_BASE`                                                         |
| Upload validation    | Magic-byte checks; allowlisted MIME (no SVG/HTML); capped declared sizes                                                                                |
| Dev DNS resolvers    | `configureDevDnsResolvers()` in `next.config.ts` + `instrumentation.ts`                                                                                 |

### 2.3 Security & commerce

| Done                         | Detail                                                                                                                                                                                                                                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Server-side pricing          | DB re-read + offer evaluation at order placement                                                                                                                                                                                                                                                             |
| Transactional placement      | Stock, offer usage, loyalty debit, order insert in one Mongo transaction; compensation fallback (`apps/web/src/lib/orders/placement.ts`)                                                                                                                                                                     |
| Order idempotency            | Compound unique `{ customerId, idempotencyKey }` (`npm run db:indexes`)                                                                                                                                                                                                                                      |
| Order numbers                | `counters` collection per year (Asia/Karachi)                                                                                                                                                                                                                                                                |
| Unpaid order caps            | Max 3 open `pending-payment` per customer; daily `expire-orders` cron releases stale reservations                                                                                                                                                                                                            |
| Status matrix                | `canTransitionOrderStatus` + one-step fulfillment; idempotent loyalty / offer-usage / stock flags                                                                                                                                                                                                            |
| Customer cancel              | `pending-payment` only                                                                                                                                                                                                                                                                                       |
| Session enrichment           | `getVerifiedCustomer()` / `getVerifiedSession()` + DB + short TTL cache                                                                                                                                                                                                                                      |
| Admin RBAC                   | `requireSession(permission)` on mutations; TOTP 2FA + `require2faForRoles` policy (only account / session / sidebar APIs pass `allowPendingTwoFactor`); per-email progressive login lockout                                                                                                                  |
| CSRF                         | `enforceSameOrigin` on storefront cookie-auth mutations (incl. `loyalty-balance`)                                                                                                                                                                                                                            |
| Shared rate limits           | Redis REST or MongoDB store (memory fail-open); IP from `CLIENT_IP_HEADER`                                                                                                                                                                                                                                   |
| OTP hardening                | Connectivity.pk only in prod (console throws); PK-mobile validation; per phone 5/h + 1-min resend; per IP 5/15 min; global `OTP_GLOBAL_HOURLY_CAP`; attempts counted atomically; codes hashed; masked phone in logs                                                                                          |
| AI cost guards               | Reply in `after()`; 20s timeout; ≤2 tool rounds; daily caps global / IP / customer                                                                                                                                                                                                                           |
| No-store default             | `responseHelpers` set `Cache-Control: no-store` unless the caller passes its own                                                                                                                                                                                                                             |
| Secrets at rest              | AES-256-GCM `enc:v2:<keyId>` (`SETTINGS_ENCRYPTION_KEY`, rotation via `_PREVIOUS` + `scripts/rotate-settings-key.mjs`); `enc:v1` / plaintext legacy values still read                                                                                                                                        |
| Order status races           | `claimOrderStatusTransition`                                                                                                                                                                                                                                                                                 |
| Atomic offer usage           | `incrementOfferUsageCounts` / `decrementOfferUsageCounts`                                                                                                                                                                                                                                                    |
| Password security            | Web Crypto PBKDF2 (`passwordHash.ts`), hashed reset tokens, session kill on password change; new admin passwords `validateNewPassword` (12+, common-list); current password required to change own email / password; constant-time forgot-password (`after()` + fixed minimum delay, absolute base URL only) |
| Integration masking          | Admin API masks keys before JSON                                                                                                                                                                                                                                                                             |
| Security headers             | CSP, HSTS (prod), `X-Frame-Options`, `nosniff`, `Permissions-Policy`                                                                                                                                                                                                                                         |
| Separate auth cookies        | Storefront vs admin                                                                                                                                                                                                                                                                                          |
| `@store/shared/server` split | Notifications / DB-only code out of client bundle                                                                                                                                                                                                                                                            |
| Chat access                  | `resolveChatAccess()` — customer or signed guest cookie                                                                                                                                                                                                                                                      |
| Loyalty balance              | `POST /api/loyalty-balance` session-only + same-origin (no phone enumeration)                                                                                                                                                                                                                                |
| Team invite fix              | Owner role invite requires super-admin                                                                                                                                                                                                                                                                       |
| Log masking                  | Emails / phones masked in auth + OTP logs                                                                                                                                                                                                                                                                    |

### 2.4 Build, ops & resilience

| Done                         | Detail                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fail-fast env                | `assertServerEnv` at boot (web + admin) — `AUTH_SECRET` + `MONGODB_URI` required; admin warns when neither `ADMIN_SITE_URL` nor `AUTH_URL` is an absolute URL                                                                                                                                                                                              |
| Mongo pre-connect            | Background connect in `instrumentation.ts`                                                                                                                                                                                                                                                                                                                 |
| Build without Mongo          | SEO/settings/`/` redirect fall back; CI builds with a dummy URI                                                                                                                                                                                                                                                                                            |
| Error monitoring             | `onRequestError` in both `instrumentation.ts` → structured log with `requestId` (`REQUEST_ID_HEADER` / default header chain)                                                                                                                                                                                                                               |
| Client error reporting       | `ClientErrorReporter` (root layout) + `error.tsx` / `global-error.tsx` → `@store/shared` `reportClientError` (dedupe, 5/page, 2 KB msg / 8 KB stack, path without query) → `POST /api/client-errors` (same-origin, 20/IP/10 min, 16 KB cap, pino warn, no DB)                                                                                              |
| Health check                 | `GET /api/health` (DB ping, 503 when down) for uptime monitors                                                                                                                                                                                                                                                                                             |
| Backups                      | Nightly `mongodump` → `age`-encrypted (`BACKUP_AGE_RECIPIENT`, fails without it) → R2 `backups/`, pruned after `BACKUP_RETENTION_DAYS` (default 30) (`.github/workflows/db-backup.yml`, skips until secrets set; restore drill in go-live §11)                                                                                                             |
| Crons                        | `expire-orders` hourly, `seo-reconcile` / `loyalty-expiry` / `health-digest` daily, `notifications` every 15 min — GitHub Actions `scheduled-jobs.yml`, `scripts/run-cron.mjs`, or `apps/web/vercel.json` (`CRON_SECRET`). Every route is wrapped in `withCronRun` (auth + `CronRun` row + optional `CRON_HEARTBEAT_URL_<JOB>` ping) — use it for new jobs |
| Skipped builds (Vercel)      | `ignoreCommand: turbo-ignore` in both `vercel.json`                                                                                                                                                                                                                                                                                                        |
| Dependabot                   | Weekly npm (grouped), monthly Actions                                                                                                                                                                                                                                                                                                                      |
| Timezone                     | All store date logic in Asia/Karachi (offer schedules incl. overnight windows, dashboards, formatters, order-number year)                                                                                                                                                                                                                                  |
| Transpile workspace packages | `@store/db`, `@store/shared`, `@store/ui`                                                                                                                                                                                                                                                                                                                  |

### 2.5 UX, motion & storefront polish

| Done                     | Detail                                                                                 |
| ------------------------ | -------------------------------------------------------------------------------------- |
| Motion preserved         | `RevealRoot`, `.reveal`, `NavigationProgress`, `RouteTransition`                       |
| `prefers-reduced-motion` | Shortens/disables animation — motion not removed for perf                              |
| Loading skeletons        | 24× `loading.tsx` (web + admin)                                                        |
| Error boundaries + retry | Root + checkout/account + admin feature `error.tsx`; admin inquiry panel error + retry |
| Empty states             | Cart, shop listings, workspace panes, search                                           |
| Mobile-first web         | `MobileHeader`, bottom tab bar, 2-col grid default                                     |
| Admin mobile             | `MobileTopBar`, drawer nav                                                             |
| Optimistic UI            | Cart, chat, filters; admin list patch/remove                                           |
| Cart reconcile           | Server refresh before checkout                                                         |
| Filters in URL           | Shareable search/filter state                                                          |
| Design tokens (web)      | CSS variables — color, radius, z-index, type                                           |
| Skip nav                 | Web `AppShell` + admin `Shell`                                                         |
| Dirty-form guard         | `useUnsavedChangesGuard` on product / offer / order drawers + settings                 |
| Sign-out                 | Clears cart + signed-in flag, then a full document load drops every client cache       |
| Toast a11y               | `aria-live`                                                                            |

### 2.6 Payments & notifications

| Done                | Detail                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------ |
| Bank transfer + COD | Only payment methods; card / gateway code removed; legacy `card` orders show “Message us to pay” |
| Staff email         | Orders, chat, escalation (fire-and-forget / `after()`)                                           |
| Customer OTP        | Connectivity.pk WhatsApp gateway (`connectivityPkProvider.ts`)                                   |
| Shop Health         | Admin dashboard misconfig warnings                                                               |
| SMTP                | Password reset + staff email                                                                     |

### 2.7 Admin & data

| Done                   | Detail                                                     |
| ---------------------- | ---------------------------------------------------------- |
| Admin cache bust       | `bustAdminCaches()` / `bustAdminOnlyCaches()` on mutations |
| Activity log           | Non-blocking audit trail                                   |
| Scoped settings writes | Allowlisted keys per route                                 |
| Serializers per app    | Different DTOs for same Mongo documents                    |
| Permissions catalog    | Typed permission keys shared client/server                 |

### 2.8 Documentation & CI

| Done                                | Detail                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------ |
| Domain README                       | Exhaustive business rules                                                                  |
| Go-live runbook                     | [go-live.md](go-live.md) — per-app env, scheduled jobs, Vercel / Docker / other Node hosts |
| Setup, architecture, audit, catalog | `docs/`                                                                                    |
| `.env.example`                      | Documented variables                                                                       |
| GitHub CI                           | `format:check` + `typecheck` + `lint` + `test` + `build` on `main` / PRs                   |
| Cursor rules                        | `.cursor/rules/*.mdc` ↔ vibeCodingRules                                                    |

---

## 3. vibeCodingRules alignment — conflicts & gaps

Audit date: June 2026; re-verified September 2026 (audit rows #110/#111 in [audit-2026-09.md](audit-2026-09.md)). **Do not treat as launch blockers** unless marked high and security-related. Use as backlog and guardrails for new code.

### 3.1 Severity legend

| Level       | Meaning                                                                               |
| ----------- | ------------------------------------------------------------------------------------- |
| **High**    | Security, caching of auth data, or broken UX on failure — fix when touching that area |
| **Medium**  | Standards drift, perf left on table, maintainability                                  |
| **Low**     | Style, legacy naming, documented exceptions                                           |
| **Missing** | Infrastructure vibeCodingRules expects but project lacks                              |
| **OK**      | Intentional deviation — do not “fix” without product decision                         |

### 3.2 Closed since June 2026

| Former gap                                                                                | Resolution                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No `no-store` in `responseHelpers`                                                        | Default `Cache-Control: no-store` on every helper                                                                                                                                                                                           |
| No request / correlation ID                                                               | `requestIdFrom()` (`REQUEST_ID_HEADER` or `x-request-id` → `x-vercel-id` → `cf-ray` → … → UUID) in `onRequestError` logs                                                                                                                    |
| Dev OTP provider logs full code + phone                                                   | Masked phone; plain console only in dev; provider throws in production                                                                                                                                                                      |
| Rate limits in-memory only                                                                | Redis REST or MongoDB shared store (memory fail-open)                                                                                                                                                                                       |
| Admin inquiry infinite skeleton                                                           | Error state + retry                                                                                                                                                                                                                         |
| `loyalty-balance` without `enforceSameOrigin`                                             | Added                                                                                                                                                                                                                                       |
| No public cache headers on catalog JSON                                                   | `s-maxage` + SWR on products / facets / search / hints / offers                                                                                                                                                                             |
| No global client-cache clear on logout                                                    | Sign-out does a full document load after clearing cart + auth flag                                                                                                                                                                          |
| Admin images thinner than web                                                             | Moot — both apps use `unoptimized` pre-sized WebP                                                                                                                                                                                           |
| Full email in auth logs                                                                   | `maskEmail` in admin login + forgot-password                                                                                                                                                                                                |
| No admin skip-nav                                                                         | Added in admin `Shell`                                                                                                                                                                                                                      |
| No dirty-form guard                                                                       | `useUnsavedChangesGuard` (product, offer, order, settings)                                                                                                                                                                                  |
| No automated tests / CI build / CI format check                                           | Vitest + CI `format:check`, `test`, `build`                                                                                                                                                                                                 |
| Oversized hot files (`ProductsCatalog`, `orders/route.ts`, `inquiryConversationPanel`, …) | Split; largest source files now ~500 lines                                                                                                                                                                                                  |
| Turbo `dev --parallel` deprecation                                                        | Removed                                                                                                                                                                                                                                     |
| Account / customer-thread routes un-rate-limited; parse-before-rate-limit                 | Per-customer limits on profile, addresses, customer-threads; limits run before body parse (orders, admin forgot/reset password)                                                                                                             |
| `assertServerEnv` checks only 2 vars                                                      | Still fails hard on `AUTH_SECRET` / `MONGODB_URI`; now also warns in production for each missing recommended var (REVALIDATE_SECRET, CRON_SECRET, Upstash, SETTINGS_ENCRYPTION_KEY)                                                         |
| `console.error` in client error boundaries                                                | Dev-only; production errors are logged server-side by `onRequestError`, client-side ones via `reportBoundaryError` → `/api/client-errors`                                                                                                   |
| Silent fetch failures (deals, facets, search, admin pickers)                              | Inline error + retry; best-effort background fetches commented as such                                                                                                                                                                      |
| ~30 `setState`-in-effect disables                                                         | 0 react-hooks disables left (`useIsHydrated`, render-time state adjustment, derived values)                                                                                                                                                 |
| No admin bundle analyzer                                                                  | `npm run analyze -w @store/admin`                                                                                                                                                                                                           |
| Duplicated web/admin helpers                                                              | `scheduleStateUpdate`, `prefetchAllowed`, `ColoredPill`, `RouteTransition`, `StoreSettingsProvider`, `Popover` shared; remaining look-alikes (Toast, Skeleton, FilterDropdown, NavigationProgress, RevealRoot) intentionally differ per app |
| Dormant Meta WhatsApp Cloud notification code                                             | Removed (never sent — no templates were wired); email is the only notification channel                                                                                                                                                      |

### 3.3 Medium — security & API (open)

| Gap                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSP still needs `'unsafe-inline'` for scripts + styles (no nonce pipeline)                                                                                                  |
| Legacy REST **verb paths**: `/api/cart/reconcile`, `/api/orders/.../cancel`, `/api/offers/resolve`, `/api/cleanup`, `/api/auth/forgot-password`, `/api/auth/reset-password` |
| Singular collections: `/api/team`, `/api/chat`, `/api/session`, `/api/activity`                                                                                             |

### 3.4 Medium — caching & performance (open)

| Gap                                                    |
| ------------------------------------------------------ |
| No SWR/React Query — custom stores + scattered `fetch` |

### 3.5 Medium — logging (open)

| Gap |
| --- |

### 3.6 Medium — naming & structure (open)

| Gap                                                                                              |
| ------------------------------------------------------------------------------------------------ |
| Domain components with `*Panel`, `*Drawer`, `*Modal`, `*Catalog` — legacy                        |
| camelCase component files in admin (`settings*Tab.tsx`, `integrationCredentialsPanel.tsx`, etc.) |
| `ProductWizardStep1.tsx`, `ProductWizardStep2.tsx` — numeric disambiguation                      |
| `apps/web/src/components/shared/` — ~48 domain files; acts as second feature root                |

### 3.7 Medium — UI & formatting (open)

| Gap                                                 |
| --------------------------------------------------- |
| Some touch targets &lt; 44px (filters, dense admin) |

### 3.8 Low (open)

| Gap                                                                 |
| ------------------------------------------------------------------- |
| Search uses raw `<img>` — documented in `SearchOverlay.tsx`         |
| No dark mode (N/A until product wants theming)                      |
| cursor-sync docs path `macbook` vs machine `macbookpro` — docs only |

### 3.9 Missing infrastructure

| Item                                                                        | vibeCodingRules file    |
| --------------------------------------------------------------------------- | ----------------------- |
| Pre-commit hooks (Husky / lint-staged)                                      | git-workflow.md         |
| DB migration framework (one-off `scripts/*.mjs` only; Mongoose schema-only) | database.md             |
| Unified client cache (SWR/React Query)                                      | frontend.md, caching.md |

### 3.10 Intentional / acceptable deviations (do not break without ADR)

| Deviation                         | Reason                                          |
| --------------------------------- | ----------------------------------------------- |
| REST verb URL segments            | Existing API contract; renames are breaking     |
| Singular `/api/chat`, `/api/team` | Established shape                               |
| Chat polling vs WebSocket         | Product choice; budgeted polling (§2.1)         |
| No i18n                           | Single locale — skip internationalization.md    |
| Memory rate-limit fallback        | Only when the shared store errors (fail-open)   |
| `ProductCard` + `Card` primitive  | naming.md Card exception                        |
| `unoptimized` images (both apps)  | Pre-sized R2 WebP — no `/_next/image` optimizer |
| Motion animations kept            | Product requirement; reduced-motion only        |

---

## 4. What is well aligned (keep doing this)

| Area                  | Evidence                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------- |
| Monorepo layout       | `apps/web`, `apps/admin`, `packages/{db,shared,ui}`                                                      |
| Session verification  | DB-enriched sessions both apps                                                                           |
| Admin API auth        | `requireSession(permission)` on mutations                                                                |
| Checkout security     | Server pricing, stock, idempotency, CSRF                                                                 |
| Secrets               | Env-driven; masked in admin serializers                                                                  |
| Security headers      | Both `next.config.ts` files                                                                              |
| Structured logging    | `pino` + redaction; `console.*` only in client error boundaries, the dev OTP printer and boot env errors |
| Web perf stack        | Static/ISR, `unstable_cache` + cross-app tags, CDN JSON, pre-sized images, bundle tools                  |
| Documentation density | README + docs/ per documentation.md                                                                      |
| Cursor rules install  | `.cursor/rules` mirror vibeCodingRules                                                                   |

---

## 5. Suggested fix backlog (priority order)

Use when scheduling post-launch hardening. **New features should not copy patterns marked “gap”.**

| Priority | Item                                                                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 1        | CSP nonces on already-dynamic routes (`/account`, `/checkout`) to drop `'unsafe-inline'` there — not on cached pages (would make them dynamic) |
| 2        | Naming/structure refactors (panels → domain names) — large effort                                                                              |

---

## 6. New developer checklist (first week)

| Day | Task                                                                                                                                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | [setup.md](setup.md) — install, `.env.local`, `npm run dev`                                                                                  |
| 2   | Read [README](../README.md) § checkout, orders, offers, chat                                                                                 |
| 3   | Read [architecture.md](architecture.md) + **this handbook** §1                                                                               |
| 4   | Skim vibeCodingRules `AGENTS.md` + `security.md`, `code-patterns.md`                                                                         |
| 5   | Run `npm run format:check && npm run typecheck && npm run lint && npm test && npm run build`                                                 |
| 6   | Walk [website-audit.md](website-audit.md) smoke paths locally                                                                                |
| 7   | Before first PR: confirm no `@store/shared/server` in client components; no per-component poll timers; no new dynamic reads on static routes |

---

## 7. Maintaining this document

| When                                        | Update                                          |
| ------------------------------------------- | ----------------------------------------------- |
| New optimization shipped                    | Add row to §2 (correct section)                 |
| New vibeCodingRules conflict found or fixed | Update §3; remove from backlog §5 when done     |
| CI/testing changes                          | Update §1.8 and §3.9                            |
| Promoted rule to vibeCodingRules            | Note in §1 header; trim duplicate if upstreamed |
| Behavior change affecting domain            | Update [README](../README.md) in same PR        |

**Format rules for edits:** Keep tables dense; use **bold labels**; no scratch prose; link to code paths not pasted blocks; one line per table row where possible.

---

## 8. Launch readiness snapshot

| Criterion                                                                                   | Status (codebase)                                                   |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `format:check` + `typecheck` + `lint` + `test` + `build`                                    | Enforced in CI                                                      |
| Security core (pricing, transactional orders, sessions, RBAC, shared rate limits, OTP caps) | Implemented                                                         |
| Performance stack (static/ISR, cross-app tags, CDN JSON, images, polling budget)            | Implemented                                                         |
| 100% vibeCodingRules compliance                                                             | No — see §3                                                         |
| Automated tests                                                                             | Unit (Vitest) + E2E (Playwright, in-memory DB) in CI; live-gateway smoke still manual |
| Production ready                                                                            | Yes **after** [go-live.md](go-live.md) integrations + one E2E order |
