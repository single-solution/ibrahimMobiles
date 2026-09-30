# Ibrahim Mobiles

Domain specification for the storefront, checkout, chat, loyalty, orders, and admin console. Use during development and full-site audits.

---

## Documentation

| Document                                             | Purpose                                                                         |
| ---------------------------------------------------- | ------------------------------------------------------------------------------- |
| [Setup & onboarding](docs/setup.md)                  | Install, env vars, local dev, troubleshooting                                   |
| [Go-live runbook](docs/go-live.md)                   | Production deploy (Vercel, Docker / VPS, any Node host), jobs, launch checklist |
| [Architecture](docs/architecture.md)                 | Monorepo layout, apps, packages, MongoDB, security boundaries                   |
| [Catalog operations](docs/catalog.md)                | Products, attributes, pools, variants in Admin                                  |
| [Website audit guide](docs/website-audit.md)         | Checklist for auditing storefront + admin                                       |
| [Engineering handbook](docs/engineering-handbook.md) | Project standards, optimizations inventory, vibeCodingRules gaps, new-dev rules |
| [SEO automation plan](docs/seo-automation-plan.md)   | Intent surfaces, AI batch copy, glossary, feeds (GEO/AIO + organic + Shopping)  |

```mermaid
graph LR
  README[README — rules]
  SETUP[setup.md]
  GOLIVE[go-live.md]
  ARCH[architecture.md]
  CAT[catalog.md]
  AUDIT[website-audit.md]
  HANDBOOK[engineering-handbook.md]
  README --> AUDIT
  README --> HANDBOOK
  SETUP --> GOLIVE
  GOLIVE --> ARCH
  CAT --> README
```

**Apps:** Storefront `@store/web` (port 3000) · Admin `@store/admin` (port 3001) · Packages `@store/db`, `@store/shared`, `@store/ui`.

---

## 1. Catalog & domain rules

### Data source

- **MongoDB** is the catalog source of truth — categories, grades, attributes, brands, products, variants.
- **Admin CRUD** or database restore; no bundled seed data in the repo.
- **Orders are snapshots** — each line stores `productName`, `variantSummary`, `unitPriceRupees` at placement.

### Attribute model

```mermaid
flowchart TB
  subgraph category [Category layer]
    A[Global attributes + options]
    G[Grades]
    B[Brands]
  end
  subgraph product [Product layer]
    P[attributeSlugs]
    POOL[attributeOptionPool]
    CUSTOM[attributeCustomOptions]
  end
  subgraph sku [Variant layer]
    V[gradeSlug + price + qty + attribute picks]
  end
  A --> P
  P --> POOL
  P --> CUSTOM
  POOL --> V
  CUSTOM --> V
  G --> V
```

| Layer                  | Where                                             | Purpose                                                                                                                      |
| ---------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Category attribute** | `attributes` collection                           | Shared dimensions (Storage, Color, PTA, …) with `options[]` for filters and labels.                                          |
| **Product config**     | `attributeSlugs`, pools, custom options, defaults | Which dimensions apply; whitelisted values; product-only values.                                                             |
| **Variant row**        | `products.variants[]`                             | SKU: `gradeSlug`, `priceRupees`, `quantity`, `forceOutOfStock`, `warrantyDays` (default **14 days** when unset), attributes. |

**Rule:** Variant values must sit in the product pool. Duplicate combinations within the same grade are rejected.

### Visibility cascade

```mermaid
flowchart TD
  P[Product] --> A{Active?}
  A -->|No| X[Hidden]
  A -->|Yes| AR{Archived?}
  AR -->|Yes| X
  AR -->|No| V{Has variants?}
  V -->|No| X
  V -->|Yes| C{Category active?}
  C -->|No| X
  C -->|Yes| BR{Brand active?}
  BR -->|No| X
  BR -->|Yes| OK[Visible on storefront]
```

### Core entities

| Entity        | Key rules                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------ |
| **Category**  | Slug, marketing content, SEO. Inactive → all products hidden.                              |
| **Brand**     | Per-category scope. Product form filters brands by category.                               |
| **Grade**     | Condition tier — badge, color, notes, video on PDP.                                        |
| **Attribute** | Filter visibility (always / by brand / by grade); card position on listings.               |
| **Product**   | Up to **8** shared images; `isActive`, `isArchived`, `isFeatured`.                         |
| **Variant**   | In stock when `quantity > 0` and not `forceOutOfStock`. Stock reserved at order placement. |

---

## 2. Storefront shell & navigation

### Layout map

```mermaid
flowchart TB
  subgraph desktop [Desktop]
    DH[Header: Home · Deals · About · Search · Account · Cart]
    MAIN[Page content]
    FAB[Chat FAB — Ask us!]
    DH --> MAIN
    MAIN --> FAB
  end
  subgraph mobile [Mobile]
    MH[Compact header]
    MTAB[Tab bar: Home · Deals · Support · Cart · Account]
    MH --> MAIN2[Page content]
    MAIN2 --> MTAB
  end
```

| Surface                | Behavior                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------- |
| **Desktop header**     | Home, Deals, About, Search overlay, Account/Sign in, Cart dropdown.                                |
| **Mobile tab bar**     | Home, Deals, **Support** (chat), Cart, Account.                                                    |
| **Chat**               | On **every** storefront page when enabled — desktop FAB + mobile Support tab. Disabled → WhatsApp. |
| **Notice banner**      | Optional; dismissible per session (Settings → Notices).                                            |
| **Chat / search load** | Deferred after idle (~1.5s) to reduce initial blocking.                                            |

### Route map

| Route                      | Behavior                                                                                                                                                                                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                        | Static (ISR) redirect to the first active category. `/?q=` is rewritten to the internal `/_search` route → global search (24/page, max 100 chars, `noindex`).                                                                                                 |
| `/{category}`              | Static (SSG/ISR) listing; filters resolve client-side via `/api/products` + `/api/facets`. A filtered **document** request (shared link, crawler) is rewritten to the internal `/_listing/{category}` route for server-rendered HTML. Inactive → coming soon. |
| `/{category}/{slug}`       | PDP; wrong category in URL → canonical redirect.                                                                                                                                                                                                              |
| `/deals`                   | Catalog deal pills + checkout offer chips + product grid.                                                                                                                                                                                                     |
| `/cart`                    | Full-page cart (browser storage).                                                                                                                                                                                                                             |
| `/checkout`                | Guests can view; **place order requires sign-in**.                                                                                                                                                                                                            |
| `/checkout/success?order=` | Confirmation — auth required.                                                                                                                                                                                                                                 |
| `/about`                   | Marketing — hero, categories, process, grades, visit store.                                                                                                                                                                                                   |
| `/account/*`               | Protected except `/account/sign-in`.                                                                                                                                                                                                                          |

Reserved segments (not categories): `about`, `account`, `api`, `cart`, `checkout`, `deals`. Only `/account/*` runs the auth proxy (`apps/web/src/proxy.ts`); every other route stays CDN-cacheable.

---

## 3. Search, shop & deals

### Search overlay flow

```mermaid
flowchart LR
  OPEN[Open overlay] --> LEN{Query length}
  LEN -->|under 2 chars| HINTS[Hints + recent searches]
  LEN -->|2+ chars| LIVE[Live results max 10]
  LIVE --> SUBMIT[Submit to /?q=]
```

| Rule            | Value                                                    |
| --------------- | -------------------------------------------------------- |
| Debounce        | ~350ms                                                   |
| Recent searches | 5 in browser storage                                     |
| API rate        | 60/min/IP                                                |
| Search backend  | Atlas Search when index exists; regex fallback otherwise |

### Category listing

| Filter (AND)  | URL param     |
| ------------- | ------------- |
| Brand         | `brand`       |
| Grade         | `grade`       |
| Price         | `min`, `max`  |
| In stock only | `stock=1`     |
| Sort          | `sort`        |
| Text          | `q`           |
| Attributes    | `attr.{slug}` |

**Pagination:** 24/page (max 60); infinite scroll + load-more fallback.

### Deals surfaces

```mermaid
flowchart LR
  CD[Catalog deal] --> DEALS[/deals pills]
  CD --> CARD[Card badge]
  CD --> PDP[PDP pill + auto-apply]
  CO[Checkout offer] --> CHIPS[Deals header chips]
  CO --> CART[Cart + checkout]
```

---

## 4. Product detail (PDP)

```mermaid
flowchart TD
  G[Gallery] --> CFG[Configurator]
  CFG -->|incomplete| WAIT[Price hidden]
  CFG -->|complete| BUY[Price · qty · Add to cart]
  CFG --> GS[Grade showcase]
  CFG --> REL[Related products]
  PDP_CTX[Chat context] -.->|open from PDP| CHAT[Support chat]
```

| Feature       | Rule                                                            |
| ------------- | --------------------------------------------------------------- |
| URL sync      | `grade` + attribute slugs; invalid combos reset client-side.    |
| Qty cap       | min(stock − cart qty, **10**/line).                             |
| Catalog deals | Badge on gallery + guidance pill; checkout offers never on PDP. |
| Closest match | Nearest stocked variant + WhatsApp when exact combo missing.    |
| Related       | Same category + brand — show **4** from pool of **8**.          |

---

## 5. Cart & checkout

### Checkout journey

```mermaid
flowchart TD
  CART[Cart] --> CHK[Checkout page]
  CHK --> AUTH{Signed in?}
  AUTH -->|No| GATE[Sign-in panel + read-only summary]
  AUTH -->|Yes| FORM[Contact · Delivery · Payment · Loyalty]
  FORM --> POL[Policy notice + modals]
  POL --> PLACE[Place order — server validates]
  PLACE --> OK[Success page]
```

### Price calculation (server only)

```mermaid
flowchart TD
  A[Sum DB variant prices] --> B[Apply offers]
  B --> C{COD selected?}
  C -->|Yes| D[COD surcharge %]
  C -->|No| E[No payment surcharge]
  D --> F[Shipping fee]
  E --> F
  F --> G{Redeem points?}
  G -->|Yes| H[Subtract loyalty]
  G -->|No| I[Final total]
  H --> I
```

### Cart limits

| Rule           | Value                                |
| -------------- | ------------------------------------ |
| Max lines      | 20 product+variant pairs             |
| Max qty / line | 10 (or stock cap)                    |
| Storage        | Browser localStorage; cross-tab sync |
| Catalog offers | Locked on line at add-to-cart        |

### Checkout steps

| Step          | Rules                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Contact**   | Name min 2 chars; phone read-only from account.                                                                                                                                                                                                                                                                                                                                                |
| **Delivery**  | **Pickup** — free. **Courier** — flat fee (default **Rs 1,500**, admin-configurable) unless subtotal **after offers** ≥ threshold (default **Rs 50,000**) → free, or a checkout offer grants free shipping. Courier requires recipient, street (min 2 chars) and **city**.                                                                                                                     |
| **Payment**   | **Bank transfer** and/or **cash on delivery**. Admin toggles each method. **Bank transfer (default):** transfer online → send payment screenshot on WhatsApp (contact number) → admin confirms. **COD:** order confirms immediately; pay cash on delivery. **COD surcharge:** admin % on merchandise subtotal after offers. Optional chip notes per method. Online card payments were removed. |
| **Loyalty**   | Min **100** pts; max **20%** of subtotal; 1 pt = Rs 1. Blocked when checkout offer disallows points.                                                                                                                                                                                                                                                                                           |
| **Policies**  | Placing order agrees to return + privacy policies. Links open **modals** with admin HTML — no checkbox.                                                                                                                                                                                                                                                                                        |
| **Placement** | Idempotency key **required** (unique per customer); max **5** placements / **15 min**; max **3** open `pending-payment` orders per customer; server re-prices every line from DB; stock, offer usage, loyalty debit and order insert run in one Mongo transaction (step-by-step compensation on a standalone dev server).                                                                      |

### Checkout security (server authority)

| Rule            | Behavior                                                                                                                                                                                                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Pricing**     | Totals computed only on server from live variant prices — client cart amounts are never trusted.                                                                                                                                                                                                              |
| **Offers**      | Only active + eligible offers apply; discount capped at subtotal; catalog line offer must match server lock; usage reserved atomically before order create (rolled back on failure).                                                                                                                          |
| **Idempotency** | `idempotencyKey` required on `POST /api/orders` — duplicate parallel submits return the same order.                                                                                                                                                                                                           |
| **Stock**       | Reserved at placement; released on cancel / refund before delivery. Delivery **consumes** the stock — delivered/returned goods are never auto-restocked (staff restock returns by hand). Unpaid bank-transfer orders are auto-cancelled after `ORDER_RESERVATION_HOURS` (default **48**) by the nightly cron. |
| **Payments**    | Bank transfer and COD only — all online card / gateway code, webhooks and settings were removed.                                                                                                                                                                                                              |
| **Rate limits** | Checkout, cancel, OTP, chat, and public catalog APIs rate-limited per IP + identifier. Shared across instances via MongoDB (or a Redis REST store when configured); per-instance memory only as a fail-open fallback.                                                                                         |

### Payment methods (checkout)

| Method           | ID              | Notes                                                                                                                                                                                                                                                         |
| ---------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bank transfer    | `bank-transfer` | Toggle: `paymentBankTransferEnabled` (default on). Enter bank name and account number or IBAN in **Settings → Payments** — chip hidden and API blocked until details exist. Order stays **`pending-payment`** until admin confirms after WhatsApp screenshot. |
| Cash on delivery | `cod`           | Toggle: `paymentCodEnabled`; surcharge: `codSurchargePercent`. Order status **`confirmed`** on placement; pay cash when the parcel arrives.                                                                                                                   |

**Rule:** No online payment. `card` survives only as a stored value on legacy orders, which display **“Message us to pay”**.

---

## 6. Authentication & account

```mermaid
sequenceDiagram
  actor User
  participant UI as Sign-in page
  participant API as OTP API

  User->>UI: Enter phone
  UI->>API: Request OTP
  Note over API: 6-digit code sent on WhatsApp (Connectivity.pk)
  User->>UI: Enter code
  UI->>API: Verify
  API-->>UI: Session cookie 30 days
  Note over API: Claims guest chat threads
```

| Rule          | Value                                                                                                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Identity      | Phone only; no passwords                                                                                                                                                                                     |
| OTP           | 6 digits; **5 min** TTL; **5** max wrong guesses                                                                                                                                                             |
| Phone format  | Pakistani mobile numbers only                                                                                                                                                                                |
| Issue limits  | Per phone **5** / hour + **1 min** resend throttle (UI cooldown **30s**); per IP **5** / **15 min**; store-wide `OTP_GLOBAL_HOURLY_CAP` (default **300**) / hour                                             |
| Verify limits | **10** / **15 min** per IP + phone; wrong guesses counted atomically                                                                                                                                         |
| Delivery      | **Connectivity.pk WhatsApp gateway** (`OTP_PROVIDER=connectivity-pk`; credentials in Admin → Integrations or `CONNECTIVITY_*` env). `console` provider prints codes in **dev only** and throws in production |
| Addresses     | Max **6**; cannot delete last                                                                                                                                                                                |
| Sign-out      | Clears session, guest chat cookies, cart                                                                                                                                                                     |

### Account pages

| Page                   | Content                                                                                                           |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `/account`             | Stats, order filters, loyalty card                                                                                |
| `/account/profile`     | Name, city, addresses                                                                                             |
| `/account/orders/[id]` | Timeline, items, payment, loyalty, **cancel** while `pending-payment` only (confirmed orders → message the store) |

---

## 7. Chat & AI assistant

### Entry & availability

```mermaid
flowchart LR
  subgraph enabled [Chat enabled]
    D[FAB desktop]
    M[Support tab mobile]
    ALL[All storefront routes]
  end
  subgraph disabled [Chat disabled]
    WA[WhatsApp from Support tab]
  end
```

| Rule                | Default                                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Guest messages      | **5** → sign-in gate                                                                                                 |
| Polling (open chat) | ≥ **10s** focused, backs off when idle; stops when the tab is hidden or after **15 min** idle                        |
| Unread badge        | One shared poller every **5 min**, only for signed-in customers or browsers that opened a thread; paused when hidden |
| Message max         | **4,000** chars                                                                                                      |
| Anonymous cookie    | **90** days                                                                                                          |
| Nudge delay         | **7** min idle (dismissible)                                                                                         |

### Bot pause states

```mermaid
stateDiagram
  [*] --> Active: Thread open
  Active --> Escalated: AI tool or keyword
  Active --> ManualPause: Admin Pause bot
  Escalated --> Active: Agent reply
  ManualPause --> Active: Admin Resume bot
  Escalated --> ManualPause: Admin Pause bot
  note right of Escalated: 3 min grace bot silent
  note right of ManualPause: Agent reply does not resume
```

| Pause type     | Trigger                                                         | Cleared by                            |
| -------------- | --------------------------------------------------------------- | ------------------------------------- |
| **Escalation** | `escalate_to_human` tool or keywords (`speak to`, `manager`, …) | Agent reply (unless manual pause set) |
| **Manual**     | Admin **Pause bot**                                             | Admin **Resume bot** only             |

### Customer UI when paused

| Element          | Behavior                                        |
| ---------------- | ----------------------------------------------- |
| Banner           | Highlighted — team reviewing; can still message |
| Subtitle         | “Team is reviewing — you can still message us”  |
| Footer           | Reminder that a teammate will follow up         |
| Typing indicator | Hidden while paused                             |

### Admin inquiries UI when paused

| Location       | Shows                                                   |
| -------------- | ------------------------------------------------------- |
| Sidebar row    | Alert border + icon; **Bot off** or **Escalated** badge |
| Header         | Badge + Pause / Resume bot                              |
| Below header   | Why / when / who paused                                 |
| Above composer | **Bot status: Paused** bar                              |

### Assistant capabilities

- Auto-reply when enabled and thread not paused. The reply is generated in `after()` so the customer's POST returns immediately.
- Cost guards: **20s** provider timeout, max **2** tool rounds, daily caps `ASSISTANT_DAILY_CAP` (500 global), `ASSISTANT_DAILY_PER_IP` (60), `ASSISTANT_DAILY_PER_CUSTOMER` (40) — over budget → deterministic data-driven fallback reply.
- Pacing: read phase → typing phase with character-based delays.
- Tools: catalog search, stock, deals, session-scoped orders/loyalty.
- PDP context passed when chat opened from product page.

---

## 8. Loyalty & offers

### Offer types

```mermaid
flowchart TB
  subgraph catalog [Catalog deal]
    CL[Per cart line]
    PDP_LOCK[Locked at add-to-cart]
    ONE[One deal per product max]
  end
  subgraph checkout [Checkout offer]
    CW[One per order by sortOrder]
    STACK[Stacks with catalog deals]
    LOY{allowLoyaltyPoints?}
  end
```

| Type               | Surfaces                    | Evaluation                                            |
| ------------------ | --------------------------- | ----------------------------------------------------- |
| **Catalog deal**   | `/deals`, cards, PDP        | Per line; cart-total/payment rules ignored on display |
| **Checkout offer** | Deals chips, cart, checkout | Cart total / payment method; may block loyalty        |
| **COD surcharge**  | Checkout only               | Admin % — not an offer                                |

**Actions:** percentage discount, fixed Rs off, free shipping.

**Conditions:** product, category, brand, grade, attribute, price range, cart total, min line qty, payment method.

**Schedule:** start/end dates and daily windows evaluate in **Asia/Karachi** (overnight windows such as 22:00–02:00 supported). Usage counts are released idempotently on cancel/refund.

### Loyalty

| Rule                    | Default                                                                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Earn                    | `loyaltyEarnPercent` of **payable order total** (after offers, COD fee, delivery, minus redemption)                                    |
| Credit                  | On status → `delivered`                                                                                                                |
| Reversal (earned)       | On `cancelled` / `refunded` / `returned` once the order was delivered (idempotent flag — never double-reversed)                        |
| Redeem refund           | On `cancelled` / `refunded` / `returned` — points debited at checkout are credited back                                                |
| Redeem                  | Min **100** pts; max **20%** of subtotal **after offers**; 1 pt = Rs 1                                                                 |
| **Balance at checkout** | `POST /api/loyalty-balance` requires a signed-in customer session; returns only the authenticated customer's balance (no phone lookup) |

---

## 9. Order lifecycle

```mermaid
stateDiagram
  [*] --> confirmed: COD placed stock reserved
  [*] --> pending_payment: Bank transfer placed stock reserved
  pending_payment --> confirmed: Admin confirms transfer
  pending_payment --> cancelled: Customer / admin / 48h expiry cron
  confirmed --> packed: Dispatch video
  packed --> dispatched
  dispatched --> delivered: Stock consumed loyalty earned
  confirmed --> cancelled
  packed --> cancelled
  delivered --> returned: Earned points reversed
  delivered --> refunded
  returned --> refunded
```

| Status                                | Admin / system behavior                                                                                                                                                                      |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pending-payment`                     | **Bank transfer** — awaiting WhatsApp screenshot; editable lines, address, payment, delivery                                                                                                 |
| `confirmed`                           | **COD lands here on place**; bank transfer after admin confirms. Locked from line edits; fulfillment moves **one step at a time** (no skip to `delivered`)                                   |
| **Transition matrix**                 | `canTransitionOrderStatus` (`@store/shared`): `cancelled` / `refunded` are final; `delivered` → `returned` / `refunded` only; `returned` → `refunded` only; no backward step once dispatched |
| `packed`                              | Requires `dispatchVideoUrl`                                                                                                                                                                  |
| `dispatched`                          | No backward step on happy path                                                                                                                                                               |
| `returned`                            | Only from `delivered`; no auto-restock                                                                                                                                                       |
| `delivered`                           | Consumes reserved stock; credits loyalty                                                                                                                                                     |
| `cancelled` / `refunded` / `returned` | Stock released only if never delivered; earned loyalty reversed if delivered; redeemed points refunded. Each side effect is guarded by an idempotent order flag                              |
| **Customer cancel**                   | Account order detail → **Cancel order** while `pending-payment` only (releases stock + offer usage, refunds redeemed points)                                                                 |
| **Unpaid expiry**                     | `GET /api/cron/expire-orders` (daily) cancels bank-transfer orders past `reservationExpiresAt` (`ORDER_RESERVATION_HOURS`, default 48)                                                       |
| **Order numbers**                     | Per-year sequence from the `counters` collection; year in Asia/Karachi                                                                                                                       |
| **Admin bank-transfer panel**         | Pending bank-transfer orders show store account details on admin order detail for screenshot matching                                                                                        |

Staff and customer alerts fire **after** successful writes (non-blocking — failure never blocks the order or chat reply).

### Staff recipients

| Channel   | Recipients                                                                                          |
| --------- | --------------------------------------------------------------------------------------------------- |
| **Email** | Every active admin `users` row with email + `staffNotifyEmail` (Integrations) + store support email |

### Customer contact WhatsApp

Store **Contact** WhatsApp number is a customer link (Support tab / closest-match), not Meta Cloud messaging.

### Event matrix

| Event                             | Staff email |
| --------------------------------- | :---------: |
| Order placed                      |     Yes     |
| Order status changed              |     Yes     |
| Payment confirmed (admin)         |     Yes     |
| Order cancelled                   |     Yes     |
| Customer chat message             |     Yes     |
| Inquiry escalated (AI / keywords) |     Yes     |
| Agent reply                       |      —      |

**Limit:** Low-stock variants surface in Admin dashboard + bell only — no email for inventory thresholds today.

**Config:** Admin → Settings → Integrations (SMTP, staff notify email, admin URL, media storage) with `SMTP_*` / `AWS_S3_*` env as fallback. Shop Health warns when SMTP or storage is misconfigured. Meta WhatsApp Cloud utility-template code remains in `@store/shared/server` but no template names are configured, so no WhatsApp alerts are sent.

---

## 9b. Storefront performance & motion

| Layer                | Behavior                                                                                                                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Data cache**       | `unstable_cache` TTL **1h** (offers **5 min**), tags `storefront` / `settings` / `catalog` / `offers`. Admin edits bust tags on the storefront via `POST /api/revalidate` (next request is fresh). An order that sells out a variant expires `catalog`. |
| **Static pages**     | `/`, `/{category}`, `/deals`, `/about` are ISR (1h); PDP 60s. Filtering happens client-side against CDN-cached JSON (`/api/products`, `/api/facets`, `/api/search`, `/api/offers` send `s-maxage`).                                                     |
| **Prefetch**         | Idle prefetch of the catalog home + `/deals` only, on fast connections; hover/intent prefetch on cards.                                                                                                                                                 |
| **Images**           | Pre-sized WebP ladder uploaded to R2 and served directly (`images.unoptimized`) — no runtime image optimizer on any host.                                                                                                                               |
| **Hero video**       | `preload="none"`, attached after load + idle; skipped on Save-Data / 2g / 3g / reduced motion. Default banner shows until the first frame paints.                                                                                                       |
| **Deferred UI**      | Chat widget + search overlay load after ~**1.5s** idle to protect first paint.                                                                                                                                                                          |
| **Polling**          | Offers: no polling (visibility re-check ≤ every 5 min). Chat: see §7.                                                                                                                                                                                   |
| **Telemetry**        | One batched beacon on page hide; web vitals sampled at **10%**; `AnalyticsEvent` rows expire after **90 days**.                                                                                                                                         |
| **Motion**           | Scroll reveals (`.reveal`), navigation progress bar, route cross-fade — **not removed** for performance; `prefers-reduced-motion` shortens/disables animation only.                                                                                     |
| **Build resilience** | Store settings, SEO metadata, chat settings, and layout reference data fall back to defaults when Mongo is unreachable at build — pages still render; ISR refreshes on next request.                                                                    |

---

## 10. Admin console

### Workspace map

```mermaid
flowchart LR
  D[Dashboard]
  O[Orders]
  I[Inquiries]
  CU[Customers]
  P[Products]
  CA[Categories]
  OF[Offers]
  S[Settings]
  T[Team]
  AC[Activity]
```

| Workspace      | Permission (typical)             | Key actions                                           |
| -------------- | -------------------------------- | ----------------------------------------------------- |
| **Orders**     | `order_view` / `order_update`    | Stepper, edits while pending-payment, cancel, invoice |
| **Inquiries**  | `inquiry_view` / `inquiry_reply` | Reply, attach, **pause/resume bot**, assign           |
| **Customers**  | `customer_view`                  | Profile, loyalty, sign-in code                        |
| **Products**   | `product_*`                      | Wizard, variants, SEO                                 |
| **Categories** | `category_manage`                | Categories, brands, grades, attributes                |
| **Offers**     | `offer_manage`                   | Banner, rules, publish                                |
| **Settings**   | `settings_view`                  | See §11                                               |
| **Team**       | `team_view`                      | Roles, invites                                        |
| **Activity**   | `activity_view`                  | Audit log                                             |

### Roles

| Role                  | Access                                     |
| --------------------- | ------------------------------------------ |
| **Owner**             | Full; `order_delete` + `data_cleanup`      |
| **Business manager**  | Catalog, orders, customers, chat, settings |
| **Product manager**   | Catalog CRUD + media                       |
| **Marketing manager** | Offers, categories, brands                 |
| **Support staff**     | Read ops data; inquiry reply               |

Super-admin bypasses all permission checks.

**Sign-in:** Email + password on `/login`. Password fields include show/hide toggle (login, account, team invite/reset, API key fields in chat settings).

---

## 11. Admin settings

| Tab               | Configures                                                                                                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Site URLs**     | `publicSiteUrl`                                                                                                                                                                                   |
| **Store details** | Name, tagline, logos, favicons                                                                                                                                                                    |
| **Contact**       | Phones, email, WhatsApp, address, hours                                                                                                                                                           |
| **Payments**      | Bank transfer / COD toggles, COD %, chip notes, bank account details                                                                                                                              |
| **Delivery**      | Free-delivery threshold + courier flat fee                                                                                                                                                        |
| **Notices**       | Global delivery note, site banner                                                                                                                                                                 |
| **Policies**      | Moneyback days, warranty months, return/privacy HTML → checkout modals                                                                                                                            |
| **Loyalty**       | Earn % on delivered orders                                                                                                                                                                        |
| **Inventory**     | Low-stock threshold → dashboard + bell                                                                                                                                                            |
| **SEO**           | Global meta, OG, Organization JSON-LD; product formula + AI copy; intent filter URLs; merchant feed URL                                                                                           |
| **Chat**          | Widget, guest limit, assistant, **all provider API keys**, real-time transport, nudge                                                                                                             |
| **Integrations**  | Connectivity.pk WhatsApp OTP, SMTP, staff notify email, R2/S3 storage, social links, pixels. Secrets are masked in the UI and AES-256-GCM encrypted at rest when `SETTINGS_ENCRYPTION_KEY` is set |
| **Data cleanup**  | Owner-only bulk delete                                                                                                                                                                            |

**Alerts bell:** unread inquiries + pending payments + low-stock (permission-scoped).

---

## 12. Storefront SEO (shipped)

| Surface                    | URL / behavior                                                                                                                                                                                |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PDP**                    | `/{category}/{slug}` — one **indexable** URL; `ItemPage` + `ProductGroup`/`hasVariant` (Offer with shipping, returns, `priceValidUntil`) + visible FAQ mirrored as `FAQPage`                  |
| **PDP variant links**      | `?grade=&{attr}=` — **noindex**; variant-specific share title; canonical → clean PDP                                                                                                          |
| **Old / wrong PDP URLs**   | Uppercase, renamed slug (`Product.previousSlugs`), wrong or renamed category → **308** to the canonical URL; archived / hidden product → **308** to its category; unknown → real 404          |
| **Category**               | `/{category}` — visible H1 + intro, content bullets, admin FAQ, "shop by brand / condition" links; `CollectionPage` + `BreadcrumbList` + `ItemList`                                           |
| **Brand / grade landings** | `/{category}?brand={slug}`, `/{category}?grade={slug}` — own title/H1/intro; indexable when eligible (≥2 products, ≥3 in-stock variants)                                                      |
| **Intent landing**         | `/{category}?brand={slug}&grade={slug}` — stored `SeoSurface` copy; same eligibility                                                                                                          |
| **Pagination**             | `?page=N` on any of the above — self-canonical (incl. `page`), `index,follow`, "— Page N" title; past the last page → 404                                                                     |
| **Thin filters**           | Any other params (sort, price, stock, `q`, `attr.*`, multi-value) → `noindex,follow`, canonical → category                                                                                    |
| **Internal routes**        | `/_listing/*`, `/_search` — 308 to the public URL on direct hits, robots-disallowed                                                                                                           |
| **Glossary redirects**     | `/grades/...` and `/attributes/...` permanently redirect to the category listing (grade filter when applicable)                                                                               |
| **Sitemap**                | `/sitemap.xml` = index → `/sitemaps/{static,categories,surfaces,products-N}.xml` (products 10k/file with image entries; only canonical indexable URLs; `lastmod` from product `updatedAt`)    |
| **robots.txt**             | Admin disallow list + always `/_listing/`, `/_search`, `/api/`, `/account`, `/cart`, `/checkout`, `?q=`; optional block of AI _training_ crawlers (AI search bots stay allowed)               |
| **AI / GEO**               | `/llms.txt`, `/llms-full.txt` — settings + live catalog only (no hardcoded facts), cached 1h                                                                                                  |
| **Merchant feed**          | `GET /api/feeds/merchant` (XML default; `?format=csv`); optional `Authorization: Bearer {MERCHANT_FEED_TOKEN}`                                                                                |
| **IndexNow**               | `INDEXNOW_KEY` (both apps) → key at `/indexnow-key.txt`; admin product/category saves ping Bing/Yandex/Seznam in `after()`                                                                    |
| **Canonical host**         | `redirects()` 308s the other of `www.`/apex and `http` → the `STOREFRONT_BASE_URL` origin (`CANONICAL_HOST_REDIRECT=off` to disable)                                                          |
| **Nightly reconcile**      | `GET /api/cron/seo-reconcile` (daily 21:00 UTC via GitHub Actions / `scripts/run-cron.mjs` / Vercel Cron) with `Authorization: Bearer {CRON_SECRET}` — refreshes `SeoSurface` stats and cache |

Owner checklist (Search Console, Bing, Merchant Center, Business Profile, content): [docs/seo-automation-plan.md § SEO operations](docs/seo-automation-plan.md#seo-operations-checklist).

**Rule:** Copy is formula-first, AI-polished on save, human override optional. Grade/attribute edits cascade affected product SEO and intent surfaces.

---

## 13. Limits reference

| Area                 | Limit                                                                            |
| -------------------- | -------------------------------------------------------------------------------- |
| Cart lines           | 20                                                                               |
| Cart qty / line      | 10                                                                               |
| Courier delivery     | Rs 1,500; free above threshold                                                   |
| Payment methods      | Bank transfer, COD (admin toggles)                                               |
| OTP                  | 6 digits / 5 min / 5 fails; 5 sends/hour/phone; 5/15 min/IP; 300/hour store-wide |
| Guest chat messages  | 5                                                                                |
| Loyalty redeem       | 100 min; 20% max subtotal                                                        |
| Orders placed        | 5 / 15 min per customer; max 3 open unpaid                                       |
| Search query         | 100 chars                                                                        |
| Products / page      | 24 (max 60)                                                                      |
| Admin login attempts | 8 / 15 min                                                                       |
| AI assistant replies | 500/day global; 60/day/IP; 40/day/customer                                       |
