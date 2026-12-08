# Storefront → Bizora Direct Connection Plan

Status: **Phases 1–8 implemented** on branch `feat/storefront-direct` (not merged) · Phase 9 not started (optional) ·
Phase 10 is an operational runbook: [storefront-cutover-runbook.md](storefront-cutover-runbook.md) · Date: 2026-12-08 ·
Scope: `ecommerce/frontend` (Karughor storefront + `/admin` panel) and the Bizora Django backend.

Test evidence: [test-reports/storefront-direct-test-report.md](test-reports/storefront-direct-test-report.md).
Where the build differs from the plan below, **section 0 is authoritative**.

## 0. As built: differences from this plan

| Area | Plan | As built |
|---|---|---|
| Branching | One branch/PR per phase | One branch, one commit per phase (plus a refactor and a fix commit) |
| Phase 0 | Contract pointer doc + saved baseline report | Not committed. The frontend schemas (`src/lib/api/schemas.ts`, `src/lib/admin/schemas.ts`) and the live contract suites are the reference |
| Phase order | Importer as phase 3 | Importer built after checkout (it needs orders and accounts) |
| Shared order service | `create_channel_order` in `app/domains/` | `create_canonical_order` in `app/integrations/storefront/sync.py`, used by the webhook, checkout and the importer |
| Customer sessions | JWT, `STOREFRONT_JWT_SECRET` | Django `signing` tokens bound to revocable `CustomerSession` rows, secret `STOREFRONT_SESSION_SECRET` (falls back to `SECRET_KEY`); no PyJWT dependency |
| Admin sessions | Signed token | Random opaque token, stored only as a SHA-256 hash in `AdminSession`, 12 h (`STOREFRONT_ADMIN_SESSION_HOURS`) |
| Identity on register/checkout | Identity domain; `IdentityConflict` on conflict | `upsert_customer`: storefront external reference first, then exact email contact; links to that customer, creates one otherwise; **never merges** two customers. No `IdentityConflict` is raised |
| Admin roles | OWNER/ADMIN → admin, others viewer; strict membership | Same, plus MANAGER → admin (Bizora's manager level). Superusers need a membership (SEC-001) |
| Archive product | `Product.status` follows `is_published` | Archive only unpublishes the listing; canonical `Product.status` is left alone. Variants removed in the editor become `ARCHIVED` canonical variants |
| Media | `Media`/`ProductMedia`, `MEDIA_URL` + nginx | `StorefrontMedia` + `StorefrontProductImage`; bytes served by the API at `/storefront/<slug>/v1/media/<id>` (reached as `/api/store/media/<id>` through the Next rewrite), files under `MEDIA_ROOT/storefront/<business_id>/`. Image sizes come from file headers (no Pillow) |
| Tracking identity | Corroborated identifier via identity domain; optional CAPI/GA4 fan-out | Visitor linked to a customer only from server evidence (signed-in session or that browser's order), never re-linked to another customer. No ad-platform fan-out |
| Ops UI | Rename "Storefront Sync" tab | Not done |
| Rollback export | `export_storefront_orders` (phase 6) | Not built; see the runbook for the manual rollback path |
| Legacy staff | Not specified | Not imported as Bizora logins (would grant business-wide access); the importer reports them |
| Legacy media and order history | — | Importer copies `backoffice_media` (`--media-root`, ids kept so old image URLs resolve) and `backoffice_order_event` |

## 1. Goal

Run the Karughor storefront directly on Bizora. Bizora becomes the **only system of record** for catalog, stock,
customers, carts and orders. `ecommerce/backend` (separate Django + own DB + webhook outbox) is retired after cutover.

```
BEFORE
  ecommerce/frontend ──► ecommerce/backend (own DB) ──outbox webhook──► Bizora (copy of data)

AFTER
  ecommerce/frontend ──/api/store/* (Next rewrite, same origin)──► Bizora /storefront/<business-slug>/v1/*
                                                                     │
                                                                     ├─ canonical Product / Variant / Customer / Order / Payment
                                                                     ├─ WebsiteVisitor / Session / Event (behaviour)
                                                                     └─ intelligence · graph · AI studio (read / advise only)
```

### Non-goals

- No visual redesign of the storefront or admin panel.
- No new payment gateway. COD and the existing enabled methods stay as they are.
- AI never writes prices, stock or orders on its own (Business Brain boundary, see `AGENTS.md`).

## 2. Guiding decisions

| # | Decision | Why |
|---|---|---|
| D1 | **Keep the `/v1` HTTP contract unchanged.** The frontend only changes `API_BASE_URL`. | `src/lib/api/*` is transport-agnostic and zod-validated; `npm run contract:check` already verifies any backend. |
| D2 | **New Django app `storefront/`** at repo root (own `INSTALLED_APPS` entry and migrations), not more code in `app/`. | Keeps the channel replaceable and the core `app` migrations untouched. |
| D3 | **Canonical facts stay in core models; presentation goes in 1:1 extension tables.** | BI, graph and identity already read `Product`, `ProductVariant`, `Customer`, `Order`. Storefront-only fields (slug, badges, swatches…) must not pollute them. |
| D4 | **One order-creation service** shared by native checkout and the legacy webhook ingest. | Avoids two diverging code paths; both emit the same timeline, history, payment and intelligence refresh. |
| D5 | **Tenant resolved from URL slug:** `/storefront/<business_slug>/v1/…`. | Explicit, testable and works behind the Next rewrite. A host-based resolver can be added later. |
| D6 | **Money:** the contract uses integer minor units; Bizora stores `Decimal` major units. Convert only in presenters and parsers. | Reuse `minor_to_major` from `app/integrations/storefront/sync.py`, plus a `major_to_minor` twin. |
| D7 | **Port, don't rewrite.** Move `ecommerce/backend/storefront` and `backoffice` views, services, presenters and tests into `storefront/`, re-pointing the models. | Same Django 4.2 / DRF 3.15 stack; the tests already encode the contract. |
| D8 | **Variant stock is authoritative** (`ProductVariant.inventory_quantity`). `Product.inventory_quantity` = sum of active variants, recalculated in the same transaction. | Checkout locks variant rows; BI keeps reading product totals. |

## 3. Target data model (new `storefront` app)

| Model | Links to | Holds |
|---|---|---|
| `StorefrontSettings` | 1:1 `Business` | name, tagline, locale, support email, tax bps/label, max qty per line, free-shipping threshold, `enabled`, `connection` (FK `IntegrationConnection`, type storefront) |
| `ShippingMethod`, `PaymentMethod`, `Country` | `StorefrontSettings` | same fields as `ecommerce/backend/storefront/models.py` |
| `HomeContent` | 1:1 `Business` | JSON validated against `HomeContentSchema` |
| `Category` | `Business` | `public_id`, slug (unique per business), name, description, image, position |
| `StorefrontProduct` | 1:1 `app.Product` | slug (unique per business), subtitle, category FK, compare-at, badges, swatches, description[], details[], options[], default variant, position, `is_published` |
| `StorefrontVariant` | 1:1 `app.ProductVariant` | `public_id`, title, options{}, compare-at, position (price and stock stay on the core variant) |
| `Media`, `ProductMedia` | `Business` / `StorefrontProduct` | url, alt, width, height, position (contract needs width/height; core `ProductImage` lacks them) |
| `CustomerAccount` | `Business`, FK `app.Customer` | `public_id`, email (unique per business), password hash, active, created |
| `CustomerSession` | `CustomerAccount` | jti, expires, revoked (cookie `aur_session`) |
| `Cart`, `CartLine` | `Business`, optional `CustomerAccount`; line → `app.ProductVariant` | `public_id`s, quantity |
| `StorefrontOrder` | 1:1 `app.Order` | `public_id`, number (unique per business), confirmation-token hash, email, phone, address JSON, shipping and payment snapshot, note |
| `CheckoutIdempotency` | `Business` | key, request hash, `StorefrontOrder` FK, created (or reuse `ProcessingReceipt` with resource `storefront.checkout`) |
| `NewsletterSubscriber` | `Business` | email, status, created |
| `AdminSession` | Django `User` + `Business` | token jti, role snapshot, expires, revoked (cookie `aur_admin_session`) |

On every write, core fields are kept in sync: `Product.category` text = category name, `Product.price` = default
variant price, `Product.image_url` = first image, `Product.status` follows `is_published`.

**Status mapping** (reuse `ORDER_STATUS_MAP` / `PAYMENT_STATUS_MAP` and the state machine in `app/domains/states.py`):

| Contract | Bizora `Order.status` |
|---|---|
| placed | CONFIRMED (COD) / PENDING (prepaid awaiting payment) |
| processing | PROCESSING |
| shipped | SHIPPED |
| delivered | DELIVERED |
| cancelled | CANCELLED |

The reverse mapping folds RETURNED/REFUNDED into `delivered` plus `paymentStatus=refunded`.

## 4. Phases

Each phase is one branch and PR with atomic conventional commits. Every phase must leave `python manage.py test` green.
Do not start a phase before the previous one is merged.

### Phase 0: Preparation and safety net (½ day)

- Branch `feat/storefront-direct`.
- Add `docs/implementations/contracts/storefront-v1.md`, a pointer to `ecommerce/frontend/src/lib/api/schemas.ts` and `src/lib/admin/schemas.ts` as the source of truth.
- Record a baseline: run `npm run contract:check` against `ecommerce/backend` and save the output to `docs/implementations/test-reports/`.
- Create a demo business `karughor` via a management command (no fixtures in the tracked `db.sqlite3`).

**Done when:** the baseline report is committed and the plan is reviewed.

### Phase 1: Channel foundation (1–2 days)

- `storefront/` app skeleton: `apps.py`, `urls.py`, mounted in `bizora/urls.py` as `path('storefront/<slug:business_slug>/v1/', include('storefront.urls'))`.
- `StorefrontTenantMixin`: resolves an `ACTIVE` business and `StorefrontSettings.enabled`, otherwise 404 `NOT_FOUND`.
- Port the request-id middleware, scoped to `/storefront/` paths only.
- Error envelope: a DRF exception handler for storefront views producing `{error:{code,message,fields,details,requestId}}`, plus a `StorefrontError` class. Port `ecommerce/backend/storefront/errors.py`.
- Public views: `authentication_classes=[]` (customer auth is added in phase 4), `permission_classes=[AllowAny]`, scoped throttles (`storefront_read`, `storefront_write`, `storefront_auth`) → `RATE_LIMITED`.
- CSRF: storefront views are `csrf_exempt` but enforce an **Origin/Referer allow-list** (`STOREFRONT_ALLOWED_ORIGINS`) on unsafe methods. Cookies are SameSite=Lax.
- Models: `StorefrontSettings`, `ShippingMethod`, `PaymentMethod`, `Country`, `HomeContent`, `NewsletterSubscriber`.
- Endpoints: `GET /store`, `GET /content/home`, `POST /newsletter`.
- Management command `storefront_enable --business <slug>`: creates the settings and the storefront `IntegrationConnection`.

**Done when:** contract checks for store, home and newsletter pass against Bizora, and there are tests for tenant isolation (business A slug can never read business B), the envelope and the throttle.

### Phase 2: Catalog (2–3 days)

- Models: `Category`, `StorefrontProduct`, `StorefrontVariant`, `Media`, `ProductMedia`.
- Domain service `storefront/services/catalog.py`, ported from ecommerce `services/catalog.py`: filters (q, category, collection, color, size, price, inStock), sort, pagination, facets, related, suggest.
- Presenters: core + extension → `ProductSummary`, `Product`, `Variant` (stockStatus from core qty; low-stock threshold in settings).
- Only `is_published` products whose core `Product.status == 'ACTIVE'` are visible.
- Endpoints: `GET /categories`, `/products`, `/products/<slug>`, `/products/<slug>/related`, `/search/suggest`.
- Query budget: list endpoints use `select_related`/`prefetch_related`; a test asserts a bounded number of queries.

**Done when:** catalog contract checks pass, the facet counts match the ecommerce backend on the same seed, and a new product created in core-only form (no extension row) is hidden.

### Phase 3: Importer and seed (1–2 days)

- `python manage.py import_storefront --business <slug> --source <path-or-DATABASE_URL> [--dry-run]`
  - Reads `ecommerce/backend` tables (categories, products, variants, images, media, settings, home, customers, orders, newsletter).
  - **Reuses rows that the webhook already created:** matches through `ProductExternalReference` / `CustomerExternalReference` / `Order.external_order_id` on the storefront `IntegrationConnection` (external ids = ecommerce `public_id`), and only adds extension rows. Nothing is duplicated.
  - Customer passwords: the Django password hashes are copied verbatim (same hasher format), so customers keep their logins.
  - Idempotent; `--dry-run` prints a diff summary.
- `seed_storefront_demo --business <slug>`: the ecommerce fixtures loaded into Bizora (refuses the tracked `db.sqlite3`, like `create_demo_user`).

**Done when:** running the importer twice changes nothing the second time, the counts match the source, and BI overview numbers are unchanged before and after the import for webhook-synced data.

### Phase 4: Customer accounts (1–2 days)

- Models: `CustomerAccount`, `CustomerSession`.
- Port `auth.py` / `services/accounts.py`: JWT `aur_session` (secret `STOREFRONT_JWT_SECRET`), HttpOnly, SameSite=Lax, Secure in production, revocation via jti.
- Register: creates the `CustomerAccount` and **resolves or creates the canonical `Customer` through the identity domain** (`app/domains/identity.py`, email contact). This must never silently merge two existing customers; on conflict, link to a new customer and raise an `IdentityConflict` for staff review.
- Endpoints: `POST /auth/register`, `/auth/sign-in`, `/auth/sign-out`, `GET /auth/me`.
- Brute-force protection: throttle plus a login-attempt counter.

**Done when:** auth contract checks pass, `EMAIL_TAKEN` and `INVALID_CREDENTIALS` behave as specified, and there are tests for session revocation and cross-business email reuse (the same email may exist in two businesses).

### Phase 5: Cart (1 day)

- Models: `Cart`, `CartLine` (anonymous cart cookie `aur_cart`, merged into the account cart on sign-in).
- Port `services/cart.py`: max quantity per line, stock clamp, `VARIANT_NOT_FOUND`, `LINE_NOT_FOUND`, `OUT_OF_STOCK`.
- Endpoints: `GET /cart`, `POST /cart/items`, `PATCH|DELETE /cart/items/<id>`.

**Done when:** cart contract checks pass and the anonymous→account merge is tested.

### Phase 6: Checkout and orders (2–3 days)

- **Refactor first (separate commit):** extract `create_channel_order(business, connection, *, customer, lines, totals, payment, metadata, source)` from `_handle_order_placed` in `app/integrations/storefront/sync.py` into `app/domains/` (or `app/business_data/orders.py`). The webhook ingest calls it, and its existing tests must stay green.
- `storefront/services/checkout.py` (ported):
  1. Require `Idempotency-Key` → `IDEMPOTENCY_KEY_REQUIRED`. Same key + same body hash → replay the stored result; different body → `IDEMPOTENCY_CONFLICT`.
  2. In `transaction.atomic()`: `select_for_update()` the core `ProductVariant` rows in id order → `INSUFFICIENT_STOCK`.
  3. Recompute the quote server-side; mismatch with `expectedTotal` → `PRICE_CHANGED`.
  4. Validate shipping and payment methods → `SHIPPING_METHOD_UNAVAILABLE` / `PAYMENT_METHOD_UNAVAILABLE`.
  5. Decrement variant stock and recalculate product totals.
  6. `create_channel_order(...)` → core `Order`, `OrderItem`, `OrderStatusHistory`, `Payment`, `CustomerTimelineEvent`.
  7. Create the `StorefrontOrder` with number and confirmation-token hash; empty the cart.
  8. `transaction.on_commit` → intelligence refresh (`_refresh_intelligence`) and domain events.
- Guest checkout resolves the canonical `Customer` by email and phone through the identity domain (same rules as phase 4).
- Endpoints: `GET /checkout/quote`, `POST /checkout`, `GET /orders` (account), `GET /orders/<number>` (account, or `?token=`).
- Order cancellation from staff (phase 8) restores stock through the same service.

**Done when:** the full `npm run contract:check` (read/write mode) passes against Bizora; a concurrency test (two parallel checkouts for the last unit on PostgreSQL) yields exactly one order; the order appears in the Bizora ops UI Commerce workspace, Customer 360 and the overview KPIs without any webhook.

### Phase 7: Behaviour tracking, the input that feeds the brain (2 days)

- Backend: `POST /storefront/<slug>/v1/events` (batch ≤ 50, public, throttled, Origin-checked, body size cap).
  - Event types: `page_view`, `product_view`, `category_view`, `search`, `add_to_cart`, `remove_from_cart`, `begin_checkout`, `purchase` (server-side only, emitted by checkout, never trusted from the client).
  - Writes `WebsiteVisitor` (cookie `aur_vid`), `WebsiteSession` (30-minute inactivity window, UTM and referrer parsed from the landing URL), `WebsiteEvent`.
  - On sign-in, register or checkout: attach the visitor and session to the canonical customer as a **corroborated anonymous identifier** through the identity domain; mark the session `is_converted`.
  - Optional fan-out of `purchase` to the existing `app/integrations/tracking` senders (Meta CAPI / GA4 / TikTok) when configured.
- Frontend (`ecommerce/frontend`): `src/lib/analytics/tracker.ts` (queue, `navigator.sendBeacon` flush, respects Do-Not-Track and a consent flag), hooked into the route-change template, `ProductView`, `AddToCart`, `SearchDialog` and checkout start. Calls go through `/api/store/events`.
- No PII in client events (no email or phone); identity linking happens only server-side.

**Done when:** a scripted browse → add to cart → checkout journey shows up in the Bizora visitor journey view (`/visitors/<id>/journey/`), attribution and graph; there are unit tests for the tracker queue and backend tests for session windowing and identity linking.

### Phase 8: Admin panel on Bizora (3–4 days)

- Mount `path('storefront/<slug:business_slug>/v1/admin/', include('storefront.admin_urls'))`.
- Auth: `POST /admin/auth/sign-in` authenticates a **Django `User`** and requires a `BusinessMembership` for that business (strict, even for superusers, per SEC-001). Role map: OWNER/ADMIN → `admin`; OPERATOR/AGENT/VIEWER → `viewer`. Session in `AdminSession` (cookie `aur_admin_session`, 12 h), not the Django session cookie.
- Port read and write views from `ecommerce/backend/backoffice`: dashboard, products, categories, inventory adjust, media upload, orders (status changes go through `app/domains/states.py` transitions plus `OrderStatusHistory`), customers (read from canonical `Customer` + `CustomerAccount`), home content, settings, newsletter. Keep `expectedUpdatedAt` / `STALE_WRITE` concurrency.
- Every admin mutation writes a `DomainAudit` row with the acting user.
- Media: store under `MEDIA_ROOT/storefront/<business_id>/`; add `MEDIA_URL` serving (dev) and an nginx location in `deploy/` (prod); set `IMAGE_REMOTE_HOST` in the frontend if served from another host.
- The Bizora ops frontend: rename the "Storefront Sync" tab (`frontend/src/components/StorefrontSync.js`) to "Storefront channel", showing enabled state, last order, event intake rate and the importer status.

**Done when:** `npm run contract:check:admin` passes against Bizora and a viewer role cannot mutate (403 tested per endpoint).

### Phase 9: Brain features on the storefront (optional, 2–3 days)

These are read-only or advisory, so they fit the Business Brain boundary:

- `GET /products/<slug>/related` ranks with graph co-purchase edges (`app/business_graph`), falling back to category.
- "Recommended for you" rail from deterministic BI facts (top products for the visitor's viewed categories).
- Storefront contact and chat form → `Conversation` + `Message` (channel `WEBSITE`), so support and AI-suggested replies happen in Bizora's inbox with human approval.
- Stock and price suggestions appear only as `AiRecommendation` / `AiAction` (SUGGESTED) in AI Studio; applying them requires staff approval.

### Phase 10: Cutover and retirement (1 day + observation)

1. Freeze ecommerce admin writes and run `flush_bizora_outbox` until it is empty.
2. `import_storefront --dry-run`, then a real run; compare counts and revenue totals.
3. Switch the frontend: `API_BASE_URL=https://api.bizora.ink/storefront/karughor/v1` and redeploy.
4. Smoke test: run `CONTRACT_READONLY=1 npm run contract:check`, then place one real order.
5. Unset `BIZORA_WEBHOOK_URL` in `ecommerce/backend`; stop its process.
6. Keep the webhook receiver (`app/integrations/storefront/`) for one release for other external stores, then decide whether to keep it as a generic "external storefront" adapter.
7. After 2 weeks of stability, archive `ecommerce/backend` (move to `archive/` or delete in a `chore:` commit).

**Rollback:** point `API_BASE_URL` back to `ecommerce/backend` and re-enable the outbox. Orders placed on Bizora in between
already exist as canonical orders in Bizora. An `export_storefront_orders` command was planned but **not built**: those orders
would have to be re-entered in the old backend by hand (see the runbook).

## 5. Configuration

**Bizora (`.env`)**

| Variable | Purpose |
|---|---|
| `STOREFRONT_SESSION_SECRET` | Signs customer `aur_session` tokens (≥ 48 random chars; falls back to `SECRET_KEY`) |
| `STOREFRONT_ALLOWED_ORIGINS` | Comma list for the Origin check, e.g. `http://localhost:3000,https://karughor.com` (empty disables it) |
| `STOREFRONT_SESSION_DAYS` | Customer session lifetime (default 30) |
| `STOREFRONT_ADMIN_SESSION_HOURS` | Back office session lifetime (default 12) |
| `STOREFRONT_THROTTLE_READ/WRITE/AUTH/EVENTS` | DRF throttle rates (defaults 600/120/30/240 per minute, per business + IP) |
| `MEDIA_ROOT` | Uploaded media files (default `<repo>/media`, git-ignored); must be persistent storage in production |
| `DATABASE_URL` → PostgreSQL 16 | Required for checkout row locks (SQLite only for local dev) |
| `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS` | Include the API host |
| `STOREFRONT_WEBHOOK_SECRET` | Only until phase 10 |

**Storefront (`ecommerce/frontend/.env.local`)**

| Variable | Value |
|---|---|
| `API_BASE_URL` | `http://127.0.0.1:8000/storefront/karughor/v1` |
| `NEXT_PUBLIC_SITE_URL` | public storefront URL |
| `IMAGE_REMOTE_HOST` | API/media host if images are not same-origin |
| `NEXT_PUBLIC_TRACKING_ENABLED` | `true` to turn on the phase 7 tracker |

**Data:** `python manage.py storefront_enable --business karughor` creates the settings and the storefront `IntegrationConnection`.

## 6. Testing strategy

| Layer | Tool | Gate |
|---|---|---|
| Unit and API (Bizora) | `python manage.py test storefront app.integrations.storefront` | every phase |
| Ported contract tests | `ecommerce/backend/storefront/tests/*` adapted to Bizora | phases 1–6 |
| Contract (storefront) | `CONTRACT_BASE_URL=… npm run contract:check` | phases 1, 2, 4, 5, 6 |
| Contract (admin) | `CONTRACT_BASE_URL=… npm run contract:check:admin` | phase 8 |
| Concurrency | PostgreSQL test DB, threads hitting `/checkout` | phase 6 |
| Tenant isolation | two businesses, cross-slug requests | every endpoint |
| E2E | Playwright (`ecommerce/frontend/tests`) against Bizora | phases 6, 7, 10 |
| Regression | existing Bizora suite, especially `test_integration_e2e.py`, `test_p*_regressions.py` | every phase |

## 7. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Duplicate products, customers or orders from webhook data + import | Importer matches through external references first; dry-run diff; idempotency test |
| Identity mis-merge on register or checkout | Only exact verified email/phone rules from the identity domain; conflicts create `IdentityConflict`, never auto-merge |
| Overselling | Row locks on core variants, single checkout service, concurrency test on PostgreSQL |
| Public endpoints abused | Throttles, Origin allow-list, body size caps, no PII in tracking |
| Core models use `DO_NOTHING` FKs | Extension tables use `CASCADE` toward core; product deletion goes through status `ARCHIVED`, never a hard delete |
| Decimal ↔ minor unit rounding | Single conversion helper with property tests; BDT 2 decimals |
| Scope creep into AI writes | Phase 9 is read/advisory only; any mutation goes through `AiAction` approval |

## 8. Estimated effort

| Phase | Days |
|---|---|
| 0 Preparation | 0.5 |
| 1 Foundation | 1–2 |
| 2 Catalog | 2–3 |
| 3 Importer | 1–2 |
| 4 Accounts | 1–2 |
| 5 Cart | 1 |
| 6 Checkout | 2–3 |
| 7 Tracking | 2 |
| 8 Admin | 3–4 |
| 9 Brain features (optional) | 2–3 |
| 10 Cutover | 1 |
| **Total (without 9)** | **≈ 15–21 working days** |

The minimum viable cutover is phases 0–6 plus 10 (the admin panel stays on the old backend temporarily, or catalog edits happen in
Bizora ops). The brain gets fully fed once phase 7 lands.
