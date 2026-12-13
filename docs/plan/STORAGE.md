# Pluggable Media Storage Configuration

All Autopilot media (rendered JPEGs, MP4 videos, product images) use Django's `default_storage` (`STORAGES['default']`).

## Local Development (Default)
Uses `django.core.files.storage.FileSystemStorage` writing to `MEDIA_ROOT` (`BASE_DIR / "media"`).

## Switching to S3 / Cloudflare R2 / Supabase S3 (`django-storages`)
1. Install optional extra: `pip install django-storages[s3]`
2. Set `DEFAULT_FILE_STORAGE=storages.backends.s3boto3.S3Boto3Storage` (or configure `STORAGES['default']['BACKEND']` in `settings.py`).
3. Required env var NAMES:
   - `AWS_ACCESS_KEY_ID`
   - `AWS_SECRET_ACCESS_KEY`
   - `AWS_STORAGE_BUCKET_NAME`
   - `AWS_S3_REGION_NAME`
   - `AWS_S3_ENDPOINT_URL` (for R2 / Supabase S3)

## Switching to Cloudinary (`django-cloudinary-storage`)
1. Install optional extra: `pip install django-cloudinary-storage`
2. Required env var NAMES:
   - `CLOUDINARY_CLOUD_NAME`
   - `CLOUDINARY_API_KEY`
   - `CLOUDINARY_API_SECRET`
