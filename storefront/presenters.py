"""Build exact camelCase response bodies for the storefront ``/v1`` contract."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from storefront.money import money


def iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    return value.isoformat().replace("+00:00", "Z")


def image(value: Any) -> dict[str, Any] | None:
    if value is None:
        return None
    if isinstance(value, dict):
        return {
            "url": value["url"],
            "alt": value.get("alt", ""),
            "width": value["width"],
            "height": value["height"],
        }
    return {"url": value.url, "alt": value.alt, "width": value.width, "height": value.height}


def paginated(items: list[Any], page: int, page_size: int, total_items: int) -> dict[str, Any]:
    total_pages = (total_items + page_size - 1) // page_size if total_items else 0
    return {
        "items": items,
        "page": page,
        "pageSize": page_size,
        "totalItems": total_items,
        "totalPages": total_pages,
    }


def present_store(store: Any) -> dict[str, Any]:
    currency = store.currency
    return {
        "name": store.name,
        "tagline": store.tagline,
        "currency": currency,
        "locale": store.locale,
        "supportEmail": store.support_email,
        "taxRateBps": store.tax_rate_bps,
        "taxLabel": store.tax_label,
        "maxQuantityPerLine": store.max_quantity_per_line,
        "freeShippingThreshold": (
            money(store.free_shipping_threshold_amount, currency)
            if store.free_shipping_threshold_amount is not None
            else None
        ),
        "shippingMethods": [
            {
                "id": method.external_id,
                "label": method.label,
                "description": method.description,
                "price": money(method.price_amount, currency),
                "freeOverThreshold": method.free_over_threshold,
                "estimatedDays": {"min": method.estimated_min_days, "max": method.estimated_max_days},
            }
            for method in store.shipping_methods.all()
            if method.is_active
        ],
        "paymentMethods": [
            {
                "id": method.external_id,
                "label": method.label,
                "description": method.description,
                "enabled": method.enabled,
            }
            for method in store.payment_methods.all()
        ],
        "countries": [{"code": country.code, "name": country.name} for country in store.countries.all()],
    }
