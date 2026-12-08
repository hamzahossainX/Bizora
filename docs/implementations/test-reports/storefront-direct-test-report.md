# Test report: storefront direct on Bizora (phases 1–8)

Date: 2026-12-08 · Branch: `feat/storefront-direct` · Database: PostgreSQL (local dev, `bizora.local_settings`)

## Summary

| Suite | Result |
|---|---|
| Bizora `storefront` app (`python manage.py test storefront`) | **91 passed** |
| Webhook sync (`app.integrations.storefront`) after the shared-order refactor | 7 passed |
| Full Bizora suite (`python manage.py test`) | 1699 run, **6 errors, all pre-existing on `main`** (see below) |
| Frontend unit (`npx vitest run` in `ecommerce/frontend`) | 54 files, 393 passed (incl. tracker SF-40) |
| Frontend typecheck / lint of changed files | clean |
| Storefront contract against Bizora, read/write (`/storefront/karughor/v1`) | **16/16** |
| Storefront contract against the imported legacy store, read-only (`/storefront/karughor-import/v1`) | **10/10** |
| Admin contract against Bizora (`contract:check:admin`, incl. viewer → FORBIDDEN) | **17/17** |

## Storefront app tests

| Module | Tests | Covers |
|---|---|---|
| `test_foundation` | 16 | tenant resolution and isolation, error envelope, request id, throttling, Origin check, store/home/newsletter |
| `test_catalog` | 12 | filters, facets, sorting, related, suggest; hidden when unpublished or non-ACTIVE |
| `test_accounts` | 9 | register/sign-in/out, linking to canonical customers, revocation, brute-force limit, cross-business email reuse |
| `test_cart` | 6 | guest and account carts, stock and quantity clamps, merge on sign-in |
| `test_checkout` | 9 | quote, idempotency replay/conflict, PRICE_CHANGED, OUT_OF_STOCK, canonical Order/OrderItem/Payment/timeline |
| `test_checkout_concurrency` | 1 | PostgreSQL threads: the last unit is sold exactly once |
| `test_legacy_import` | 6 | complete and idempotent import, dry run, password reuse, webhook-created rows reused, media + order history, dry run copies no files |
| `test_tracking` | 8 | visitor/session/event writes, 30-min window, validation, no cookie → no events, purchase links customer and reaches Bizora's funnel, no re-linking, tenant isolation |
| `test_backoffice` | 24 | staff auth from memberships (SEC-001, roles, revocation, business binding, rate limit), product CRUD on canonical rows, STALE_WRITE, archive, slug/SKU uniqueness, inventory, categories, order state machine, payments/refunds, cancel restock, customers, dashboard, media upload/serve/in-use, settings guards, home, newsletter |

## Pre-existing failures (not caused by this branch)

Reproduced on `main` in a separate worktree with the same database:

- `app.business_graph.tests.test_bga_16_node_labels_variant_name_truncation…test_node_label_truncated_to_255_chars` fails on `main`.
- `app.tests.test_observability_migrations…test_upgrade_preserves_existing_integration_and_legacy_counter_meaning` fails on `main`.
  It leaves the test schema without `integration_connections.channel`, so the four
  `app.tests.test_observability_transactions.PostgreSQLConcurrencyTests` tests that run after it also fail on `main`.
  The concurrency tests pass when run alone on this branch.

## Live data checks

- The legacy SQLite database imported into `karughor-import`:
  - Counts: categories 5, products 25, variants 61, customers 2, orders 4, newsletter 4, media 74.
  - A second run creates nothing new.
  - Legacy customer login works and their three orders are visible.
- A contract-suite checkout created a canonical CONFIRMED `Order` with `OrderItem`, a PENDING COD `Payment`, a timeline
  event and refreshed metric snapshots, with no webhook involved.
- 2 legacy back office staff accounts were reported, not imported.

## Known limitations

- Catalog filtering, facets and admin lists run in Python per business. Fine for hundreds to a few thousand products.
- All currencies are assumed to have 2 decimal places (BDT).
- Media rows imported with a frontend URL (`/mock/...`) have no stored bytes; their images load from that URL.
- Not built: the ops UI "Storefront channel" tab rename, `export_storefront_orders`, phase 9, ad-platform fan-out of purchases.
