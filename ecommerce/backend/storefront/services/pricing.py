"""Shared store configuration and pricing helpers."""

from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP

from storefront.models import StoreConfig
from storefront.presenters import money


def get_store() -> StoreConfig:
    return StoreConfig.objects.prefetch_related("shipping_methods", "payment_methods", "countries").get(
        singleton=1
    )


def free_shipping_remaining(subtotal: int, currency: str) -> dict | None:
    store = get_store()
    if store.free_shipping_threshold_amount is None:
        return None
    return money(max(0, store.free_shipping_threshold_amount - subtotal), currency)


def calculate_tax(taxable_amount: int, tax_rate_bps: int) -> int:
    """Round-half-up basis point calculation, matching JavaScript Math.round."""
    value = Decimal(taxable_amount) * Decimal(tax_rate_bps) / Decimal(10000)
    return int(value.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
