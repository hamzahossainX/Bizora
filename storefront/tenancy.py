"""Resolve the business a storefront request belongs to."""

from __future__ import annotations

from storefront.errors import StorefrontError
from storefront.models import StorefrontSettings


def resolve_store(business_slug: str | None) -> StorefrontSettings:
    """Return the enabled storefront for an ACTIVE business, or raise a contract 404.

    Unknown, inactive and disabled stores are indistinguishable to callers on purpose.
    """
    if not business_slug:
        raise StorefrontError(404, "NOT_FOUND", "Store not found.")
    store = (
        StorefrontSettings.objects.select_related("business", "connection")
        .prefetch_related("shipping_methods", "payment_methods", "countries")
        .filter(business__slug=business_slug, business__status="ACTIVE", enabled=True)
        .first()
    )
    if store is None:
        raise StorefrontError(404, "NOT_FOUND", "Store not found.")
    return store
