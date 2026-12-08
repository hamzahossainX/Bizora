"""Write the storefront catalog into canonical Bizora products and variants.

Used by the demo seed, the legacy importer and (later) the admin API. Input is the ``/v1``
contract product shape. Existing canonical rows created by the legacy webhook sync are reused
through ``ProductExternalReference`` (external ids = storefront public ids), so nothing is duplicated.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from app import models as core
from storefront.models import (
    Category,
    StorefrontProduct,
    StorefrontProductImage,
    StorefrontSettings,
    StorefrontVariant,
)
from storefront.money import to_major


def sync_product_inventory(product: core.Product) -> None:
    """Canonical product stock = sum of its ACTIVE variants' stock."""
    total = (
        core.ProductVariant.objects.filter(product=product, status="ACTIVE").aggregate(
            total=Sum("inventory_quantity")
        )["total"]
        or 0
    )
    core.Product.objects.filter(pk=product.pk).update(inventory_quantity=total, updated_at=timezone.now())


def upsert_category(business: core.Business, data: dict[str, Any], *, position: int = 0) -> Category:
    category, _ = Category.objects.update_or_create(
        business=business,
        slug=data["slug"],
        defaults={
            "public_id": data.get("id") or f"cat_{data['slug']}",
            "name": data["name"],
            "description": data.get("description", ""),
            "image": data.get("image"),
            "position": data.get("position", position),
        },
    )
    return category


def _parse_dt(value: str | None) -> datetime:
    parsed = parse_datetime(value) if value else None
    return parsed or timezone.now()


def _external_ref(connection, external_product_id: str, external_variant_id: str | None):
    return (
        core.ProductExternalReference.objects.select_related("product", "product_variant")
        .filter(
            integration_connection=connection,
            external_product_id=external_product_id,
            external_variant_id=external_variant_id,
        )
        .first()
    )


def _ensure_ref(connection, product, variant, external_product_id, external_variant_id, sku=None) -> None:
    if _external_ref(connection, external_product_id, external_variant_id) is not None:
        return
    now = timezone.now()
    core.ProductExternalReference.objects.create(
        product=product,
        product_variant=variant,
        integration_connection=connection,
        external_product_id=external_product_id,
        external_variant_id=external_variant_id,
        external_sku=sku,
        source_metadata={"source": "storefront", "source_at": now.isoformat()},
        created_at=now,
        updated_at=now,
    )


@transaction.atomic
def upsert_product(
    store: StorefrontSettings,
    data: dict[str, Any],
    *,
    position: int = 0,
    published: bool = True,
) -> StorefrontProduct:
    business = store.business
    connection = store.connection
    public_id = data["id"]
    now = timezone.now()

    category = Category.objects.filter(business=business, slug=data["category"]["slug"]).first()
    if category is None:
        category = upsert_category(business, data["category"])

    listing = StorefrontProduct.objects.select_related("product").filter(business=business, public_id=public_id).first()
    product = listing.product if listing else None
    if product is None:
        ref = _external_ref(connection, public_id, None)
        product = ref.product if ref else None
    if product is None:
        product = core.Product(business=business, created_at=now)

    variants = data.get("variants") or []
    product.name = data["name"][:255]
    product.description = "\n\n".join(data.get("description") or []) or None
    product.category = category.name[:150]
    product.status = "ACTIVE"
    product.price = to_major(data["price"]["amount"])
    product.currency = business.currency
    images = data.get("images") or []
    product.image_url = images[0]["url"] if images else None
    product.source_metadata = {**(product.source_metadata or {}), "source": "storefront", "storefront_id": public_id}
    product.updated_at = now
    product.save()
    _ensure_ref(connection, product, None, public_id, None)

    compare_at = data.get("compareAtPrice")
    listing, _ = StorefrontProduct.objects.update_or_create(
        business=business,
        public_id=public_id,
        defaults={
            "product": product,
            "slug": data["slug"],
            "subtitle": data.get("subtitle", ""),
            "category": category,
            "compare_at_amount": compare_at["amount"] if compare_at else None,
            "badges": data.get("badges", []),
            "swatches": data.get("swatches", []),
            "description": data.get("description", []),
            "details": data.get("details", []),
            "options": data.get("options", []),
            "default_variant_id": data.get("defaultVariantId") or (variants[0]["id"] if variants else ""),
            "position": position,
            "is_published": published,
            "listed_at": _parse_dt(data.get("createdAt")),
        },
    )

    listing.images.all().delete()
    StorefrontProductImage.objects.bulk_create(
        [
            StorefrontProductImage(
                product=listing,
                media_id=item.get("mediaId", ""),
                url=item["url"],
                alt=item.get("alt", ""),
                width=item["width"],
                height=item["height"],
                position=index,
            )
            for index, item in enumerate(images)
        ]
    )

    for index, item in enumerate(variants):
        upsert_variant(store, listing, item, position=index)
    sync_product_inventory(product)
    return listing


def upsert_variant(
    store: StorefrontSettings, listing: StorefrontProduct, data: dict[str, Any], *, position: int = 0
) -> StorefrontVariant:
    business = store.business
    product = listing.product
    now = timezone.now()
    sku = data.get("sku") or None

    existing = StorefrontVariant.objects.select_related("variant").filter(business=business, public_id=data["id"]).first()
    variant = existing.variant if existing else None
    if variant is None:
        ref = _external_ref(store.connection, listing.public_id, data["id"])
        variant = ref.product_variant if ref else None
    if variant is None and sku:
        variant = core.ProductVariant.objects.filter(product=product, sku=sku).first()
    if variant is None:
        variant = core.ProductVariant(product=product, created_at=now)

    variant.product = product
    variant.name = data["title"][:255]
    variant.sku = sku
    variant.attributes = {"options": data.get("options", {})}
    variant.price = to_major(data["price"]["amount"])
    if "availableQuantity" in data:
        variant.inventory_quantity = max(0, int(data["availableQuantity"]))
    variant.status = "ACTIVE"
    variant.updated_at = now
    variant.save()
    _ensure_ref(store.connection, product, variant, listing.public_id, data["id"], sku)

    compare_at = data.get("compareAtPrice")
    sf_variant, _ = StorefrontVariant.objects.update_or_create(
        business=business,
        public_id=data["id"],
        defaults={
            "product": listing,
            "variant": variant,
            "title": data["title"],
            "options": data.get("options", {}),
            "compare_at_amount": compare_at["amount"] if compare_at else None,
            "position": position,
        },
    )
    return sf_variant
