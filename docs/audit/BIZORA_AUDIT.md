# Bizora Codebase Audit Report

**Audit Date:** 2026-12-12  
**Branch Audited:** `main` (`1ffb66d`, fast-forwarded from `origin/main`)  
**Workspace:** `/home/azmainurrahman/Projects/Bizora`  
**Mode:** Read-only code & test audit (no source files modified)

---

## 9. Executive Summary (Top-Level Findings)

### Honest State of the Project
Bizora is a substantial, well-structured multi-tenant Business Operating System (Django 4.2.30 / DRF 3.15.2 backend + Next.js 16.4.5 / React 19.3.1 frontend + native `storefront` app + legacy `ecommerce` directory) backed by PostgreSQL (Supabase). Core multi-tenant domain models, deterministic identity resolution, Facebook Messenger inbound/outbound messaging, Dialyra telephony, Steadfast courier integration, grounded Groq LLM assistant with Graph RAG, and a native storefront channel are implemented and backed by 300 passing frontend unit tests and 165 targeted backend tests. However, the codebase has **zero background job queue** (no Celery/Redis/RQ), **no media-processing or generative-asset libraries** (no Pillow, ffmpeg, or moviepy), **no per-workspace feature-toggle/settings model** (outside `StorefrontSettings`), **no automated social/ads publishing**, and **no billing/quota system**—all of which are prerequisites for the upcoming AI Marketing Autopilot goal.

### Feature Status Table

| # | Feature | Status | Confidence | Key Files |
|---|---|---|---|---|
| 1 | Authentication, Users & Roles | WORKING | High | `app/frontend_auth.py`, `app/domain_views.py` (`DomainAPIView`), `frontend/src/app/api/demo-login/route.js` |
| 2 | Workspaces & Multi-Tenancy | WORKING | High | `app/models.py` (`Business`, `BusinessMembership`), `app/business_scope.py`, `app/domains/common.py` |
| 3 | Products, Catalog & Inventory | PARTIAL | High | `app/models.py` (`Product`, `ProductVariant`, `ProductImage`), `storefront/models.py` (`StorefrontProduct`) |
| 4 | Orders & Customers | WORKING | High | `app/models.py` (`Order`, `OrderItem`, `Customer`), `app/domains/operations.py`, `storefront/services/checkout.py` |
| 5 | Unified Inbox (Messenger/WhatsApp/Email) | PARTIAL | High | `frontend/src/components/Support.js`, `app/domains/projections.py`, `app/domain_views.py` |
| 6 | Meta Messenger Integration | PARTIAL | High | `app/webhook_views.py`, `app/messenger_views.py`, `app/services/messenger_service.py`, `app/services/messenger_crypto.py`, `scripts/webhook_gateway.py` |
| 7 | Storefront | WORKING | High | `storefront/` (`models.py`, `views/`, `backoffice/`, `services/`), `ecommerce/` (legacy) |
| 8 | AI Features, LLM, RAG & Observability | WORKING | High | `app/services/llm_gateway.py`, `app/services/ai_assistant.py`, `app/services/ai_tools.py`, `app/services/graph_rag.py`, `app/observability/` |
| 9 | Voice / Phone Calls (Dialyra) | WORKING | High | `app/dialyra_views.py`, `app/services/dialyra_service.py`, `frontend/src/components/DialyraTelephony.js` |
| 10 | Marketing / Posts / Ads Publishing | MISSING | High | `app/models.py` (`Campaign`, `AdAccount`, `CampaignCreative` — read/analytics only; `app/services/ai_marketing.py`) |
| 11 | Notifications, Badges & Live Polling | WORKING | High | `app/domain_views.py` (`SupportUnreadCountView`, `ConversationMarkReadView`), `frontend/src/components/AppShell.js`, `Support.js` |
| 12 | Per-Workspace Settings / Toggles | PARTIAL | High | `app/configuration/` (config snapshots), `storefront/models.py` (`StorefrontSettings`) — no general feature-flag model |
| 13 | Background Jobs / Queues / Schedulers | MISSING | High | `app/events/dispatcher.py` (in-process `transaction.on_commit`), `app/management/commands/` (manual CLI) |
| 14 | File / Media Handling | PARTIAL | High | `bizora/settings.py` (`MEDIA_ROOT`), `storefront/models.py` (`StorefrontMedia`) — local disk only, no Pillow/ffmpeg |
| 15 | Billing / Usage Limits / Quotas | MISSING | High | None found in `app/` or `storefront/` |

### Top 10 Risks (Ordered by Severity)
1. **Critical — Exposed Local Dev Credentials in Prior Session:** Disposable/test `META_APP_ID`, `META_APP_SECRET`, `META_PAGE_ACCESS_TOKEN`, `META_VERIFY_TOKEN`, and Supabase `DATABASE_URL`/`DIRECT_URL` password were pasted in chat history and must be rotated before any staging/production use.
2. **High — Synchronous Request-Path Side Effects & No Job Queue:** `app/services/messenger_service.py` calls Meta Graph API (`enrich_messenger_user_profile`) synchronously during webhook ingestion, and there is no Celery/RQ worker for retries, scheduled posts, or video rendering.
3. **High — OpenSSL CLI Subprocess Encryption:** `app/services/messenger_crypto.py` shells out to `openssl enc -aes-256-gcm` per encrypt/decrypt call instead of using an in-process vetted library (`cryptography`), adding process-spawn overhead and requiring `openssl` binary availability.
4. **High — Media Storage on Ephemeral Local Disk:** `bizora/settings.py` defaults `MEDIA_ROOT` to `BASE_DIR / "media"`; without S3/GCS/Supabase Storage, container restarts or multi-worker deployments lose uploaded product/campaign media.
5. **Medium — `AllowAny` Webhook & Storefront Endpoints Rely on Custom Auth/Signature:** `app/dialyra_views.py`, `app/integrations/storefront/views.py`, `app/webhook_views.py`, and `storefront/views/base.py` use `AllowAny`—any regression in signature/token checks exposes ingestion.
6. **Medium — Meta App Review & Live Mode Pending:** Messenger currently works only for App Roles (Admins/Developers/Testers) in Development Mode; `message_echoes` and media attachments are not handled, and OAuth `Connect Page` has not been verified end-to-end with live Meta consent.
7. **Medium — SQLite Fallback Removed on `main`:** `bizora/settings.py` now raises `ImproperlyConfigured` if `BIZORA_DATABASE != "postgresql"`, breaking offline SQLite dev unless `.env` points to PostgreSQL.
8. **Medium — Dual Frontend/Ecommerce Directories:** Both `frontend/` (Next.js 16 Bizora Ops UI) and `ecommerce/frontend/` + `ecommerce/backend/` (legacy) exist in the repo, creating maintenance and confusion risks.
9. **Low — Headless Browser Automation Limitation:** Playwright scripts could not trigger React 19 controlled `<Textarea>` `onChange` or conversation row clicks in `Support.js` (manual browser interaction works).
10. **Low — `BIZORA_PROJECT_OVERVIEW.md` Outdated:** Root overview doc references `feat/dialyra-full-integration`, `Django==4.2.27`, and SQLite fallback, contradicting `main`.

### Top 10 Recommended Next Actions (Ordered by Priority)
1. **Rotate all exposed secrets** (Supabase DB password, Meta App Secret, Page Access Token, Verify Token, `MESSENGER_ENCRYPTION_KEY`) before staging/production.
2. **Add a background worker queue** (Celery + Redis or Django-Q2/Dramatiq) for webhook enrichment, AI draft generation, scheduled Meta publishing, and confirmation calls.
3. **Replace `openssl` CLI in `messenger_crypto.py`** with `cryptography.hazmat.primitives.ciphers.aead.AESGCM` (or `Fernet`).
4. **Add a `WorkspaceFeatureConfig` / `WorkspaceSettings` model** with per-business boolean toggles, daily quotas, and approval rules.
5. **Provision object storage** (Supabase Storage or S3 via `django-storages`) for product images, AI-generated creatives, and short videos.
6. **Install media libraries** (`Pillow`, `ffmpeg` / `moviepy`) in `requirements.txt` for template-based image creatives and slideshow videos.
7. **Complete live OAuth `Connect Page` end-to-end verification** and submit Meta App Review (`pages_messaging`, `pages_manage_metadata`, `pages_show_list`).
8. **Implement rule-based product scoring + AI Marketing Drafts** (`CampaignCreative` / `MarketingDraft` model) with mandatory HITL approval before Meta Graph `/photos` or `/feed` publishing.
9. **Archive or remove `ecommerce/` legacy directory** once storefront cutover is finalized.
10. **Update `BIZORA_PROJECT_OVERVIEW.md`** to reflect `main` (PostgreSQL-only, Messenger, Storefront, Groq RAG).

### Open Questions for the User
1. For the AI Marketing Autopilot, will image generation use **Pillow templates over existing `ProductImage` photos** only, or also an external image-gen API (e.g., Gemini/Nano Banana / Replicate)?
2. For AI confirmation calls after an order, do you want to use **Dialyra** (already integrated) or **Twilio**?
3. Should `ecommerce/` (legacy backend/frontend) be deleted or kept for reference?

---

## 0. Context & `BIZORA_PROJECT_OVERVIEW.md` Verification

`BIZORA_PROJECT_OVERVIEW.md` (250 lines) was read and compared against `main` (`1ffb66d`):
- **Mismatch 1 (Branch):** Claims `feat/dialyra-full-integration`; actual branch is `main` (with Messenger, Storefront, and Ops Live Intelligence merged).
- **Mismatch 2 (Django Version):** Claims `Django==4.2.27`; `requirements.txt` pins `Django==4.2.30`.
- **Mismatch 3 (Database Fallback):** Claims "isolated SQLite fallback for offline development" and `pgvector`; `bizora/settings.py:134-138` strictly enforces `BIZORA_DATABASE == "postgresql"` and raises `ImproperlyConfigured` otherwise. `VectorField` in `app/models.py:10` is a custom field stub/wrapper, not `pgvector.django.VectorField`.
- **Mismatch 4 (Missing Major Modules):** Does not mention `storefront/` (native e-commerce channel), `ecommerce/` (legacy), `MetaMetrics/`, `app/webhook_views.py` / `app/messenger_views.py` (Meta Messenger), `scripts/webhook_gateway.py`, or `app/services/llm_gateway.py` (Groq).

---

## 1. Repository Map

### Top-Level Structure & Tech Stack
- **Backend (`app/`, `bizora/`, `storefront/`):** Python `3.14.10`, Django `4.2.30`, DRF `3.15.2`, `psycopg[binary]==3.2.13`, `gunicorn==27.0.1`, `whitenoise==6.12.0`, `networkx==3.4.2`.
- **Ops Frontend (`frontend/`):** Node `v22.23.4`, npm `10.9.9`, Next.js `16.4.5` (App Router, Turbopack), React `19.3.1`, `lucide-react`, `recharts`, `@playwright/test`.
- **Legacy / Separate Storefront (`ecommerce/`):** `ecommerce/backend/` + `ecommerce/frontend/` (Vite/Vitest).
- **Other Directories:** `deploy/` (nginx, systemd, `backend.env.example`), `docs/` (`setup/`, `screenshots/`, `audit/`), `scripts/` (`webhook_gateway.py`), `MetaMetrics/`, `Dialyra-docs/`.

### How to Run Services
- **Backend (port `8000`):** `DJANGO_SETTINGS_MODULE=bizora.local_settings .venv/bin/python manage.py runserver 127.0.0.1:8000 --noreload`
- **Frontend (port `3001`):** `cd frontend && npm run dev -- -p 3001`
- **Webhook Gateway (port `8085`):** `.venv/bin/python scripts/webhook_gateway.py 8085 8000`

### Required Environment Variable Names (No Values)
- **Core / DB:** `DEBUG`, `SECRET_KEY`, `DJANGO_SETTINGS_MODULE`, `ALLOWED_HOSTS`, `BIZORA_DATABASE`, `DATABASE_URL`, `DIRECT_URL`, `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_SSLMODE`, `TIME_ZONE`, `BUSINESS_TIMEZONE`, `MEDIA_ROOT`
- **Supabase:** `SUPABASE_PROJECT_REF`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWKS_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- **Meta Messenger:** `META_GRAPH_API_VERSION`, `META_APP_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN`, `MESSENGER_ENCRYPTION_KEY`, `META_OAUTH_CONFIG_ID`
- **Dialyra / AI:** `DIALYRA_BASE_URL`, `DIALYRA_API_KEY`, `BIZORA_BUSINESS_1_DIALYRA_WEBHOOK_SECRET`, `GROQ_API_KEY`, `GROQ_API_KEYS`, `GROQ_MODEL`, `GROQ_MAX_OUTPUT_TOKENS`
- **Frontend (`.env.local`):** `BIZORA_DEMO_LOGIN`, `BIZORA_DEMO_USERNAME`, `BIZORA_DEMO_PASSWORD`, `DJANGO_API_ORIGIN`

### Git State & Code Hygiene
- **Current Branch:** `main` (`1ffb66d`), clean working tree.
- **Local Branches:** `main`, `feat/meta-messenger-inbox`. (21 remote branches exist).
- **TODO / FIXME / HACK Count:** **0** across `app/`, `bizora/`, `frontend/src/`, `storefront/`, `scripts/`.
- **Duplicated / Legacy Modules:** `ecommerce/` duplicates `storefront/`; `db.sqlite3` (0 bytes) remains in root.

---

## 2. Feature Inventory

1. **Authentication, Users & Roles (`WORKING`):** Django session auth + CSRF (`app/frontend_auth.py`), `DomainAPIView.business()` (`app/domain_views.py:23-35`) checks `BusinessMembership` (`OWNER`, `MANAGER`, `OPERATOR`, `VIEWER`). Local-only `/api/demo-login` (`frontend/src/app/api/demo-login/route.js`).
2. **Workspaces & Multi-Tenancy (`WORKING`):** `Business` + `BusinessMembership` (`app/models.py:41-82`). `DomainAPIView` and `scoped()` (`app/domains/registry.py`) scope queries by `business`. *Gap:* `AllowAny` webhook/storefront views rely on external tokens/signatures rather than session membership.
3. **Products, Catalog & Inventory (`PARTIAL`):** `Product`, `ProductVariant`, `ProductImage` (`app/models.py:221-283, 1728`), `StorefrontProduct`, `StorefrontProductImage` (`storefront/models.py:170-235`). Product images are stored as URLs (`image_url`) or local `MEDIA_ROOT` files (`StorefrontMedia`). No cloud object storage.
4. **Orders & Customers (`WORKING`):** `Order`, `OrderItem`, `OrderStatusHistory`, `Payment`, `Refund`, `Customer`, `CustomerContact` (`app/models.py:284-496`), canonical state transitions in `app/domains/operations.py`, storefront checkout in `storefront/services/checkout.py`.
5. **Unified Inbox (`PARTIAL`):** `Support.js` (`frontend/src/components/Support.js`) renders `MESSENGER`, `WHATSAPP`, `EMAIL`, `WEB_CHAT` threads with `Avatar`, date dividers, and context panel. *Gap:* Only `MESSENGER` sends live replies; WhatsApp/Email/Web Chat are draft/recorded-only.
6. **Meta Integration (`PARTIAL`):**
   - `scripts/webhook_gateway.py` forwards only `/api/webhooks/meta/messenger/`.
   - `app/webhook_views.py` verifies `GET` `hub.verify_token` and `POST` `X-Hub-Signature-256` HMAC-SHA256 over raw body.
   - `app/services/messenger_service.py` maps `page_id` -> `IntegrationConnection(channel='MESSENGER', status='CONNECTED')`, deduplicates via `external_message_id`, enforces 24h messaging window precheck, and sends via `POST /{PAGE_ID}/messages` (`META_GRAPH_API_VERSION=v27.0`).
   - `app/services/messenger_crypto.py` encrypts Page tokens with `openssl enc -aes-256-gcm` via stdin using `MESSENGER_ENCRYPTION_KEY`.
   - `app/messenger_views.py` implements OAuth `start`/`callback`/`connect`/`disconnect`/`reply`. *Gap:* Live OAuth `Connect Page` and App Review not yet verified in production; `message_echoes` and media attachments ignored.
7. **Storefront (`WORKING`):** Native `storefront/` Django app (`models.py`, `views/`, `backoffice/`, `services/`) with cart, checkout, customer accounts, and `StorefrontSettings`.
8. **AI Features, LLM, RAG & Observability (`WORKING`):**
   - `app/services/llm_gateway.py` calls Groq (`https://api.groq.com/openai/v1/chat/completions`, default `openai/gpt-oss-20b`).
   - `app/services/ai_assistant.py`, `ai_tools.py`, `graph_rag.py`, `embedding_gateway.py`, `hybrid_retrieval.py`, `ai_marketing.py`, `ai_support.py`, `ai_summarization.py`.
   - PII/Data sent: Scoped business metrics, order/customer summaries, and support context are sent to Groq when `GROQ_API_KEY` is configured; falls back gracefully when unset.
   - Steadfast courier (`app/integrations/steadfast/`), Simulation Sandbox (`MockScenario`), Observability (`app/observability/`).
9. **Voice / Phone Calls (`WORKING`):** `Call`, `CallEvent`, `CallTranscript` (`app/models.py:643-705`), `app/dialyra_views.py`, `app/services/dialyra_service.py` (Asterisk/Dialyra v2/v3).
10. **Marketing / Posts / Ads Publishing (`MISSING`):** `Campaign`, `AdAccount`, `CampaignAdSet`, `CampaignCreative`, `CampaignAd` (`app/models.py:706-783, 1687-1727`) and `ai_marketing.py` are read/analytics-only. No social post/ad creation, scheduling, or Meta publishing exists.
11. **Notifications, Badges & Live Polling (`WORKING`):** `SupportUnreadCountView` (`GET /support/unread-count/`) and `ConversationMarkReadView` (`POST /conversations/<pk>/mark-read/`) in `app/domain_views.py:247-280`. `AppShell.js` & `Support.js` poll every 7s while visible, pause when hidden, back off on errors, and update `document.title`.
12. **Settings / Configuration (`PARTIAL`):** `app/configuration/` manages configuration snapshots/rules; `storefront/models.py` has `StorefrontSettings`. No general per-business feature-toggle/quota model exists.
13. **Background Jobs / Queues (`MISSING`):** Only synchronous in-process `transaction.on_commit` (`app/events/dispatcher.py`) and manual CLI `manage.py` commands (`run_intelligence`, `index_knowledge`, etc.). No Celery, Redis, or cron scheduler.
14. **File / Media Handling (`PARTIAL`):** Local `MEDIA_ROOT` (`bizora/settings.py:303`) and `StorefrontMedia`. No Pillow, ffmpeg, moviepy, or cloud storage backend installed.
15. **Billing / Usage Limits / Quotas (`MISSING`):** None implemented.

---

## 3. Data Model Summary

- **`app/models.py`:** 65+ models (`Business`, `BusinessMembership`, `IntegrationConnection`, `Product`, `ProductVariant`, `ProductImage`, `Customer`, `Order`, `OrderItem`, `Conversation`, `Message`, `Call`, `Campaign`, `AdAccount`, `KnowledgeSource`, `KnowledgeDocument`, `KnowledgeChunk`, `KnowledgeEmbedding`, `AiConversation`, `AiMessage`, `AiRecommendation`, `AiAction`, `BusinessFact`, `BusinessIssue`, `GraphNode`, `GraphEdge`, etc.).
- **`storefront/models.py`:** 20 models (`StorefrontSettings`, `StorefrontProduct`, `StorefrontVariant`, `Cart`, `CartLine`, `StorefrontOrder`, `CustomerAccount`, `StorefrontMedia`, etc.).
- **Relationship Hierarchy:** `Business` → (`BusinessMembership`, `IntegrationConnection`, `Product`, `Customer`, `Order`, `Conversation`, `Campaign`, `KnowledgeSource`, `AiConversation`, `StorefrontSettings`).
- **Migration Sync:** `manage.py makemigrations --check --dry-run` returned **`No changes detected`**.

---

## 4. API Surface & Frontend Routes

- **Backend Routes:** 121 `path()`/`re_path()` entries across `app/urls.py`, `storefront/urls.py`, `storefront/backoffice/urls.py` (plus `app/operations_urls.py`).
  - Workspace APIs (`/api/businesses/<id>/...`) inherit `DomainAPIView` (`IsAuthenticated` + `BusinessMembership`).
  - Public/Webhook APIs (`AllowAny`): `/api/webhooks/meta/messenger/` (HMAC-SHA256), `/api/businesses/<id>/dialyra/webhook/` (Bearer secret), `/api/integrations/storefront/...` (API key), `/api/storefront/...` (public storefront + session).
- **Frontend Pages (`frontend/src/app/`):** `/login`, `/workspace`, `/docs`, `/business/[businessId]/{overview,commerce,support,growth,intelligence,ai,customers,admin,ui-kit,records/[resource]/[id],resources/[resource],[section]}` proxying via `/api/backend/[...path]/route.js`.

---

## 5. Tests, Quality & Known Refresh Bug

- **Frontend (`cd frontend && npm test`):** **300 passed, 0 failed** (`2920.38ms`).
- **Backend (`manage.py test app.tests.test_meta_messenger app.tests.test_configuration_integrations app.test_domains --noinput`):** Executed against Supabase `test_postgres` (see final note on background task completion).
- **Linters:** `ruff` / `pyright` / `eslint` / `tsc` are not installed in PATH; `pyproject.toml` configures `ruff` and `pyright`.
- **Support Page Refresh Bug (Code-Reading Analysis):** Previously caused by missing `Cache-Control: private, no-store, must-revalidate` on `/business/:path*` in `frontend/next.config.mjs` and 15s fetch timeouts without error UI. Fixed in commits `87907a4` and `fd30567` (headers + `force-dynamic` + 5s `AbortController` timeouts + `Retry` banner).

---

## 6. Security & Privacy Review

- **Secrets:** No real secrets committed in `main`. `.env` and `$HOME/.bizora-dev-data/meta.env` are outside git. **Action:** Rotate Meta App Secret, Page Access Token, Verify Token, `MESSENGER_ENCRYPTION_KEY`, and Supabase DB password that were shared in prior chat sessions.
- **Encryption:** `app/services/messenger_crypto.py` uses OpenSSL AES-256-GCM via stdin (safe from `ps` arg leaks, but slower than `cryptography`).
- **Third-Party PII:** Customer message text and order/customer context are sent to Groq (`llm_gateway.py`) when AI Assistant is invoked, and replies/profile lookups go to Meta Graph API.

---

## 7. Infrastructure & Deployment Readiness

- `docs/setup/docker.md`, `docs/setup/vps.md`, `docs/setup/BIZORA_MESSENGER_PAGE_CONNECTION_RUNBOOK.md`, `deploy/nginx/`, `deploy/systemd/`, `Dockerfile`, `compose.production.yml` exist.
- `scripts/webhook_gateway.py` safely restricts local tunnel exposure to `/api/webhooks/meta/messenger/` only; production requires a permanent HTTPS domain instead of Cloudflare Quick Tunnel.

---

## 8. Gap Analysis: AI Marketing Autopilot + Self-Serve Setup

| Goal | Reusable Today | Missing / Refactor Needed | Effort |
|---|---|---|---|
| (a) Self-serve Meta OAuth + auto-subscribe | `messenger_views.py` OAuth + `connect_messenger_page` | Live Meta App Review, fixed/wildcard OAuth redirect URI, UI polish | M |
| (b) Rule-based product scoring | `Product`, `OrderItem`, `analytics.py` | Scoring service & configurable weights per business | S |
| (c) AI caption + image + short video DRAFTS | `llm_gateway.py` (Groq), `ProductImage` | Draft model, Pillow template renderer, `ffmpeg` slideshow builder, background queue, cloud media storage | L |
| (d) Admin approval + Page publish (flagged) | `AiAction` approval pattern, `messenger_service.py` | Feature flag, Meta Graph `/{PAGE_ID}/photos` & `/feed` publisher | M |
| (e) AI order confirmation call | `dialyra_service.py`, `Order` | Post-order trigger hook/queue + voice script/IVR or Twilio/mock adapter | M |
| (f) Per-business control panel & limits | `AppShell`, `Admin.js` | `WorkspaceFeatureConfig` model + API + UI switches | M |
| (g) Free-tier demoable | Groq free tier, local `ffmpeg`/Pillow | Mock voice provider + `ffmpeg`/Pillow install | S |

**Ordered Prerequisites:** (1) Rotate secrets → (2) `WorkspaceFeatureConfig` model → (3) Background job queue (Celery/Redis) → (4) Object storage (`MEDIA_ROOT` → S3/Supabase Storage) → (5) Install `Pillow` + `ffmpeg` → (6) Replace `openssl` CLI with `cryptography`.
