# Bizora AI Marketing Autopilot — Decisions Log

1. **Product Fields:** `app.models.Product` uses `inventory_quantity` and `status='ACTIVE'` (no `cost_price` or `is_active` field). `marketing_scoring.py` and `marketing_jobs.py` read `inventory_quantity` and `status='ACTIVE'`.
2. **Dialyra Order Calls:** `DialyraVoiceProvider` is intentionally an un-wired stub raising `NotImplementedError` per Phase 6 spec; `MockVoiceProvider` is the default when `order_calls` is enabled.
3. **Media Storage:** Rendered JPEGs and MP4s are saved to `MEDIA_ROOT/marketing/<business_id>/` and served via authenticated tenant-scoped `GET /api/businesses/<id>/marketing/media/<path>` (no S3/cloud storage in MVP).
4. **Fonts:** `marketing_render_image.py` checks `app/assets/fonts/NotoSansBengali-Regular.ttf`, system Noto/DejaVu fonts, and falls back to Pillow's built-in font if none are present.
