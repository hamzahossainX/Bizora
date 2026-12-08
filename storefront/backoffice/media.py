"""Media library: validated uploads, image dimensions and usage lookups.

Image sizes are read from the file header (PNG, JPEG, WebP), so no imaging library is required.
"""

from __future__ import annotations

import os
import struct
from typing import Any

from django.conf import settings
from django.core.files.base import ContentFile

from storefront.errors import StorefrontError
from storefront.models import Category, HomeContent, StorefrontMedia, StorefrontProduct

DEFAULT_MEDIA_ID = "med_0001"


def media_url(media: StorefrontMedia) -> str:
    # Same-origin path proxied by the storefront to ``/storefront/<business>/v1/media/<id>``.
    return media.url or f"/api/store/media/{media.public_id}"


def _png_size(data: bytes) -> tuple[int, int] | None:
    if data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR":
        return struct.unpack(">II", data[16:24])
    return None


def _jpeg_size(data: bytes) -> tuple[int, int] | None:
    if data[:2] != b"\xff\xd8":
        return None
    index = 2
    while index + 9 < len(data):
        if data[index] != 0xFF:
            index += 1
            continue
        marker = data[index + 1]
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7 or marker == 0xFF:
            index += 1 if marker == 0xFF else 2
            continue
        length = struct.unpack(">H", data[index + 2 : index + 4])[0]
        if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
            height, width = struct.unpack(">HH", data[index + 5 : index + 9])
            return width, height
        index += 2 + length
    return None


def _webp_size(data: bytes) -> tuple[int, int] | None:
    if data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        return None
    chunk = data[12:16]
    if chunk == b"VP8 " and len(data) >= 30:
        width, height = struct.unpack("<HH", data[26:30])
        return width & 0x3FFF, height & 0x3FFF
    if chunk == b"VP8L" and len(data) >= 25:
        bits = int.from_bytes(data[21:25], "little")
        return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
    if chunk == b"VP8X" and len(data) >= 30:
        width = int.from_bytes(data[24:27], "little") + 1
        height = int.from_bytes(data[27:30], "little") + 1
        return width, height
    return None


def image_dimensions(data: bytes, content_type: str) -> tuple[int, int]:
    reader = {"image/png": _png_size, "image/jpeg": _jpeg_size, "image/webp": _webp_size}[content_type]
    try:
        size = reader(data)
    except (struct.error, IndexError, ValueError):
        size = None
    if not size or size[0] <= 0 or size[1] <= 0:
        raise StorefrontError(400, "VALIDATION_FAILED", "Could not read the image size.", {"file": ["Not a valid image."]})
    return size


def next_media_id(business_id: int) -> str:
    maximum = 0
    for public_id in StorefrontMedia.objects.filter(business_id=business_id).values_list("public_id", flat=True):
        if public_id.startswith("med_") and public_id[4:].isdigit():
            maximum = max(maximum, int(public_id[4:]))
    return f"med_{maximum + 1:04d}"


def store_upload(business_id: int, upload: Any, alt: str) -> StorefrontMedia:
    config = settings.STOREFRONT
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
    width, height = image_dimensions(data, content_type)
    filename = os.path.basename(upload.name or "") or "upload"
    media = StorefrontMedia(
        business_id=business_id,
        public_id=next_media_id(business_id),
        alt=alt[:500],
        width=width,
        height=height,
        content_type=content_type,
        size_bytes=len(data),
        filename=filename[:255],
    )
    extension = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}[content_type]
    # Stored name never uses the client filename (no path or extension tricks).
    media.file.save(f"{media.public_id}.{extension}", ContentFile(data), save=False)
    media.save()
    return media


def image_from_media(media: StorefrontMedia, alt: str | None = None) -> dict[str, Any]:
    return {
        "mediaId": media.public_id,
        "url": media_url(media),
        "alt": media.alt if alt is None else alt,
        "width": media.width,
        "height": media.height,
    }


def media_by_ids(business_id: int, media_ids: list[str], field: str = "mediaId") -> dict[str, StorefrontMedia]:
    found = {
        item.public_id: item
        for item in StorefrontMedia.objects.filter(business_id=business_id, public_id__in=media_ids)
    }
    missing = [media_id for media_id in media_ids if media_id not in found]
    if missing:
        raise StorefrontError(
            400, "VALIDATION_FAILED", "Media not found.", {field: ["Media not found."]}, {"missing": missing}
        )
    return found


def media_image(business_id: int, media_id: str | None, field: str) -> dict[str, Any] | None:
    if not media_id:
        return None
    return image_from_media(media_by_ids(business_id, [media_id], field)[media_id])


def media_id_for_url(business_id: int, url: str | None) -> str:
    if not url:
        return DEFAULT_MEDIA_ID
    found = (
        StorefrontMedia.objects.filter(business_id=business_id, url=url).values_list("public_id", flat=True).first()
    )
    if found:
        return found
    prefix = "/api/store/media/"
    return url[len(prefix):] if url.startswith(prefix) else DEFAULT_MEDIA_ID


def _uses(image: dict[str, Any] | None, media_id: str, url: str) -> bool:
    return bool(image) and (image.get("mediaId") == media_id or image.get("url") == url)


def media_usage(media: StorefrontMedia) -> list[dict[str, Any]]:
    business_id = media.business_id
    media_id = media.public_id
    url = media_url(media)
    usage: list[dict[str, Any]] = []
    products = StorefrontProduct.objects.filter(business_id=business_id).select_related("product").prefetch_related("images")
    for product in products:
        if any(item.media_id == media_id or item.url == url for item in product.images.all()):
            usage.append({"kind": "product", "id": product.public_id, "label": product.name})
    for category in Category.objects.filter(business_id=business_id):
        if _uses(category.image, media_id, url):
            usage.append({"kind": "category", "id": category.public_id, "label": category.name})
    home = HomeContent.objects.filter(business_id=business_id).first()
    if home is not None:
        content = home.content or {}
        if any(_uses((content.get(section) or {}).get("image"), media_id, url) for section in ("hero", "editorial")):
            usage.append({"kind": "home", "id": "home", "label": "Home page"})
    return usage
