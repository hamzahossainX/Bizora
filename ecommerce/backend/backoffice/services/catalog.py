"""Catalog write helpers shared by the back office APIs."""

from __future__ import annotations

import re
from typing import Any

from django.db.models import Q
from django.utils import timezone

from backoffice.models import Media
from backoffice.presenters import media_url
from storefront.errors import StorefrontError
from storefront.models import Category, Product, ProductImage, Variant


def resolve_category(category_id: str) -> Category | None:
    return Category.objects.filter(Q(public_id=category_id) | Q(slug=category_id)).first()


def _numeric_sequence(queryset, prefix: str) -> int:
    pattern = re.compile(rf"^{re.escape(prefix)}(\d+)$")
    maximum = 0
    for public_id in queryset.values_list("public_id", flat=True):
        match = pattern.match(public_id)
        if match:
            maximum = max(maximum, int(match.group(1)))
    return maximum


def next_public_id(queryset, prefix: str, digits: int) -> str:
    return f"{prefix}{_numeric_sequence(queryset, prefix) + 1:0{digits}d}"


def _option_slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-") or "default"


def next_category_id(slug: str) -> str:
    candidate = f"cat_{slug}"
    if Category.objects.filter(public_id=candidate).exists():
        return next_public_id(Category.objects.all(), "cat_", 3)
    return candidate


def next_product_id() -> str:
    return next_public_id(Product.objects.all(), "prod_", 3)


def next_variant_id(slug: str, options: dict[str, str]) -> str:
    suffix = "_".join(_option_slug(value) for value in options.values()) or "default"
    candidate = f"var_{slug}_{suffix}"
    if Variant.objects.filter(public_id=candidate).exists():
        candidate = next_public_id(Variant.objects.all(), "var_", 3)
    return candidate


def image_from_media(media: Media, alt: str = "") -> dict[str, Any]:
    return {
        "mediaId": media.public_id,
        "url": media_url(media),
        "alt": alt or media.alt,
        "width": media.width,
        "height": media.height,
    }


def media_map(media_ids: list[str]) -> dict[str, Media]:
    media = {item.public_id: item for item in Media.objects.filter(public_id__in=media_ids)}
    missing = [media_id for media_id in media_ids if media_id not in media]
    if missing:
        raise StorefrontError(
            400,
            "VALIDATION_FAILED",
            "Media not found.",
            {"mediaId": ["Media not found."]},
            {"missing": missing},
        )
    return media


def normalized_options(options: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        {
            "name": option["name"],
            "values": [
                {"label": value["label"], "swatch": value.get("swatch") or None}
                for value in option["values"]
            ],
        }
        for option in options
    ]


def check_unique_catalog_values(
    product_id: str | None, slug: str, variants: list[dict[str, Any]]
) -> None:
    slug_match = Product.objects.filter(slug=slug).exclude(public_id=product_id or "").first()
    if slug_match:
        raise StorefrontError(
            409,
            "SLUG_TAKEN",
            "This URL slug is already used.",
            {"slug": ["This URL slug is already used."]},
        )

    for index, variant in enumerate(variants):
        sku_match = (
            Variant.objects.filter(sku__iexact=variant["sku"])
            .exclude(product__public_id=product_id or "")
            .first()
        )
        if sku_match:
            raise StorefrontError(
                409,
                "SKU_TAKEN",
                "This SKU is already used.",
                {f"variants.{index}.sku": ["This SKU is already used."]},
            )


def create_product(data: dict[str, Any]) -> Product:
    check_unique_catalog_values(None, data["slug"], data["variants"])
    product = Product(public_id=next_product_id(), created_at=timezone.now())
    return apply_product_input(product, data, position=Product.objects.count())


def apply_product_input(
    product: Product, data: dict[str, Any], position: int | None = None
) -> Product:
    category = resolve_category(data["categoryId"])
    if category is None:
        raise StorefrontError(
            400,
            "VALIDATION_FAILED",
            "Category does not exist.",
            {"categoryId": ["Category does not exist."]},
        )

    media_ids = [item["mediaId"] for item in data.get("images", [])]
    media_by_id = media_map(media_ids)
    existing_variants = (
        {variant.public_id: variant for variant in product.variants.all()} if product.pk else {}
    )
    options = normalized_options(data.get("options", []))

    product.slug = data["slug"]
    product.name = data["name"]
    product.subtitle = data.get("subtitle", "")
    product.category = category
    product.description = data.get("description", [])
    product.details = data.get("details", [])
    product.badges = data.get("badges", [])
    product.options = options
    product.swatches = [
        {"label": value["label"], "swatch": value["swatch"]}
        for option in options
        for value in option["values"]
        if value["swatch"]
    ]
    product.is_active = data["isActive"]
    if position is not None:
        product.position = position
    product.save()

    first_public_id: str | None = None
    keep_variant_ids: set[str] = set()
    for index, item in enumerate(data["variants"]):
        candidate = item.get("id")
        variant = existing_variants.get(candidate) if candidate else None
        if variant is None:
            variant = Variant(
                public_id=next_variant_id(product.slug, item.get("options") or {}), product=product
            )
        keep_variant_ids.add(variant.public_id)
        if first_public_id is None:
            first_public_id = variant.public_id
        variant.title = " / ".join((item.get("options") or {}).values()) or "Default"
        variant.sku = item["sku"]
        variant.options = item.get("options") or {}
        variant.price_amount = item["price"]["amount"]
        variant.compare_at_amount = (
            item["compareAtPrice"]["amount"] if item.get("compareAtPrice") else None
        )
        variant.available_quantity = item["availableQuantity"]
        variant.position = index
        variant.save()

    product.variants.exclude(public_id__in=keep_variant_ids).delete()
    first_variant = data["variants"][0]
    product.price_amount = first_variant["price"]["amount"]
    product.compare_at_amount = (
        first_variant["compareAtPrice"]["amount"] if first_variant.get("compareAtPrice") else None
    )
    product.default_variant_id = first_public_id or ""
    product.save()

    product.images.all().delete()
    for index, item in enumerate(data.get("images", [])):
        media = media_by_id[item["mediaId"]]
        ProductImage.objects.create(
            product=product,
            media_id=media.public_id,
            url=media_url(media),
            alt=item.get("alt", ""),
            width=media.width,
            height=media.height,
            position=index,
        )

    return product
