# Aurelo Storefront API

Standalone Django 4.2 / DRF backend for the `ecommerce/frontend` Aurelo storefront.
It exposes the complete `/v1/` contract consumed by the frontend API client, so
the frontend needs no mock server and no code changes.

## Requirements

- Python 3.12
- PostgreSQL 16 (Supabase is supported); SQLite is used automatically as a local
  development fallback when `DATABASE_URL` is not set
- Node.js 22+ (only for running the frontend contract checker)

## Setup

```bash
cd ecommerce/backend
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env
```

The example works as-is for local development: SQLite, dev-only secrets and
`DEBUG=True`. Keep it that way unless you are deploying. For a real database,
edit `.env` as follows:

Fill in `.env` with real values:

| Variable | Purpose |
| --- | --- |
| `DEBUG` | `False` in production; requires real secrets |
| `SECRET_KEY` | Django secret key |
| `ALLOWED_HOSTS` | Comma-separated hostnames |
| `DATABASE_URL` | PostgreSQL URI, e.g. `postgresql://user:pass@host:5432/postgres?sslmode=require` |
| `STOREFRONT_JWT_SECRET` | Secret used to sign `aur_session` JWTs |
| `STOREFRONT_JWT_LIFETIME_DAYS` | Session lifetime (default `30`) |
| `STOREFRONT_TEST_DB_NAME` | Optional pre-created database for PostgreSQL tests |

Use the Supabase **direct or session pooler** connection string on port `5432`.
Migrations and `SELECT FOR UPDATE` checkout locking require a non-transactional
pooler. The `.env` file is gitignored.

When `DATABASE_URL` is absent, the backend uses `ecommerce/backend/db.sqlite3`
(override with `STOREFRONT_DB_PATH`). This is for local development only.

## Initialise the database

```bash
.venv/bin/python manage.py migrate
.venv/bin/python manage.py seed_storefront
```

The seed command loads the frontend fixtures into PostgreSQL/SQLite:

- store configuration, shipping/payment methods and countries
- home content, 5 categories, 24 products, 60 variants and product images
- demo customer `demo@aurelo.test` / `demo-pass-123`
- 3 historical orders with confirmation tokens
- back office staff, the admin media library and newsletter subscribers

Use `seed_storefront --reset` to delete all storefront and demo back office rows
and reseed from scratch (useful after local contract runs).

## Run locally

The frontend expects the API at `http://127.0.0.1:8001/v1`:

```bash
.venv/bin/python manage.py runserver 127.0.0.1:8001
```

Production example with gunicorn:

```bash
gunicorn config.wsgi:application --bind 0.0.0.0:8001 --workers 3
```

`GET /healthz` returns `{"status":"ok"}` after a successful database probe.

## Django admin

Administrative access to orders, customers, catalog and sessions is available at
`/admin/`. Create a superuser on each database you set up:

```bash
DJANGO_SUPERUSER_PASSWORD='choose-a-strong-password' \
  .venv/bin/python manage.py createsuperuser --noinput \
  --username admin --email admin@aurelo.test
```

Keep superuser credentials out of version control and fixtures.

## Back office API

The admin panel consumes a separate API mounted at `/v1/admin/`; it is unrelated
to Django's HTML `/admin/`. Staff are **not** Django users or storefront
customers. `seed_storefront` creates two local demo accounts:

| Role | Email | Password |
| --- | --- | --- |
| `admin` | `admin@aurelo.test` | `admin-pass-123` |
| `viewer` | `viewer@aurelo.test` | `viewer-pass-123` |

Change or remove these accounts before deploying. Sign in with
`POST /v1/admin/auth/sign-in`; the response sets the HttpOnly, SameSite=Lax
cookie `aur_admin_session` (12 hours). Reads require any staff session, writes
require the `admin` role. Sign-out revokes the session.

Admin responses use the same camelCase shapes, pagination and error envelope as
the storefront API. Mutating endpoints that support optimistic concurrency take
`expectedUpdatedAt` and return `STALE_WRITE` (409) with the current record in
`error.details.current` when it no longer matches.

Endpoints:

- `GET /auth/me`, `GET /meta`, `POST /auth/sign-out`
- `GET /dashboard?range=7d|30d|90d`
- `GET|POST /products`, `GET|PATCH /products/<id>`, `PATCH /products/<id>/status`
- `GET|POST /categories`, `PATCH|DELETE /categories/<id>`, `POST /categories/reorder`
- `GET /inventory`, `POST /inventory/adjust`
- `GET|POST /media`, `PATCH|DELETE /media/<id>`
- `GET /orders`, `GET|PATCH /orders/<number>`
- `GET /customers`, `GET /customers/<id>`
- `GET|PATCH /content/home`
- `GET /settings`, `PATCH /settings/store`, `POST /settings/shipping-methods`,
  `PATCH|DELETE /settings/shipping-methods/<id>`,
  `PATCH /settings/payment-methods/<id>`
- `GET /newsletter`

Media uploads use `multipart/form-data` with a `file` field and optional `alt`.
JPG, PNG and WebP images up to 5 MB are accepted; dimensions are read with
Pillow. Uploaded bytes are served publicly at `/api/store/media/<id>` (also
available at `/v1/media/<id>`). Deleting media still in use returns
`MEDIA_IN_USE` with the list of referencing products, categories or home page.

## Tests

Always use the isolated test settings so the suite never creates a database on
the production connection:

```bash
.venv/bin/python manage.py check
.venv/bin/python manage.py makemigrations --check --dry-run
.venv/bin/python manage.py test --settings=config.test_settings --noinput
```

The suite covers catalog filtering/facets, cart stock handling, JWT
registration/sign-in/sign-out, guest-cart merge, quote math, idempotent
checkout, order privacy and confirmation-token access, plus staff sessions and
the back office read/write/media APIs.

## Frontend contract verification

With the backend running on port 8001:

```bash
cd ../frontend
npm ci
CONTRACT_BASE_URL=http://127.0.0.1:8001/v1 npm run contract:check
```

All 16 checks should pass, including the full write lifecycle (cart → register →
quote → order → idempotent replay → order history → sign out). Use
`CONTRACT_READONLY=1` to run only the read-only checks.

The admin checker exercises the back office API with the demo staff accounts:

```bash
cd ../frontend
ADMIN_CONTRACT_VIEWER_EMAIL=viewer@aurelo.test \
ADMIN_CONTRACT_VIEWER_PASSWORD=viewer-pass-123 \
CONTRACT_BASE_URL=http://127.0.0.1:8001/v1 npm run contract:check:admin
```

All 17 checks should pass, including media upload/update/delete and viewer write
rejection. Seed a fresh database first if you want a clean run.

## API overview

All routes are prefixed with `/v1/`. Every response carries `X-Request-Id`;
errors always use the envelope
`{"error":{"code","message","fields","details","requestId"}}`.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/store` | – | Store configuration |
| `GET` | `/content/home` | – | Home page content |
| `POST` | `/newsletter` | – | Newsletter subscription |
| `GET` | `/categories` | – | Categories with live counts |
| `GET` | `/products` | – | Paginated products, filters and facets |
| `GET` | `/products/<slug>` | – | Product detail |
| `GET` | `/products/<slug>/related` | – | Related products |
| `GET` | `/search/suggest` | – | Search suggestions |
| `GET` | `/cart` | cookie/JWT | Current cart |
| `POST` | `/cart/items` | cookie/JWT | Add a variant |
| `PATCH` | `/cart/items/<id>` | cookie/JWT | Update a line |
| `DELETE` | `/cart/items/<id>` | cookie/JWT | Remove a line |
| `POST` | `/auth/register` | – | Create a customer and session |
| `POST` | `/auth/sign-in` | – | Sign in with email/username + password |
| `POST` | `/auth/sign-out` | JWT | Revoke the session |
| `GET` | `/auth/me` | JWT | Current customer |
| `GET` | `/checkout/quote` | cookie/JWT | Quote for a shipping method |
| `POST` | `/checkout` | cookie/JWT | Place an order (`Idempotency-Key` required) |
| `GET` | `/orders` | JWT | Customer order history |
| `GET` | `/orders/<number>?token=…` | JWT or token | Order detail |

### Sessions and money

- Sessions are HS256 JWTs stored in the HttpOnly `aur_session` cookie. An
  `Authorization: Bearer <token>` header is also accepted. Each token has a
  revocable `CustomerSession` row; sign-out revokes it.
- Guests get an `aur_cart` cookie. Registering or signing in merges the guest
  cart into the customer's cart and clears the cookie.
- All money is integer minor units (BDT paisa). Tax is basis points rounded
  half-up, matching the frontend's `Math.round`.
- Checkout requires `Idempotency-Key`. Replays with the same key and body return
  the original order; a different body returns `IDEMPOTENCY_CONFLICT`. Stock and
  cart rows are locked inside a transaction while placing an order.

### Business Brain boundary

This backend is the deterministic system of record: it owns prices, stock,
orders and sessions. It never calls an AI service to create authoritative
records. Frontend mock fixtures are seed data only; after seeding, the database
is authoritative.
