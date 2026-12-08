"""Conversion between canonical ``Decimal`` major units and contract integer minor units."""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal
from typing import Any

MINOR_UNITS = 100  # Every currency the storefront supports today (BDT, USD) has two decimals.


def to_minor(value: Decimal | int | float | str | None) -> int:
    if value is None:
        return 0
    amount = Decimal(str(value)) * MINOR_UNITS
    return int(amount.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def to_major(amount: int) -> Decimal:
    return (Decimal(int(amount)) / MINOR_UNITS).quantize(Decimal("0.01"))


def money(amount: int, currency: str) -> dict[str, Any]:
    return {"amount": int(amount), "currency": currency}


def calculate_tax(taxable_amount: int, tax_rate_bps: int) -> int:
    """Round-half-up basis point calculation, matching JavaScript ``Math.round``."""
    value = Decimal(taxable_amount) * Decimal(tax_rate_bps) / Decimal(10000)
    return int(value.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
