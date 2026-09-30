# Website audit guide

Checklist for auditing the live storefront and admin console before or after public launch. Each section: **what to verify**, **where it is configured**, **expected behavior**.

| Doc          | Link                               |
| ------------ | ---------------------------------- |
| Domain rules | [README.md](../README.md)          |
| Go-live      | [go-live.md](go-live.md)           |
| Setup        | [setup.md](setup.md)               |
| Architecture | [architecture.md](architecture.md) |
| Catalog      | [catalog.md](catalog.md)           |

---

## Audit flow

```mermaid
flowchart TD
  START[Start] --> ENV[Confirm env + settings]
  ENV --> HEALTH[Shop Health all clear]
  HEALTH --> SF[Storefront pass]
  SF --> CHK[Checkout + auth pass]
  CHK --> PAY[Payments]
  PAY --> NOTIF[Notifications pass]
  NOTIF --> CHAT[Chat pass]
  CHAT --> SEC[Security spot checks]
  SEC --> PERF[Performance + motion]
  PERF --> ADM[Admin pass]
  ADM --> ROLES[Roles pass]
  ROLES --> SIGN[Sign-off table]
```

---

## Before you start

| Step | Action                                                                 |
| ---- | ---------------------------------------------------------------------- |
| 1    | Run on **production URLs** (or staging with production-like data).     |
| 2    | Sign in as **Owner** (admin) and **customer** (OTP on storefront).     |
| 3    | **Settings → Site URLs** matches the URL under test.                   |
| 4    | Note toggles: chat enabled, payment methods, assistant, notice banner. |
| 5    | Open **Dashboard → Shop Health** — resolve `error` items first.        |

---

## Shop Health (admin dashboard)

| Check                    | Expected                                                                    |
| ------------------------ | --------------------------------------------------------------------------- |
| No `error` severity      | Site URL, contact, payments, storage, non-empty catalog                     |
| Payments                 | At least one method on; bank details if bank transfer on                    |
| Notifications            | SMTP host + user + password; admin URL                                      |
| Catalog hygiene          | No active products without images (warn)                                    |
| OTP (not in Shop Health) | Integrations → Connectivity.pk key + instance ID saved; test a real sign-in |

---

## Storefront — global shell

```mermaid
flowchart LR
  subgraph desktop
    H[Header]
    FAB[Chat FAB]
  end
  subgraph mobile
    TB[Tab bar + Support]
  end
```

| Check           | Expected                                                 | Config                   |
| --------------- | -------------------------------------------------------- | ------------------------ |
| Desktop header  | Home, Deals, About, Search, Account, Cart                | Header                   |
| Mobile tabs     | Home, Deals, **Support**, Cart, Account                  | MobileBottomTabBar       |
| Chat everywhere | FAB + Support on **all** routes incl. checkout & sign-in | Chat settings → enabled  |
| Chat off        | Support → WhatsApp                                       | `whatsappNumber`         |
| Notice banner   | When enabled; dismiss per session                        | Settings → Notices       |
| Moneyback badge | Checkout header shows configured days                    | Settings → Policies      |
| Nav progress    | Top bar on internal link clicks                          | Built-in                 |
| Scroll reveals  | Elements fade/slide in on scroll                         | `.reveal` classes        |
| Reduced motion  | OS setting shortens/skips animation                      | `prefers-reduced-motion` |

---

## Storefront — routes

| Route                | Verify                                                                                                            |
| -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `/`                  | Redirect to first category OR `?q=` search grid (`noindex`)                                                       |
| `/{category}`        | URL filters (client-side on navigation; server-rendered on direct load of a filtered URL); inactive → coming soon |
| `/{category}/{slug}` | PDP gallery, configurator, deals, grade showcase, mobile buy bar                                                  |
| `/deals`             | Deal pills + checkout chips + product grid                                                                        |
| `/cart`              | 20 lines / 10 qty limits; offer preview                                                                           |
| `/checkout`          | Guest preview + sign-in gate; signed-in full flow                                                                 |
| `/checkout/success`  | Auth + order param; payment copy when total > 0                                                                   |
| `/about`             | Hero, categories, grades, visit store                                                                             |
| `/account`           | Dashboard, orders, loyalty                                                                                        |
| `/account/sign-in`   | WhatsApp OTP (Connectivity.pk); Pakistani mobiles only; 30s resend cooldown; `?next=` redirect                    |
| `/account/profile`   | Name, city, addresses                                                                                             |

---

## Storefront — checkout

```mermaid
flowchart TD
  G[Guest] --> VIEW[View checkout]
  VIEW --> SIGN[Must sign in to place]
  S[Signed in] --> PAY[Bank transfer / COD]
  PAY --> COD{COD?}
  COD -->|Yes| SUR[Apply surcharge %]
  COD -->|No| SHIP[Shipping]
  SUR --> SHIP
  SHIP --> POL[Policy modals auto-agree]
  POL --> POST[Server validates + places]
```

| Check                | Expected                                                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------------------------- |
| Payment methods      | **Bank transfer** and **COD** only — per admin toggles; no online payment                                      |
| Method toggles       | Disabled methods hidden + rejected server-side                                                                 |
| Bank transfer        | Chip hidden until bank name + account configured                                                               |
| COD surcharge        | % from Settings → Payments on subtotal after offers                                                            |
| Legacy `card` orders | Account shows “Message us to pay”                                                                              |
| Pickup               | Free + store hours                                                                                             |
| Courier              | Street + city required; configured fee unless subtotal ≥ free-delivery threshold or offer grants free shipping |
| Policies             | Modal HTML; no agreement checkbox                                                                              |
| Loyalty              | Min 100 pts; max 20% subtotal; offer may block                                                                 |
| Placement            | Idempotency key required; 5 orders / 15 min; max 3 open unpaid orders; server prices only                      |
| Tamper test          | Change price in DevTools cart → server rejects or recalculates                                                 |

---

## Storefront — notifications (live test)

| Event                   | Staff email |
| ----------------------- | :---------: |
| Place COD order         |      ☐      |
| Status change (admin)   |      ☐      |
| Bank transfer confirmed |      ☐      |
| Customer cancel         |      ☐      |
| Customer chat message   |      ☐      |
| Inquiry escalated       |      ☐      |

WhatsApp alerts are not sent (dormant code, no templates configured).

---

## Storefront — chat

```mermaid
stateDiagram
  [*] --> Active
  Active --> Escalated: Keyword or AI escalation
  Active --> Paused: Admin pause
  Escalated --> Active: Agent reply
  Paused --> Active: Admin resume
```

| Check            | Expected                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------- |
| Entry            | Desktop FAB; mobile Support tab                                                                                     |
| Guest limit      | 5 messages → sign-in gate                                                                                           |
| Assistant        | Auto-reply; typing pace; speak-to-someone hint                                                                      |
| Escalation       | Admin **Escalated** badge + customer banner; staff notified                                                         |
| Manual pause     | **Bot off** badge; bot silent until Resume                                                                          |
| All pages        | Chat on checkout & sign-in when enabled                                                                             |
| Nudge            | After idle minutes; dismissible                                                                                     |
| Polling          | Open chat ≥10s; stops when tab hidden or 15 min idle; unread badge every 5 min only for signed-in / thread visitors |
| Assistant budget | Replies fall back to the deterministic answer after daily caps (500 global / 60 per IP / 40 per customer)           |

---

## Storefront — catalog visibility

```mermaid
flowchart TD
  A[Active] --> B[Not archived]
  B --> C[Has variants]
  C --> D[Category active]
  D --> E[Brand active]
  E --> F[In stock or force sold out]
  F --> V[✓ Auditable product]
```

---

## Security spot checks

| Check                        | How to verify                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------- |
| Offer abuse                  | Submit expired offer ID → 400/rejected                                              |
| Double submit                | Rapid double-click Place order → one order (idempotency)                            |
| Cancel auth                  | Cancel another customer's order ID → 404/403; cancel a `confirmed` order → rejected |
| Admin without permission     | Support staff POST product → 403                                                    |
| Secret endpoints             | `/api/cron/*` and `POST /api/revalidate` without bearer secret → 401                |
| OTP abuse                    | 6th OTP request from one IP in 15 min → 429                                         |
| API caching                  | Account / order / session JSON sends `Cache-Control: no-store`                      |
| Session after password reset | Old admin cookie invalid after reset                                                |

---

## Performance spot checks

| Check                 | Expected                                                                      |
| --------------------- | ----------------------------------------------------------------------------- |
| First navigation      | Progress bar visible; no full white flash                                     |
| Category back         | Fast return (router stale cache)                                              |
| Cache                 | Repeat category/PDP load → `x-vercel-cache: HIT`                              |
| PDP images            | Pre-sized WebP straight from R2 (no `/_next/image`)                           |
| Hero video            | Not fetched until after load; skipped on Save-Data / 2g / 3g / reduced motion |
| Background requests   | No offers polling; hidden tab → no chat / admin polling                       |
| Lighthouse (optional) | LCP reasonable on 4G; no giant client JS from `@store/db`                     |

---

## Admin — workspaces

| Route         | Permission        | Focus                                        |
| ------------- | ----------------- | -------------------------------------------- |
| `/`           | Session           | KPIs, **Shop Health**, alerts                |
| `/orders`     | `order_view`      | Stepper, pending edits, cancel, bank confirm |
| `/inquiries`  | `inquiry_view`    | Pause/resume, reply, alerts                  |
| `/customers`  | `customer_view`   | Loyalty, sign-in code                        |
| `/products`   | `product_view`    | Wizard, variants, SEO                        |
| `/categories` | `category_manage` | Brands, grades, attributes                   |
| `/offers`     | `offer_manage`    | Catalog vs checkout scope                    |
| `/settings`   | `settings_view`   | All tabs + Integrations                      |
| `/team`       | `team_view`       | Roles                                        |
| `/activity`   | `activity_view`   | Audit log                                    |

---

## Admin — inquiries

```mermaid
flowchart TB
  LIST[Sidebar list] --> ALERT[Border + icon + badge]
  PANEL[Conversation] --> HDR[Header badge + Pause/Resume]
  HDR --> BAN[Pause banner]
  BAN --> COMP[Composer Bot status bar]
  COMP --> REPLY[Reply box]
```

| Check        | Expected                                       |
| ------------ | ---------------------------------------------- |
| List         | Signed-in customers only                       |
| Sidebar      | **Bot off** or **Escalated** on paused threads |
| Composer bar | **Bot status: Paused** above reply field       |
| Manual pause | Survives agent reply                           |
| Escalation   | Clears on agent reply unless manual pause      |
| Attachments  | JPEG, PNG, WebP, PDF, plain text               |
| Load failure | Error state with retry (no endless skeleton)   |

---

## Admin — settings tabs

| Tab             | Verify                                                                                                |
| --------------- | ----------------------------------------------------------------------------------------------------- |
| Site URLs       | Public storefront URL                                                                                 |
| Store / Contact | Branding, phones, WhatsApp, hours                                                                     |
| Payments        | Bank transfer / COD toggles, bank details, COD %, notes                                               |
| Delivery        | Free-shipping threshold + courier fee                                                                 |
| Notices         | Delivery note, banner                                                                                 |
| Policies        | Moneyback, warranty, return/privacy HTML                                                              |
| Loyalty         | Earn %, bonuses                                                                                       |
| Inventory       | Low-stock threshold                                                                                   |
| Chat            | Widget, assistant, guest limit, nudge                                                                 |
| Integrations    | Connectivity.pk OTP, SMTP, staff notify email, admin URL, R2 storage, social, pixels (secrets masked) |
| Cleanup         | Owner-only + confirmation phrase                                                                      |

---

## Admin — roles

| Role              | Should access          | Blocked                     |
| ----------------- | ---------------------- | --------------------------- |
| Owner             | All + delete + cleanup | —                           |
| Business manager  | Ops + settings         | Team, cleanup, order delete |
| Support staff     | Read + inquiry reply   | Writes on catalog/orders    |
| Product manager   | Catalog + media        | Orders, settings            |
| Marketing manager | Offers, categories     | Product edit                |

---

## Orders lifecycle

```mermaid
stateDiagram
  pending_payment --> confirmed
  confirmed --> packed
  packed --> dispatched
  dispatched --> delivered
  pending_payment --> cancelled
  confirmed --> cancelled
  packed --> cancelled
  delivered --> returned
  delivered --> refunded
  returned --> refunded
```

| Status                                | Verify                                                                                  |
| ------------------------------------- | --------------------------------------------------------------------------------------- |
| `pending-payment`                     | Bank transfer before confirm; editable; stock reserved; auto-cancelled after 48h (cron) |
| `confirmed`                           | COD on place; bank transfer after admin confirm                                         |
| `packed`                              | Dispatch video required                                                                 |
| `delivered`                           | Stock consumed; loyalty credited                                                        |
| `cancelled` / `refunded` / `returned` | Stock released only if never delivered; loyalty rules apply; final states can't reopen  |
| Customer cancel                       | From account while `pending-payment` only                                               |

---

## Offers

| Type           | Where                 | Rule                                                 |
| -------------- | --------------------- | ---------------------------------------------------- |
| Catalog deal   | Deals, cards, PDP     | One per product max; locked at add-to-cart           |
| Checkout offer | Chips, cart, checkout | One per order; may block loyalty; server eligibility |
| COD surcharge  | Checkout              | Separate admin % on COD — not an offer               |

---

## Sign-off

| Area                               | Pass | Notes |
| ---------------------------------- | ---- | ----- |
| Shop Health                        | ☐    |       |
| Global shell + navigation + motion | ☐    |       |
| Catalog + PDP                      | ☐    |       |
| Cart + checkout + success          | ☐    |       |
| Payments                           | ☐    |       |
| Notifications                      | ☐    |       |
| Auth + account                     | ☐    |       |
| Chat + pause + escalation          | ☐    |       |
| Security spot checks               | ☐    |       |
| Performance                        | ☐    |       |
| Deals + loyalty                    | ☐    |       |
| Admin orders + customers           | ☐    |       |
| Admin inquiries                    | ☐    |       |
| Admin settings + integrations      | ☐    |       |
| Roles + permissions                | ☐    |       |

**Launch approved when:** all `error` Shop Health items resolved, sign-off rows checked, one real order completed on production.
