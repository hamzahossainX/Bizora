"""Load the bundled demo storefront fixtures into a business (idempotent)."""

from __future__ import annotations

from typing import Any

from app import models as core
from storefront.models import Category, StorefrontProduct, StorefrontVariant
from storefront.services.catalog_sync import upsert_category, upsert_product
from storefront.services.provisioning import enable_storefront, load_fixture


def seed(business: core.Business) -> dict[str, Any]:
    store = enable_storefront(business)
    for position, category in enumerate(load_fixture("categories.json")["items"]):
        upsert_category(business, category, position=position)
    for position, product in enumerate(load_fixture("products.json")["items"]):
        upsert_product(store, product, position=position)
    return {
        "business": business.id,
        "categories": Category.objects.filter(business=business).count(),
        "products": StorefrontProduct.objects.filter(business=business).count(),
        "variants": StorefrontVariant.objects.filter(business=business).count(),
    }
