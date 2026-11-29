"""Helpers for finding where media is used across the storefront."""

from __future__ import annotations

from typing import Any

from backoffice.models import Media
from backoffice.presenters import media_url
from storefront.models import Category, HomeContent, Product


def _image_uses_media(image: dict[str, Any] | None, media_id: str, url: str) -> bool:
    if not image:
        return False
    return image.get("mediaId") == media_id or image.get("url") == url


def compute_media_usage(media: Media) -> list[dict[str, Any]]:
    """Mirror the admin mock's product/category/home usage calculation."""
    media_id = media.public_id
    url = media_url(media)
    usage: list[dict[str, Any]] = []

    for product in Product.objects.prefetch_related("images").all():
        if any(
            image.media_id == media_id or image.url == url for image in product.images.all()
        ):
            usage.append({"kind": "product", "id": product.public_id, "label": product.name})

    for category in Category.objects.all():
        if _image_uses_media(category.image, media_id, url):
            usage.append({"kind": "category", "id": category.public_id, "label": category.name})

    home = HomeContent.objects.first()
    if home:
        content = home.content or {}
        for section in ("hero", "editorial"):
            image = (content.get(section) or {}).get("image")
            if _image_uses_media(image, media_id, url):
                usage.append({"kind": "home", "id": "home", "label": "Home page"})

    return usage
