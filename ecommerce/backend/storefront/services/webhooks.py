"""Transactional outbox builders and signed webhook dispatcher for Bizora sync."""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import threading
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timedelta
from typing import Any, Callable, Iterable

from django.conf import settings
from django.db import connections, transaction
from django.utils import timezone

from storefront.models import Customer, Order, OutboxEvent, Product
from storefront.presenters import iso
from storefront.services.pricing import get_store

logger = logging.getLogger(__name__)

_RETRYABLE_STATUS_CODES = {408, 425, 429, 500, 502, 503, 504}


def sign_payload(raw_body: bytes, secret: str) -> str:
    """Return the X-Storefront-Signature-256 HMAC header value."""
    digest = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def _resolve_public_url(url: str | None) -> str | None:
    if not url:
        return None
    stripped = str(url).strip()
    if stripped.startswith(("http://", "https://")):
        return stripped
    base_url = getattr(settings, "STOREFRONT_PUBLIC_BASE_URL", "").strip()
    if not base_url:
        return None
    return f"{base_url.rstrip('/')}/{stripped.lstrip('/')}"


def _format_description(product: Product) -> str:
    raw = product.description
    if isinstance(raw, list):
        parts = [str(item).strip() for item in raw if str(item).strip()]
        if parts:
            return "\n\n".join(parts)
    elif isinstance(raw, str) and raw.strip():
        return raw.strip()
    return str(product.subtitle or "").strip()


def customer_upserted_payload(customer: Customer) -> dict[str, Any]:
    display_name = f"{customer.first_name} {customer.last_name}".strip() or customer.email
    return {
        "externalId": customer.public_id,
        "email": customer.email,
        "phone": "",
        "firstName": customer.first_name,
        "lastName": customer.last_name,
        "displayName": display_name,
    }


def product_upserted_payload(product: Product) -> dict[str, Any]:
    variants = list(product.variants.all())
    images = list(product.images.all())

    primary_sku = product.slug
    for variant in variants:
        if variant.public_id == product.default_variant_id:
            primary_sku = variant.sku
            break
    else:
        if variants:
            primary_sku = variants[0].sku

    resolved_images = []
    for img in images:
        resolved = _resolve_public_url(img.url)
        if resolved:
            resolved_images.append({"url": resolved, "alt": img.alt or product.name})

    return {
        "externalId": product.public_id,
        "slug": product.slug,
        "name": product.name,
        "sku": primary_sku,
        "description": _format_description(product),
        "category": {"name": product.category.name} if product.category_id else None,
        "status": "active" if product.is_active else "inactive",
        "images": resolved_images,
        "variants": [
            {
                "externalId": variant.public_id,
                "title": variant.title,
                "sku": variant.sku,
                "priceAmount": int(variant.price_amount),
                "availableQuantity": int(variant.available_quantity),
                "options": variant.options or {},
            }
            for variant in variants
        ],
    }


def order_placed_payload(order: Order) -> dict[str, Any]:
    lines = list(order.lines.all())
    slugs = {line.product_slug for line in lines if line.product_slug}
    product_id_by_slug = dict(
        Product.objects.filter(slug__in=slugs).values_list("slug", "public_id")
    )

    customer_payload = None
    if order.customer_id and order.customer:
        customer_payload = {
            "id": order.customer.public_id,
            "email": order.customer.email,
            "firstName": order.customer.first_name,
            "lastName": order.customer.last_name,
        }

    return {
        "externalId": order.public_id,
        "number": order.number,
        "status": order.status,
        "paymentStatus": order.payment_status,
        "paymentMethodId": order.payment_method_id,
        "paymentMethodLabel": order.payment_method_label,
        "shippingMethodId": order.shipping_method_id,
        "shippingMethodLabel": order.shipping_method_label,
        "currency": order.currency,
        "email": order.email,
        "phone": order.phone,
        "subtotalAmount": int(order.subtotal_amount),
        "shippingAmount": int(order.shipping_amount),
        "taxAmount": int(order.tax_amount),
        "totalAmount": int(order.total_amount),
        "placedAt": iso(order.placed_at),
        "note": order.note or "",
        "shippingAddress": order.shipping_address or {},
        "customer": customer_payload,
        "lines": [
            {
                "externalProductId": product_id_by_slug.get(line.product_slug, ""),
                "productSlug": line.product_slug,
                "productName": line.product_name,
                "variantTitle": line.variant_title,
                "sku": line.sku,
                "quantity": int(line.quantity),
                "unitPriceAmount": int(line.unit_price_amount),
                "lineTotalAmount": int(line.line_total_amount),
            }
            for line in lines
        ],
    }


def order_status_changed_payload(order: Order, *, note: str | None = None) -> dict[str, Any]:
    return {
        "externalId": order.public_id,
        "number": order.number,
        "status": order.status,
        "paymentStatus": order.payment_status,
        "note": note if note is not None else (order.staff_note or order.note or ""),
    }


def build_envelope(
    *,
    event_id: str,
    event_type: str,
    data: dict[str, Any],
    occurred_at: datetime | None = None,
) -> dict[str, Any]:
    store_name = "Karughor"
    try:
        store_name = get_store().name or "Karughor"
    except Exception:
        pass
    timestamp = occurred_at or timezone.now()
    return {
        "event_id": event_id,
        "event_type": event_type,
        "occurred_at": iso(timestamp),
        "source": {
            "store": store_name,
            "external_account_id": getattr(
                settings, "STOREFRONT_EXTERNAL_ACCOUNT_ID", "karughor-default"
            ),
        },
        "data": data,
    }


def _default_sender(url: str, body: bytes, headers: dict[str, str], timeout: int) -> tuple[int, str]:
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = getattr(resp, "status", None) or resp.getcode()
            resp_body = resp.read(512).decode("utf-8", errors="replace")
            return int(status), resp_body
    except urllib.error.HTTPError as exc:
        err_body = exc.read(512).decode("utf-8", errors="replace")
        return int(exc.code), err_body


def _retry_delay_seconds(attempt: int) -> int:
    return min(3600, 15 * (2 ** max(0, attempt - 1)))


def deliver_outbox_event(
    event: OutboxEvent,
    *,
    webhook_url: str | None = None,
    webhook_secret: str | None = None,
    timeout: int | None = None,
    sender: Callable[[str, bytes, dict[str, str], int], tuple[int, str]] | None = None,
) -> bool:
    """Attempt to deliver a single OutboxEvent to Bizora via signed POST."""
    url = (webhook_url if webhook_url is not None else getattr(settings, "BIZORA_WEBHOOK_URL", "")).strip()
    secret = (
        webhook_secret
        if webhook_secret is not None
        else getattr(settings, "BIZORA_WEBHOOK_SECRET", "")
    ).strip()
    if not url or not secret:
        return False

    timeout_seconds = (
        timeout
        if timeout is not None
        else int(getattr(settings, "BIZORA_WEBHOOK_TIMEOUT_SECONDS", 5))
    )
    max_attempts = int(getattr(settings, "BIZORA_WEBHOOK_MAX_ATTEMPTS", 5))
    transport = sender or _default_sender

    attempt = event.attempts + 1
    raw_body = json.dumps(event.payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    headers = {
        "Content-Type": "application/json",
        "X-Storefront-Signature-256": sign_payload(raw_body, secret),
        "X-Storefront-Event-Id": event.event_id,
        "X-Storefront-Delivery-Attempt": str(attempt),
    }

    now = timezone.now()
    event.attempts = attempt
    try:
        status_code, response_excerpt = transport(url, raw_body, headers, timeout_seconds)
    except Exception as exc:
        event.last_error = f"{type(exc).__name__}: {exc}"[:1000]
        if attempt >= max_attempts:
            event.status = OutboxEvent.STATUS_FAILED
        else:
            event.status = OutboxEvent.STATUS_PENDING
            event.next_attempt_at = now + timedelta(seconds=_retry_delay_seconds(attempt))
        event.save(update_fields=["attempts", "last_error", "status", "next_attempt_at", "updated_at"])
        return False

    if 200 <= status_code < 300:
        event.status = OutboxEvent.STATUS_DELIVERED
        event.delivered_at = now
        event.last_error = ""
        event.save(update_fields=["attempts", "status", "delivered_at", "last_error", "updated_at"])
        return True

    event.last_error = f"HTTP {status_code}: {response_excerpt}"[:1000]
    retryable = status_code in _RETRYABLE_STATUS_CODES
    if not retryable or attempt >= max_attempts:
        event.status = OutboxEvent.STATUS_FAILED
    else:
        event.status = OutboxEvent.STATUS_PENDING
        event.next_attempt_at = now + timedelta(seconds=_retry_delay_seconds(attempt))
    event.save(update_fields=["attempts", "last_error", "status", "next_attempt_at", "updated_at"])
    return False


def dispatch_outbox_event_best_effort(outbox_pk: int) -> bool:
    """Deliver a queued outbox event after commit without propagating transport failures."""
    try:
        event = OutboxEvent.objects.filter(pk=outbox_pk, status=OutboxEvent.STATUS_PENDING).first()
        if event is None:
            return False
        return deliver_outbox_event(event)
    except Exception:
        logger.exception("Failed best-effort delivery for storefront outbox event %s", outbox_pk)
        return False


def _schedule_post_commit_dispatch(outbox_pk: int) -> None:
    if not getattr(settings, "STOREFRONT_ASYNC_WEBHOOK_DISPATCH", True):
        dispatch_outbox_event_best_effort(outbox_pk)
        return

    def _worker() -> None:
        try:
            dispatch_outbox_event_best_effort(outbox_pk)
        finally:
            connections.close_all()

    thread = threading.Thread(
        target=_worker,
        name=f"karughor-outbox-{outbox_pk}",
        daemon=True,
    )
    thread.start()


def enqueue_outbox_event(
    *,
    event_type: str,
    aggregate_type: str,
    aggregate_id: str,
    data: dict[str, Any],
    event_id: str | None = None,
    occurred_at: datetime | None = None,
    dispatch_on_commit: bool = True,
) -> OutboxEvent:
    """Persist an outbox event inside the active transaction and schedule post-commit push."""
    resolved_event_id = event_id or f"evt_{uuid.uuid4().hex[:24]}"
    now = timezone.now()
    envelope = build_envelope(
        event_id=resolved_event_id,
        event_type=event_type,
        data=data,
        occurred_at=occurred_at or now,
    )
    event = OutboxEvent.objects.create(
        event_id=resolved_event_id,
        event_type=event_type,
        aggregate_type=aggregate_type,
        aggregate_id=aggregate_id,
        payload=envelope,
        status=OutboxEvent.STATUS_PENDING,
        next_attempt_at=now,
    )

    if (
        dispatch_on_commit
        and getattr(settings, "BIZORA_WEBHOOK_URL", "").strip()
        and getattr(settings, "BIZORA_WEBHOOK_SECRET", "").strip()
    ):
        event_pk = event.pk
        transaction.on_commit(lambda: _schedule_post_commit_dispatch(event_pk))

    return event


def enqueue_products_upserted(
    product_ids: Iterable[int],
    *,
    occurred_at: datetime | None = None,
    dispatch_on_commit: bool = True,
) -> list[OutboxEvent]:
    """Enqueue ``product.upserted`` outbox snapshots for a deduplicated set of products."""
    unique_ids = sorted({int(pid) for pid in product_ids if pid is not None})
    if not unique_ids:
        return []
    products = (
        Product.objects.select_related("category")
        .prefetch_related("variants", "images")
        .filter(pk__in=unique_ids)
        .order_by("id")
    )
    events: list[OutboxEvent] = []
    for product in products:
        events.append(
            enqueue_outbox_event(
                event_type="product.upserted",
                aggregate_type="product",
                aggregate_id=product.public_id,
                data=product_upserted_payload(product),
                occurred_at=occurred_at or product.updated_at,
                dispatch_on_commit=dispatch_on_commit,
            )
        )
    return events


def flush_pending_outbox(
    *,
    limit: int = 100,
    now: datetime | None = None,
    webhook_url: str | None = None,
    webhook_secret: str | None = None,
    sender: Callable[[str, bytes, dict[str, str], int], tuple[int, str]] | None = None,
) -> dict[str, int]:
    """Deliver due pending outbox events and return summary counters."""
    cutoff = now or timezone.now()
    url = (webhook_url if webhook_url is not None else getattr(settings, "BIZORA_WEBHOOK_URL", "")).strip()
    secret = (
        webhook_secret
        if webhook_secret is not None
        else getattr(settings, "BIZORA_WEBHOOK_SECRET", "")
    ).strip()
    if not url or not secret:
        return {"processed": 0, "delivered": 0, "retried": 0, "failed": 0}

    due_events = list(
        OutboxEvent.objects.filter(
            status=OutboxEvent.STATUS_PENDING,
            next_attempt_at__lte=cutoff,
        ).order_by("next_attempt_at", "id")[:limit]
    )
    counts = {"processed": 0, "delivered": 0, "retried": 0, "failed": 0}
    for event in due_events:
        counts["processed"] += 1
        ok = deliver_outbox_event(
            event,
            webhook_url=url,
            webhook_secret=secret,
            sender=sender,
        )
        if ok:
            counts["delivered"] += 1
        elif event.status == OutboxEvent.STATUS_FAILED:
            counts["failed"] += 1
        else:
            counts["retried"] += 1
    return counts
