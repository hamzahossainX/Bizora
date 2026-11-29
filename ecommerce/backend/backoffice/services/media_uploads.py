"""Store uploaded images and derive their dimensions with Pillow."""

from __future__ import annotations

from io import BytesIO

from django.conf import settings
from django.core.files.base import ContentFile
from PIL import Image, UnidentifiedImageError

from backoffice.models import Media
from storefront.errors import StorefrontError


def next_media_id() -> str:
    maximum = 0
    for public_id in Media.objects.values_list("public_id", flat=True):
        if public_id.startswith("med_") and public_id[4:].isdigit():
            maximum = max(maximum, int(public_id[4:]))
    return f"med_{maximum + 1:04d}"


def image_dimensions(data: bytes) -> tuple[int, int]:
    try:
        with Image.open(BytesIO(data)) as image:
            return image.size
    except (UnidentifiedImageError, OSError, ValueError):
        raise StorefrontError(
            400, "VALIDATION_FAILED", "Could not read the image size."
        ) from None


def store_upload(upload, alt: str) -> Media:
    """Validate, persist and describe an uploaded image."""
    config = settings.BACKOFFICE
    if upload.size > config["MAX_UPLOAD_BYTES"]:
        raise StorefrontError(
            413,
            "FILE_TOO_LARGE",
            "This file is larger than 5 MB.",
            details={"maxUploadBytes": config["MAX_UPLOAD_BYTES"]},
        )

    content_type = (getattr(upload, "content_type", "") or "").lower()
    if content_type not in config["ALLOWED_IMAGE_TYPES"]:
        raise StorefrontError(
            415,
            "UNSUPPORTED_FILE_TYPE",
            "Use a JPG, PNG or WebP image.",
            details={"allowed": list(config["ALLOWED_IMAGE_TYPES"])},
        )

    data = upload.read()
    width, height = image_dimensions(data)
    media = Media(
        public_id=next_media_id(),
        alt=alt,
        width=width,
        height=height,
        content_type=content_type,
        size_bytes=len(data),
        filename=upload.name or "upload.jpg",
    )
    media.file.save(upload.name or f"{media.public_id}.jpg", ContentFile(data), save=False)
    media.save()
    return media
