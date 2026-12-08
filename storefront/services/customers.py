"""Resolve storefront shoppers to canonical Bizora customers.

Uses the same deterministic rules as the storefront webhook ingest (external reference first,
then verified email contact), so an account, a guest checkout and a legacy-synced customer with
the same email resolve to one canonical customer. Nothing is ever merged here.
"""

from __future__ import annotations

from typing import Any

from django.utils import timezone

from app import models as core
from app.integrations.storefront.sync import upsert_customer
from storefront.models import StorefrontSettings


def resolve_customer(
    store: StorefrontSettings,
    *,
    email: str | None,
    phone: str | None = None,
    first_name: str | None = None,
    last_name: str | None = None,
    external_id: str | None = None,
) -> core.Customer:
    payload: dict[str, Any] = {
        "externalId": external_id,
        "email": email,
        "phone": phone,
        "firstName": first_name,
        "lastName": last_name,
    }
    customer, _ = upsert_customer(store.business, store.connection, payload, occurred_at=timezone.now())
    return customer
