"""Signed HMAC-SHA256 webhook verification and connection resolution for storefronts."""

from __future__ import annotations

import hashlib
import hmac
import os
import re

from django.utils import timezone

from app import models as m

STOREFRONT_SOURCE_KEY = "storefront"
STOREFRONT_SOURCE_KEYS = ("storefront", "karughor", "karughor_storefront", "ecommerce_storefront")
_HEX_RE = re.compile(r"^[a-fA-F0-9]{64}$")


class StorefrontWebhookError(Exception):
    """Structured error raised during storefront webhook verification or parsing."""

    def __init__(self, http_status: int, code: str, message: str):
        self.http_status = http_status
        self.code = code
        self.message = message
        super().__init__(message)


def parse_signature_header(signature_header: str | None) -> str | None:
    """Extract a 64-char hex HMAC-SHA256 digest from `sha256=<hex>` or raw hex."""
    if not isinstance(signature_header, str):
        return None
    raw = signature_header.strip()
    if raw.lower().startswith("sha256="):
        raw = raw[7:].strip()
    return raw.lower() if _HEX_RE.fullmatch(raw) else None


def sign_payload(raw_body: bytes, secret: str) -> str:
    """Compute canonical `sha256=<hex>` signature for raw request bytes."""
    digest = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def verify_webhook_signature(raw_body: bytes, *, secret: str, signature_header: str | None) -> bool:
    """Verify HMAC-SHA256 webhook signature in constant time."""
    if not secret:
        raise ValueError("Webhook secret is required.")
    candidate = parse_signature_header(signature_header)
    if not candidate:
        return False
    expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest().lower()
    return hmac.compare_digest(expected, candidate)


def find_storefront_connection(business: m.Business, external_account_id: str | None = None):
    """Return the storefront IntegrationConnection for `business`, if provisioned."""
    qs = m.IntegrationConnection.objects.select_related("integration_source").filter(
        business=business,
        integration_source__key__in=STOREFRONT_SOURCE_KEYS,
    )
    if external_account_id:
        exact = qs.filter(external_account_id=external_account_id).first()
        if exact is not None:
            return exact
    return qs.order_by("id").first()


def resolve_webhook_secret(business_id: int, connection: m.IntegrationConnection | None = None) -> str | None:
    """Look up the shared webhook secret from connection config or server environment."""
    if connection is not None and isinstance(connection.config, dict):
        configured = connection.config.get("webhook_secret")
        if isinstance(configured, str) and configured.strip():
            return configured.strip()
    per_business = os.environ.get(f"BIZORA_BUSINESS_{business_id}_STOREFRONT_WEBHOOK_SECRET", "").strip()
    if per_business:
        return per_business
    global_secret = os.environ.get("STOREFRONT_WEBHOOK_SECRET", "").strip()
    return global_secret or None


def ensure_connected_storefront(
    business: m.Business,
    *,
    external_account_id: str | None = None,
    store_name: str | None = None,
) -> m.IntegrationConnection:
    """Return an active storefront IntegrationConnection, provisioning one only if missing and not revoked."""
    existing = find_storefront_connection(business, external_account_id=external_account_id)
    if existing is not None:
        if existing.status != "CONNECTED":
            raise StorefrontWebhookError(
                403,
                "CONNECTION_UNAVAILABLE",
                f"Storefront connection is currently {existing.status.lower()}.",
            )
        return existing

    source, _ = m.IntegrationSource.objects.get_or_create(
        key=STOREFRONT_SOURCE_KEY,
        defaults={
            "name": "Karughor Storefront",
            "category": "ECOMMERCE",
            "connection_type": "WEBHOOK",
            "description": "Direct Karughor storefront order, catalog, and customer webhook sync.",
            "is_active": True,
        },
    )
    now = timezone.now()
    return m.IntegrationConnection.objects.create(
        business=business,
        integration_source=source,
        name=store_name or "Karughor Storefront",
        status="CONNECTED",
        external_account_id=external_account_id or "karughor-default",
        external_account_name=store_name or "Karughor",
        channel="STOREFRONT",
        is_mock=False,
        created_at=now,
        updated_at=now,
    )
