# Storefront cutover runbook (phase 10)

Moves the Karughor storefront and its `/admin` panel from `ecommerce/backend` onto Bizora's
`/storefront/<business>/v1` channel. Plan: [storefront-bizora-direct-plan.md](storefront-bizora-direct-plan.md).

The frontend needs **no code change**. It only switches `API_BASE_URL`; `/api/store/*` (storefront, admin, media,
events) is rewritten to that base by `ecommerce/frontend/next.config.ts`.

## 1. Local development

```bash
# Bizora (repo root)
python manage.py migrate
python manage.py seed_storefront_demo --business karughor --create-business --with-staff   # DEBUG only
python manage.py runserver 127.0.0.1:8000

# Storefront (ecommerce/frontend/.env.local)
API_BASE_URL=http://127.0.0.1:8000/storefront/karughor/v1
NEXT_PUBLIC_TRACKING_ENABLED=true   # optional, phase 7 tracker
```

Demo logins created by `--with-staff`: `admin@aurelo.test` / `admin-pass-123` (MANAGER → admin) and
`viewer@aurelo.test` / `viewer-pass-123` (VIEWER → read-only). Never run the seed against production data.

## 2. Pre-flight (production)

1. Deploy the Bizora release containing the `storefront` app and run `python manage.py migrate`.
2. Configure Bizora:
   - `STOREFRONT_SESSION_SECRET`: at least 48 random characters.
   - `STOREFRONT_ALLOWED_ORIGINS=https://<shop-domain>`.
   - `MEDIA_ROOT`: persistent, backed-up storage.
   - `ALLOWED_HOSTS`: include the API host.
3. PostgreSQL 16 only: checkout relies on row locks.
4. Give every person who manages the shop a Bizora user with a membership in the business:
   - OWNER, ADMIN or MANAGER: full admin.
   - Any other role: read-only.
   - Legacy staff accounts are **not** imported.
5. `python manage.py storefront_enable --business <slug>` if the importer will not create the settings.

## 3. Cutover

1. Announce a short freeze of admin edits on the old panel.
2. In `ecommerce/backend`, run `python manage.py flush_bizora_outbox` until it reports nothing pending.
3. Dry run, then the real import (both safe to repeat):
   ```bash
   python manage.py import_storefront --business <slug> --source <legacy.sqlite3 | postgresql://…> \
       --media-root <ecommerce/backend/media> --dry-run
   python manage.py import_storefront --business <slug> --source … --media-root …
   ```
   Check the counts against the legacy database (categories, products, variants, customers, orders, newsletter, media).
   Read every warning, especially media files not found and products without variants.
4. Compare revenue: the sum of legacy `storefront_order.total_amount` (minor units) must equal the Bizora orders
   linked to `StorefrontOrder` for the business (major units × 100).
5. Switch the frontend to `API_BASE_URL=https://<api-host>/storefront/<slug>/v1` and redeploy.
6. Smoke test:
   - `CONTRACT_READONLY=1 CONTRACT_BASE_URL=… npm run contract:check`
   - `CONTRACT_READONLY=1 CONTRACT_BASE_URL=… ADMIN_CONTRACT_EMAIL=… ADMIN_CONTRACT_PASSWORD=… npm run contract:check:admin`
   - Sign in as an existing customer (password hashes were copied).
   - Place one real COD order and check that it appears in the shop admin and in Bizora (Commerce, Customer 360, overview).
7. Stop the old backend from sending: unset `BIZORA_WEBHOOK_URL` in `ecommerce/backend`, then stop its process.

## 4. Rollback

1. Point `API_BASE_URL` back to `ecommerce/backend` and redeploy the frontend.
2. Restore `BIZORA_WEBHOOK_URL` and start the old backend.
3. Orders placed on Bizora during the window stay in Bizora as canonical orders. The planned `export_storefront_orders`
   command was **not built**, so list them for manual re-entry in the old panel:

   ```python
   from storefront.models import StorefrontOrder
   StorefrontOrder.objects.filter(business__slug="<slug>", placed_at__gte=<cutover time>).values_list("number", "email")
   ```

   After the old backend later webhooks the same orders, the webhook receiver keys them by its own public ids. Avoid
   duplicates by re-entering them only if the rollback is permanent.

## 5. After cutover

- Keep `app/integrations/storefront/` (webhook receiver) for one release, then decide whether it stays as a generic
  external-storefront adapter.
- After two stable weeks, archive `ecommerce/backend` in a `chore:` commit.
- Optional phase 9 (graph-ranked related products, chat → Bizora inbox, AI suggestions behind approval) is not built.
