"""Back office catalog writes, applied through ``storefront.services.catalog_sync``.

Admin product input is translated into the storefront product shape and written by the same
``upsert_product`` used by the seed and the importer, so the canonical ``app.Product`` /
``app.ProductVariant`` rows (name, price, SKU, stock) stay the single source of truth.
Variants removed in the editor are unlisted and their canonical variant is set ARCHIVED (never
deleted: past orders reference it).
"""

from __future__ import annotations

import re
from typing import Any

from django.db import transaction
from django.utils import timezone

from app import models as core
from storefront.backoffice.media import image_from_media, media_by_ids
from storefront.errors import StorefrontError
from storefront.models import Category, StorefrontProduct, StorefrontSettings, StorefrontVariant
from storefront.presenters import iso
from storefront.services.catalog_sync import sync_product_inventory, upsert_product


def _numeric_max(values: list[str], prefix: str) -> int:
    pattern = re.compile(rf"^{re.escape(prefix)}(\d+)$")
    return max((int(match.group(1)) for value in values if (match := pattern.match(value))), default=0)


def next_product_id(business_id: int) -> str:
    ids = list(StorefrontProduct.objects.filter(business_id=business_id).values_list("public_id", flat=True))
    return f"prod_{_numeric_max(ids, 'prod_') + 1:03d}"


def next_category_id(business_id: int, slug: str) -> str:
    candidate = f"cat_{slug}"
    existing = Category.objects.filter(business_id=business_id)
    if not existing.filter(public_id=candidate).exists():
        return candidate
    return f"cat_{_numeric_max(list(existing.values_list('public_id', flat=True)), 'cat_') + 1:03d}"


def _option_slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-") or "default"


def _new_variant_id(business_id: int, slug: str, options: dict[str, str], taken: set[str]) -> str:
    suffix = "_".join(_option_slug(value) for value in options.values()) or "default"
    candidate = f"var_{slug}_{suffix}"
    existing = set(StorefrontVariant.objects.filter(business_id=business_id).values_list("public_id", flat=True))
    counter = 2
    base = candidate
    while candidate in existing or candidate in taken:
        candidate = f"{base}-{counter}"
        counter += 1
    return candidate


def resolve_category(business_id: int, category_id: str) -> Category | None:
    categories = Category.objects.filter(business_id=business_id)
    return categories.filter(public_id=category_id).first() or categories.filter(slug=category_id).first()


def check_unique(store: StorefrontSettings, product_id: str | None, slug: str, variants: list[dict[str, Any]]) -> None:
    products = StorefrontProduct.objects.filter(business_id=store.business_id)
    if products.filter(slug=slug).exclude(public_id=product_id or "").exists():
        raise StorefrontError(
            409, "SLUG_TAKEN", "This URL slug is already used.", {"slug": ["This URL slug is already used."]}
        )
    for index, variant in enumerate(variants):
        taken = (
            core.ProductVariant.objects.filter(product__business_id=store.business_id, sku__iexact=variant["sku"])
            .exclude(storefront__product__public_id=product_id or "")
            .exclude(status="ARCHIVED")
            .exists()
        )
        if taken:
            raise StorefrontError(
                409,
                "SKU_TAKEN",
                "This SKU is already used.",
                {f"variants.{index}.sku": ["This SKU is already used."]},
            )


def _check_currency(store: StorefrontSettings, variants: list[dict[str, Any]]) -> None:
    for index, variant in enumerate(variants):
        for field in ("price", "compareAtPrice"):
            value = variant.get(field)
            if value and value["currency"] != store.currency:
                raise StorefrontError(
                    400,
                    "VALIDATION_FAILED",
                    "Validation failed.",
                    {f"variants.{index}.{field}": [f"Currency must be {store.currency}."]},
                )


def _normalized_options(options: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        {
            "name": option["name"],
            "values": [{"label": value["label"], "swatch": value.get("swatch") or None} for value in option["values"]],
        }
        for option in options
    ]


@transaction.atomic
def save_product(store: StorefrontSettings, data: dict[str, Any], listing: StorefrontProduct | None = None) -> StorefrontProduct:
    """Create (``listing`` None) or fully replace a product from validated admin input."""
    business_id = store.business_id
    category = resolve_category(business_id, data["categoryId"])
    if category is None:
        raise StorefrontError(
            400, "VALIDATION_FAILED", "Category does not exist.", {"categoryId": ["Category does not exist."]}
        )
    _check_currency(store, data["variants"])
    check_unique(store, listing.public_id if listing else None, data["slug"], data["variants"])
    media = media_by_ids(business_id, [item["mediaId"] for item in data.get("images", [])])

    public_id = listing.public_id if listing else next_product_id(business_id)
    existing_ids = set(listing.variants.values_list("public_id", flat=True)) if listing else set()
    variants: list[dict[str, Any]] = []
    taken: set[str] = set()
    for item in data["variants"]:
        options = item.get("options") or {}
        variant_id = item.get("id") if item.get("id") in existing_ids else None
        variant_id = variant_id or _new_variant_id(business_id, data["slug"], options, taken)
        taken.add(variant_id)
        variants.append(
            {
                "id": variant_id,
                "title": " / ".join(options.values()) or "Default",
                "sku": item["sku"],
                "options": options,
                "price": item["price"],
                "compareAtPrice": item.get("compareAtPrice"),
                "availableQuantity": item["availableQuantity"],
            }
        )

    options = _normalized_options(data.get("options", []))
    first = variants[0]
    upsert_product(
        store,
        {
            "id": public_id,
            "slug": data["slug"],
            "name": data["name"],
            "subtitle": data.get("subtitle", ""),
            "category": {"slug": category.slug, "name": category.name},
            "price": first["price"],
            "compareAtPrice": first.get("compareAtPrice"),
            "badges": data.get("badges", []),
            "swatches": [
                {"label": value["label"], "swatch": value["swatch"]}
                for option in options
                for value in option["values"]
                if value["swatch"]
            ],
            "description": data.get("description", []),
            "details": data.get("details", []),
            "options": options,
            "defaultVariantId": first["id"],
            "images": [image_from_media(media[item["mediaId"]], item.get("alt", "")) for item in data.get("images", [])],
            "variants": variants,
            "createdAt": iso(listing.listed_at) if listing else None,
        },
        position=listing.position if listing else StorefrontProduct.objects.filter(business_id=business_id).count(),
        published=data["isActive"],
    )
    saved = StorefrontProduct.objects.select_related("product").get(business_id=business_id, public_id=public_id)

    removed = saved.variants.exclude(public_id__in=taken).select_related("variant")
    archived_ids = [sf_variant.variant_id for sf_variant in removed]
    if archived_ids:
        core.ProductVariant.objects.filter(pk__in=archived_ids).update(status="ARCHIVED", updated_at=timezone.now())
        removed.delete()
        sync_product_inventory(saved.product)
    StorefrontProduct.objects.filter(pk=saved.pk).update(updated_at=timezone.now())
    return saved
