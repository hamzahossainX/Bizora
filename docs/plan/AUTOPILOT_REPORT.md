# Bizora AI Marketing Autopilot — MVP Report

## What Was Built
- **Phase 0:** `META_OAUTH_SCOPES` from settings/env (`pages_manage_posts` included), `MessengerStatusView` token health & `/me/permissions` check, "Reconnect to grant publishing permission" UI, `message_echoes` & `messaging_postbacks` webhook subscription, echo ingestion, and `MessageAttachment` image rendering in `Support.js`.
- **Phase 1:** `WorkspaceFeatureConfig`, `BackgroundJob`, `UsageCounter`, `AuditLog` models (`0014` migration), `manage.py run_jobs` (`select_for_update(skip_locked=True)`, exponential backoff, `--once`, `--with-scheduler`), `/settings/features/` & `/settings/usage/` APIs, and `BrainSettings.js`.
- **Phase 2:** `MarketingDraft` model (`0015` migration), pure-Python `marketing_scoring.py`, PII-free Groq `marketing_caption.py` (with DB price/name enforcement & fallback template), Pillow 1080x1080 JPEG `marketing_render_image.py`, quality checks, `generate_marketing_drafts` CLI, and `MarketingDrafts.js`.
- **Phase 3:** `marketing_publisher.py` (`/{PAGE_ID}/photos` & `/{PAGE_ID}/videos` multipart upload, Graph error handling, `AuditLog`, `publishing` switch gate).
- **Phase 4:** `moviepy` + `imageio-ffmpeg` 1080x1080 MP4 slideshow `marketing_render_video.py` + `<video controls />` preview in `MarketingDrafts.js`.
- **Phase 5:** `enqueue_scheduled_drafts()` in `run_jobs --with-scheduler`, `pending_marketing_drafts` badge in `AppShell.js`, and `scripts/dev_up.sh`.
- **Phase 6:** `order_calls` hook (`VoiceProvider`, `MockVoiceProvider`, `DialyraVoiceProvider` stub), `seed_autopilot_demo`, and `DEMO_SCRIPT.md`.

## Flagged OFF by Default & Mocked
- `publishing`: **OFF** by default (requires explicit Manager toggle + confirm dialog).
- `order_calls`: **OFF** by default (`MockVoiceProvider` creates `Call` records; `DialyraVoiceProvider` raises `NotImplementedError`).

## Out of Scope Follow-Ups
Celery/Redis, S3/Supabase cloud media storage, billing/quotas, Meta App Review submission, `ecommerce/` legacy cleanup, real order confirmation calls, and paid ad campaigns.

## Addendum (A1–A8) Implemented
- **A1 Multiple Pages:** Removed single-active-Page-per-business constraint (`0016`), added `MarketingDraft.connection` FK, multi-Page `MessengerStatusView`, and `"Connect another Page"` UI.
- **A2 Pluggable Storage:** All media reads/writes/serving use Django `default_storage` (verified with `InMemoryFakeStorage`); see [STORAGE.md](STORAGE.md).
- **A3 `cryptography` & BYO Keys:** Replaced `ctypes` OpenSSL with `cryptography.hazmat.primitives.ciphers.aead.AESGCM` (backward-compatible `v2.gcm.` format), added `WorkspaceCredential` (`0017`) + `Integrations & Keys` UI.
- **A4 On-Demand Generation:** `POST /marketing/drafts/generate/` supports `{product_ids, kinds, options}`.
- **A5 Self-Serve Setup:** Added [SetupChecklist.js](../../frontend/src/components/SetupChecklist.js) on workspace Overview.
