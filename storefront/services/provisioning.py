"""Enable the storefront channel for a business."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from django.db import transaction

from app import models as core
from app.integrations.storefront.webhooks import ensure_connected_storefront
from storefront.models import Country, HomeContent, PaymentMethod, ShippingMethod, StorefrontSettings

FIXTURE_DIR = Path(__file__).resolve().parent.parent / "fixtures"


def load_fixture(name: str) -> dict[str, Any]:
    return json.loads((FIXTURE_DIR / name).read_text(encoding="utf-8"))


@transaction.atomic
def enable_storefront(
    business: core.Business,
    *,
    store_data: dict[str, Any] | None = None,
    home_content: dict[str, Any] | None = None,
) -> StorefrontSettings:
    """Create or update the storefront settings, storefront connection and checkout options.

    ``store_data`` uses the ``/v1/store`` contract shape. Existing settings are updated in place;
    shipping/payment methods and countries are upserted by id and never deleted.
    """
    connection = ensure_connected_storefront(
        business, store_name=(store_data or {}).get("name") or business.name
    )
    data = store_data or load_fixture("store.json")
    threshold = data.get("freeShippingThreshold")
    store, _ = StorefrontSettings.objects.update_or_create(
        business=business,
        defaults={
            "connection": connection,
            "enabled": True,
            "name": data["name"],
            "tagline": data.get("tagline", ""),
            "locale": data.get("locale", "en-BD"),
            "support_email": data["supportEmail"],
            "tax_rate_bps": data.get("taxRateBps", 0),
            "tax_label": data.get("taxLabel", "VAT"),
            "max_quantity_per_line": data.get("maxQuantityPerLine", 10),
            "free_shipping_threshold_amount": threshold["amount"] if threshold else None,
        },
    )
    for position, method in enumerate(data.get("shippingMethods", [])):
        ShippingMethod.objects.update_or_create(
            store=store,
            external_id=method["id"],
            defaults={
                "label": method["label"],
                "description": method.get("description", ""),
                "price_amount": method["price"]["amount"],
                "free_over_threshold": method.get("freeOverThreshold", False),
                "estimated_min_days": method["estimatedDays"]["min"],
                "estimated_max_days": method["estimatedDays"]["max"],
                "position": position,
                "is_active": True,
            },
        )
    for position, method in enumerate(data.get("paymentMethods", [])):
        PaymentMethod.objects.update_or_create(
            store=store,
            external_id=method["id"],
            defaults={
                "label": method["label"],
                "description": method.get("description", ""),
                "enabled": method.get("enabled", False),
                "position": position,
            },
        )
    for position, country in enumerate(data.get("countries", [])):
        Country.objects.update_or_create(
            store=store,
            code=country["code"],
            defaults={"name": country["name"], "position": position},
        )

    content = home_content if home_content is not None else load_fixture("home.json")
    HomeContent.objects.update_or_create(business=business, defaults={"content": content})
    return store
