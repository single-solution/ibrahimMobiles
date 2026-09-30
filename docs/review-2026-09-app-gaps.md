# Whole-app review — gaps & features (2026-09-30)

Follow-up to [audit-2026-09.md](audit-2026-09.md). Line numbers approximate.

## A. Quality / bug / professionalism gaps

### High

- **A1** No customer order notifications at all, but UI promises them (`CheckoutSuccess.tsx` "We'll send WhatsApp updates at every step"). `fireOrderEventNotifications` (packages/db/src/orderEventNotifications.ts) only emails staff. Add customer WhatsApp via Connectivity.pk transport on placed, confirmed, dispatched (with tracking), delivered, cancelled, auto-expired.
- **A2** Tracking note + dispatch video are serialized (apps/web/src/lib/core/orderSerializer.ts) but never rendered in apps/web account `OrderDetail.tsx`; assistant tells customers to look there (lib/chat/assistant/storeContext.ts). Admin has no trackingNote input (only API).
- **A3** Low-stock alerts + "units in stock" always 0: apps/admin/src/lib/server/alertSummary.ts and dashboardKpis.ts use `$$variant.isInStock`/`stockCount`/`isArchived`; real fields are `quantity`, `forceOutOfStock`.
- **A4** No standalone Privacy/Terms/Returns/Warranty/Shipping pages; footer links none; no business address/phone/email/legal name in footer. No Terms setting.
- **A5** Default privacy text inaccurate ("We do not sell your data") while Meta/TikTok pixels load without consent, telemetry stores city/session, chat goes to AI providers. Rewrite default; consent banner holding Meta/TikTok until accepted; Google Consent Mode v2.
- **A6** `Customer.phoneNumber` not unique → OTP upsert (apps/web/src/lib/auth.ts) and admin create (admin api/customers/route.ts) can duplicate. Unique index via migration that merges duplicates.
- **A7** Production `autoIndex: false`; only migrate-order-indexes creates indexes → TTLs and unique indexes may not exist. Add `scripts/sync-indexes.mjs` (syncIndexes per model, `--dry-run` via diffIndexes); document.
- **A8** Admin invoice: "Official Warranty" printed for every line (wrong for used), raw "bank-transfer" label, pickup shows "Customer" without phone (use customerSnapshot), uses createdAt not placedAt, redeemed points not itemised. Snapshot `warrantyDays` + grade on order items at placement.

### Medium

- **A9** Literal `You&rsquo;ll earn` in a JS string (CheckoutSuccess.tsx).
- **A10** Success page always says courier door-to-door + "Within 2 hours" even for pickup; SLA text should be a setting.
- **A11** Revenue KPIs include cancelled/refunded/unpaid (dashboardAggregations.ts, dashboardPerformance.ts, dashboardKpis.ts, customerOrderStats.ts); `loadAdminOrdersCounts` inconsistent. One shared `REVENUE_STATUSES`.
- **A12** COD orders auto-confirm, hold stock, no cap, customer can't cancel. Add COD awaiting-confirmation step, count COD in open-order cap, max COD value / advance setting, customer `isBlocked`.
- **A13** WhatsApp-only sign-in; Connectivity.pk provider treats any HTTP 200 as delivered (doesn't parse response status). Parse status; "Order via WhatsApp" fallback CTA when sending fails.
- **A14** SMTP: no timeouts, no retries/outbox, no Reply-To, no HTML part, From defaults to user. Timeouts ≤10s, `NotificationOutbox` retried by cron, replyTo support email, SPF/DKIM/DMARC doc.
- **A15** Admin forgot-password timing leak (inline SMTP only for existing users); relative reset link if no base URL. Send in `after()`, constant response time, validate base URL.
- **A16** Admin phone search doesn't normalize (orders + customers). Normalize via phoneFingerprint, match last 10 digits.
- **A17** One chat thread per customer for life with embedded messages (Inquiry.ts) → 16MB risk, full-doc load per poll. Move messages to own collection (indexed inquiryId+createdAt) with migration, or rotate.
- **A18** Sidebar unseen counts use `$ne` scans on growing `seenByAdminIds` (admin lib/cached.ts). Per-admin watermark.
- **A19** Admin Modal/Drawer/ConfirmDialog/Flyout lack focus trap/initial focus/restore. Port useFocusTrap to packages/ui.
- **A20** Form errors not tied to inputs (no aria-invalid/aria-describedby); checkout doesn't focus first invalid field.
- **A21** dispatched → cancelled restocks immediately; from dispatched allow only returned (return-to-origin).
- **A22** Refunds/payments leave no financial record. Add `payments[]` and `refunds[]` (amount, method, reference, actor, date); bank-transfer reference/proof.
- **A23** Admin audit log misses login success/failure, own email/password change, password reset, uploads/deletes.
- **A24** No customer data export/erase; customer delete orphans LoyaltyAccount/Inquiry. Admin "Anonymize customer"; customer "Download my data".

### Low

- **A25** Customer order page: cancelled/refunded hide timeline; no item image snapshot/link; hardcoded hours text; "Paid by bank transfer" on refunded; list capped at 50 with no pagination.
- **A26** Checkout never sends `area` or recipient phone; no saved-address picker.
- **A27** Sign-out is GET (CSRF logout via `<img>`); make POST.
- **A28** Admin CSS has no prefers-reduced-motion.
- **A29** Admin bare `toLocaleString()` in client components → use `formatStoreNumber`.
- **A30** (done by SEO) llms-full currency.
- **A31** Duplicate index declarations (`unique` + `index`) on several models; Inquiry redundant indexes.
- **A32** AnalyticsEvent has 13 indexes on a write-heavy collection → 3–4 compound.
- **A33** Price sort computed in memory (`$addFields _minPrice`); store `minPriceRupees` maintained on variant writes.
- **A34** Settings encryption key can't rotate — support `SETTINGS_ENCRYPTION_KEY_PREVIOUS` (+ key id).
- **A35** Admin login lockout only per IP+email; add per-email counter; TOTP 2FA for owner/super admin.
- **A36** Backups unencrypted, no retention — encrypt (age/gpg), R2 lifecycle, restore drill doc.
- **A37** Client-side production errors dropped (no window.onerror/unhandledrejection reporting); admin onRequestError check.
- **A38** Dead files (apps/web/src/lib/catalog/glossaryPaths.ts, apps/admin/src/lib/products/productVariantStock.ts) and leftover card paths in OrderDetail.tsx / CheckoutSuccess.tsx.
- **A39** Admin order list filters thin (only status/customer): add date range, payment, delivery, city.

Observability: alert on OTP send failure rate, SMTP failures, cron failures, orders stuck in confirmed >24h; cron heartbeat; daily staff digest.

E2E priorities: OTP sign-in (mocked gateway) → cart → COD checkout → success → order page; bank transfer pending → admin confirm; customer cancel restores stock/points; admin status to delivered credits loyalty; offer total parity; admin login + permissions.

## B. Features (approved by owner: all four groups)

- **Orders & delivery:** WhatsApp order-status messages (A1); courier + tracking number with tracking link (courier list with URL templates); customer printable invoice with IMEI/serial per line; IMEI capture at packing; bank-transfer proof upload on the order page.
- **Returns & COD safety:** return/warranty claim request (reason, photos, within window) + admin queue; COD confirmation step, max COD value / advance deposit, customer blocklist, repeat RTO flag; refund/payment records (A22).
- **Growth & marketing:** conversion events (ViewContent, AddToCart, InitiateCheckout, Purchase) for Meta/TikTok/GA4 respecting consent; consent banner (A5); back-in-stock / price-drop WhatsApp alerts; reviews & ratings after delivery (real → AggregateRating); wishlist; checkout fallback when OTP fails.
- **Admin operations:** CSV export (orders/customers/products) + CSV import / bulk price & stock; packing slips / pick list + bulk status change; reports (sales by brand/grade/city, sell-through, stock age, return rate, margin — needs cost price); admin 2FA (A35); loyalty points expiry job + customer points history.
- **Admin SEO alerts (owner request):** an admin checklist that detects SEO that isn't configured or isn't working and shows step-by-step fixes.
