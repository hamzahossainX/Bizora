"""Transactional, idempotent ingestion of signed storefront webhook events."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
import hashlib
import json

from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import URLValidator
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from app import models as m
from app.business_data.products import persist_product
from app.business_intelligence import customer_product, metrics, revenue
from app.business_intelligence.pipeline import default_period
from app.domains.common import DomainError, normalize_contact, require
from app.domains.states import TRANSITIONS
from app.integrations.models import IntegrationPayload
from app.integrations.storefront.webhooks import StorefrontWebhookError

# Storefront -> Bizora canonical mappings (handled uniformly via tables)
ORDER_STATUS_MAP = {
    "placed": "CONFIRMED",
    "confirmed": "CONFIRMED",
    "processing": "PROCESSING",
    "shipped": "SHIPPED",
    "delivered": "DELIVERED",
    "returned": "RETURNED",
    "cancelled": "CANCELLED",
    "refunded": "REFUNDED",
}

PAYMENT_STATUS_MAP = {
    "pending": "PENDING",
    "authorized": "AUTHORIZED",
    "paid": "PAID",
    "failed": "FAILED",
    "cancelled": "CANCELLED",
    "refunded": "REFUNDED",
}

PAYMENT_METHOD_MAP = {
    "cod": "COD",
    "cash": "CASH",
    "bkash": "MOBILE_BANKING",
    "nagad": "MOBILE_BANKING",
    "mobile_banking": "MOBILE_BANKING",
    "card": "CARD",
    "bank_transfer": "BANK_TRANSFER",
}

_URL_VALIDATOR = URLValidator(schemes=["https", "http"])


def minor_to_major(amount_minor: object, *, field: str = "amount", allow_zero: bool = True) -> Decimal:
    """Convert integer minor currency units (paisa) into 2-decimal major units (BDT)."""
    require(
        isinstance(amount_minor, int) and not isinstance(amount_minor, bool),
        "INVALID_MONEY",
        f"{field} must be an integer minor unit.",
    )
    if allow_zero:
        require(amount_minor >= 0, "INVALID_MONEY", f"{field} cannot be negative.")
    else:
        require(amount_minor > 0, "INVALID_MONEY", f"{field} must be positive.")
    major = (Decimal(amount_minor) / Decimal(100)).quantize(Decimal("0.01"))
    require(major < Decimal("10000000000000000"), "INVALID_MONEY", f"{field} exceeds precision.")
    return major


def parse_event_timestamp(value: object) -> datetime:
    """Parse an ISO-8601 timestamp requiring explicit timezone awareness."""
    if not isinstance(value, str) or not value.strip():
        return timezone.now()
    parsed = parse_datetime(value.strip())
    require(parsed is not None and timezone.is_aware(parsed), "INVALID_TIME", "occurred_at must be an ISO timestamp with timezone.")
    return parsed


def _is_valid_http_url(value: object) -> bool:
    if not isinstance(value, str) or not value.strip():
        return False
    try:
        _URL_VALIDATOR(value.strip())
        return True
    except DjangoValidationError:
        return False


def _upsert_contact(customer: m.Customer, contact_type: str, raw_value: object, *, is_primary: bool = True) -> None:
    if not isinstance(raw_value, str) or not raw_value.strip():
        return
    try:
        normalized = normalize_contact(contact_type, raw_value)
    except DomainError:
        return
    now = timezone.now()
    existing = m.CustomerContact.objects.filter(
        customer=customer,
        contact_type=contact_type,
        normalized_value=normalized,
    ).first()
    if existing is not None:
        return
    if is_primary:
        m.CustomerContact.objects.filter(
            customer=customer,
            contact_type=contact_type,
            is_primary=True,
        ).update(is_primary=False, updated_at=now)
    m.CustomerContact.objects.create(
        customer=customer,
        contact_type=contact_type,
        value=raw_value.strip()[:255],
        normalized_value=normalized,
        is_primary=is_primary,
        created_at=now,
        updated_at=now,
    )


def _upsert_customer(
    business: m.Business,
    connection: m.IntegrationConnection,
    customer_data: dict,
    *,
    occurred_at: datetime,
) -> tuple[m.Customer, bool]:
    """Resolve by external ID or normalized email, then upsert profile and contacts."""
    external_id = str(customer_data.get("externalId") or customer_data.get("id") or "").strip()
    email = str(customer_data.get("email") or "").strip()
    phone = str(customer_data.get("phone") or "").strip()
    first_name = str(customer_data.get("firstName") or "").strip()[:150] or None
    last_name = str(customer_data.get("lastName") or "").strip()[:150] or None
    display_name = str(customer_data.get("displayName") or customer_data.get("name") or "").strip()[:255]
    if not display_name:
        joined = " ".join(part for part in (first_name, last_name) if part)
        display_name = joined or (email.split("@")[0] if email else "Storefront Customer")

    customer = None
    if external_id:
        ref = (
            m.CustomerExternalReference.objects.select_related("customer")
            .filter(integration_connection=connection, external_customer_id=external_id)
            .first()
        )
        if ref is not None:
            customer = ref.customer

    if customer is None and email:
        try:
            normalized_email = normalize_contact("EMAIL", email)
            contact = (
                m.CustomerContact.objects.select_related("customer")
                .filter(
                    customer__business=business,
                    contact_type="EMAIL",
                    normalized_value=normalized_email,
                )
                .first()
            )
            if contact is not None:
                customer = contact.customer
        except DomainError:
            pass

    now = timezone.now()
    created = False
    meta = {
        "source": "storefront",
        "source_at": occurred_at.isoformat(),
        "external_customer_id": external_id or None,
    }
    if customer is None:
        customer = m.Customer.objects.create(
            business=business,
            first_name=first_name,
            last_name=last_name,
            display_name=display_name,
            status="ACTIVE",
            customer_type="KNOWN",
            source_metadata=meta,
            created_at=now,
            updated_at=now,
        )
        created = True
    else:
        prior_source_at = parse_datetime((customer.source_metadata or {}).get("source_at", "") or "")
        if not prior_source_at or occurred_at >= prior_source_at:
            if first_name:
                customer.first_name = first_name
            if last_name:
                customer.last_name = last_name
            if display_name:
                customer.display_name = display_name
            customer.source_metadata = {**(customer.source_metadata or {}), **meta}
            customer.updated_at = now
            customer.save(update_fields=["first_name", "last_name", "display_name", "source_metadata", "updated_at"])

    if external_id:
        m.CustomerExternalReference.objects.get_or_create(
            integration_connection=connection,
            external_customer_id=external_id,
            defaults={
                "customer": customer,
                "external_username": email or None,
                "source_metadata": meta,
                "created_at": now,
                "updated_at": now,
            },
        )

    _upsert_contact(customer, "EMAIL", email, is_primary=True)
    _upsert_contact(customer, "PHONE", phone, is_primary=True)
    return customer, created


def _handle_customer_upserted(
    business: m.Business,
    connection: m.IntegrationConnection,
    data: dict,
    *,
    occurred_at: datetime,
) -> tuple[m.Customer, bool]:
    require(isinstance(data, dict), "INVALID_DATA", "Customer payload must be an object.")
    customer, created = _upsert_customer(business, connection, data, occurred_at=occurred_at)
    return customer, created


def _handle_product_upserted(
    business: m.Business,
    connection: m.IntegrationConnection,
    data: dict,
    *,
    occurred_at: datetime,
) -> tuple[m.Product, bool]:
    require(isinstance(data, dict), "INVALID_DATA", "Product payload must be an object.")
    ext_product_id = str(data.get("externalId") or data.get("id") or data.get("slug") or "").strip()
    require(bool(ext_product_id), "INVALID_IDENTIFIER", "Product external ID is required.")
    name = str(data.get("name") or "").strip()
    require(bool(name), "INVALID_DATA", "Product name is required.")

    variants = data.get("variants") or []
    require(isinstance(variants, list), "INVALID_DATA", "Product variants must be a list.")

    # Resolve representative price & aggregate stock for parent Product
    base_price = None
    if data.get("priceAmount") is not None:
        base_price = minor_to_major(data["priceAmount"], field="priceAmount")
    elif variants and isinstance(variants[0], dict) and variants[0].get("priceAmount") is not None:
        base_price = minor_to_major(variants[0]["priceAmount"], field="variants[0].priceAmount")

    primary_sku = str(data.get("sku") or (variants[0].get("sku") if variants and isinstance(variants[0], dict) else "") or "").strip() or None
    now = timezone.now()
    product, created = persist_product(
        connection,
        ext_product_id,
        {"name": name, "sku": primary_sku, "price": base_price},
        occurred_at,
        now,
    )

    # Enrich optional attributes (description, category, status, inventory, image URL)
    total_inventory = sum(
        int(v.get("availableQuantity") or 0)
        for v in variants
        if isinstance(v, dict) and isinstance(v.get("availableQuantity"), int)
    )
    raw_status = str(data.get("status") or "active").strip().lower()
    product.status = "ACTIVE" if raw_status == "active" else ("ARCHIVED" if raw_status == "archived" else "INACTIVE")
    if isinstance(data.get("description"), str):
        product.description = data["description"]
    category = data.get("category")
    if isinstance(category, dict) and isinstance(category.get("name"), str):
        product.category = category["name"].strip()[:150] or product.category
    elif isinstance(category, str):
        product.category = category.strip()[:150] or product.category
    if variants:
        product.inventory_quantity = total_inventory

    images = data.get("images") or []
    if isinstance(images, list) and images and isinstance(images[0], dict) and _is_valid_http_url(images[0].get("url")):
        product.image_url = images[0]["url"].strip()
    product.save()

    for idx, img in enumerate(images if isinstance(images, list) else []):
        if not isinstance(img, dict) or not _is_valid_http_url(img.get("url")):
            continue
        url = img["url"].strip()
        m.ProductImage.objects.update_or_create(
            product=product,
            url=url,
            defaults={
                "alt_text": str(img.get("alt") or "")[:255],
                "position": idx,
            },
        )

    for v in variants:
        if not isinstance(v, dict):
            continue
        ext_var_id = str(v.get("externalId") or v.get("id") or "").strip()
        v_sku = str(v.get("sku") or "").strip() or None
        v_title = str(v.get("title") or v.get("name") or "").strip()[:255] or None
        v_price = minor_to_major(v["priceAmount"], field="variant.priceAmount") if v.get("priceAmount") is not None else base_price
        v_qty = v.get("availableQuantity") if isinstance(v.get("availableQuantity"), int) and v["availableQuantity"] >= 0 else None

        variant_obj = None
        if ext_var_id:
            var_ref = (
                m.ProductExternalReference.objects.select_related("product_variant")
                .filter(
                    integration_connection=connection,
                    external_product_id=ext_product_id,
                    external_variant_id=ext_var_id,
                )
                .first()
            )
            if var_ref and var_ref.product_variant_id:
                variant_obj = var_ref.product_variant

        if variant_obj is None and v_sku:
            variant_obj = m.ProductVariant.objects.filter(product=product, sku=v_sku).first()

        if variant_obj is None:
            variant_obj = m.ProductVariant.objects.create(
                product=product,
                name=v_title,
                sku=v_sku,
                attributes={"options": v.get("options")} if v.get("options") else None,
                price=v_price,
                inventory_quantity=v_qty,
                status="ACTIVE",
                created_at=now,
                updated_at=now,
            )
        else:
            variant_obj.name = v_title or variant_obj.name
            variant_obj.sku = v_sku or variant_obj.sku
            variant_obj.price = v_price if v_price is not None else variant_obj.price
            if v_qty is not None:
                variant_obj.inventory_quantity = v_qty
            variant_obj.updated_at = now
            variant_obj.save()

        if ext_var_id:
            m.ProductExternalReference.objects.get_or_create(
                integration_connection=connection,
                external_product_id=ext_product_id,
                external_variant_id=ext_var_id,
                defaults={
                    "product": product,
                    "product_variant": variant_obj,
                    "external_sku": v_sku,
                    "source_metadata": {"source_at": occurred_at.isoformat()},
                    "created_at": now,
                    "updated_at": now,
                },
            )

    return product, created


def _resolve_order_status_path(current: str, target: str) -> list[str]:
    """Build legal hop sequence between Bizora order statuses (handles placed->processing via CONFIRMED)."""
    if current == target:
        return []
    direct = TRANSITIONS["orders"].get(current, set())
    if target in direct:
        return [target]
    if current == "PENDING" and target == "PROCESSING" and "CONFIRMED" in direct:
        return ["CONFIRMED", "PROCESSING"]
    if current == "PENDING" and target == "SHIPPED":
        return ["CONFIRMED", "PROCESSING", "SHIPPED"]
    if current == "PENDING" and target == "DELIVERED":
        return ["CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED"]
    if current == "CONFIRMED" and target == "SHIPPED":
        return ["PROCESSING", "SHIPPED"]
    if current == "CONFIRMED" and target == "DELIVERED":
        return ["PROCESSING", "SHIPPED", "DELIVERED"]
    if current == "PROCESSING" and target == "DELIVERED":
        return ["SHIPPED", "DELIVERED"]
    return []


def _advance_order_status(
    order: m.Order, target: str, *, changed_at: datetime, note: str, source: str = "STOREFRONT_WEBHOOK"
) -> bool:
    path = _resolve_order_status_path(order.status, target)
    if not path:
        return False
    now = timezone.now()
    for next_status in path:
        prev = order.status
        order.status = next_status
        order.updated_at = now
        order.save(update_fields=["status", "updated_at"])
        m.OrderStatusHistory.objects.create(
            order=order,
            from_status=prev,
            to_status=next_status,
            source=source,
            note=note[:500] if note else None,
            changed_at=changed_at,
            created_at=now,
        )
    return True


def _line_metadata(line: dict) -> dict | None:
    metadata = {"variantTitle": line["variantTitle"]} if line.get("variantTitle") else {}
    extra = line.get("metadata")
    if isinstance(extra, dict):
        metadata.update(extra)
    return metadata or None


def _resolve_line_product(business: m.Business, connection: m.IntegrationConnection, line: dict):
    ext_prod_id = str(line.get("externalProductId") or line.get("productId") or "").strip()
    sku = str(line.get("sku") or "").strip()
    variant = None
    product = None

    if ext_prod_id:
        ref = (
            m.ProductExternalReference.objects.select_related("product", "product_variant")
            .filter(integration_connection=connection, external_product_id=ext_prod_id)
            .first()
        )
        if ref is not None:
            product = ref.product
            variant = ref.product_variant

    if variant is None and sku:
        variant = (
            m.ProductVariant.objects.select_related("product")
            .filter(product__business=business, sku=sku)
            .first()
        )
        if variant is not None:
            product = variant.product

    if product is None and sku:
        product = m.Product.objects.filter(business=business, sku=sku).first()

    return product, variant


def _handle_order_placed(
    business: m.Business,
    connection: m.IntegrationConnection,
    data: dict,
    *,
    occurred_at: datetime,
) -> tuple[m.Order, bool]:
    return create_canonical_order(business, connection, data, occurred_at=occurred_at)


def create_canonical_order(
    business: m.Business,
    connection: m.IntegrationConnection,
    data: dict,
    *,
    occurred_at: datetime,
    resolve_line=None,
    history_source: str = "STOREFRONT_WEBHOOK",
    customer: m.Customer | None = None,
) -> tuple[m.Order, bool]:
    """Create the canonical order, items, status history, payment and timeline from a storefront snapshot.

    Shared by webhook ingestion and the native storefront checkout. ``resolve_line`` maps one
    snapshot line to ``(product, variant)``; it defaults to external-reference/SKU resolution.
    ``customer`` skips customer resolution when the caller already resolved the canonical customer.
    """
    require(isinstance(data, dict), "INVALID_DATA", "Order payload must be an object.")
    external_order_id = str(data.get("externalId") or data.get("publicId") or data.get("number") or "").strip()
    order_number = str(data.get("number") or external_order_id).strip()[:100]
    require(bool(external_order_id), "INVALID_IDENTIFIER", "Order external identifier is required.")

    existing = m.Order.objects.filter(
        integration_connection=connection,
        external_order_id=external_order_id,
    ).first()
    if existing is not None:
        return existing, False

    address = data.get("shippingAddress") if isinstance(data.get("shippingAddress"), dict) else {}
    customer_payload = {
        "externalId": (data.get("customer") or {}).get("id") if isinstance(data.get("customer"), dict) else data.get("customerId"),
        "email": data.get("email") or (data.get("customer") or {}).get("email"),
        "phone": data.get("phone") or (data.get("customer") or {}).get("phone"),
        "firstName": address.get("firstName"),
        "lastName": address.get("lastName"),
    }
    if customer is None:
        customer, _ = _upsert_customer(business, connection, customer_payload, occurred_at=occurred_at)

    raw_status = str(data.get("status") or "placed").strip().lower()
    target_status = ORDER_STATUS_MAP.get(raw_status, "CONFIRMED")
    initial_status = "CONFIRMED" if target_status in ("CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED", "RETURNED", "REFUNDED") else "PENDING"
    currency = str(data.get("currency") or business.currency or "BDT").strip().upper()[:10]
    placed_at = parse_event_timestamp(data.get("placedAt")) if data.get("placedAt") else occurred_at

    subtotal = minor_to_major(data.get("subtotalAmount", 0), field="subtotalAmount")
    shipping = minor_to_major(data.get("shippingAmount", 0), field="shippingAmount")
    tax = minor_to_major(data.get("taxAmount", 0), field="taxAmount")
    total = minor_to_major(data.get("totalAmount", 0), field="totalAmount")

    now = timezone.now()
    order = m.Order.objects.create(
        business=business,
        customer=customer,
        integration_connection=connection,
        external_order_id=external_order_id,
        order_number=order_number,
        status=initial_status,
        currency=currency,
        subtotal=subtotal,
        discount_amount=Decimal("0.00"),
        shipping_amount=shipping,
        tax_amount=tax,
        total_amount=total,
        source_metadata={
            "source": "storefront",
            "source_at": occurred_at.isoformat(),
            "shipping_method_id": data.get("shippingMethodId"),
            "shipping_method_label": data.get("shippingMethodLabel"),
            "shipping_address": address,
            "note": data.get("note"),
        },
        ordered_at=placed_at,
        created_at=now,
        updated_at=now,
    )

    lines = data.get("lines") or []
    require(isinstance(lines, list) and len(lines) > 0, "INVALID_ORDER", "Order must contain at least one line.")
    for line in lines:
        require(isinstance(line, dict), "INVALID_ORDER", "Order line must be an object.")
        qty = line.get("quantity", 1)
        require(isinstance(qty, int) and qty > 0, "INVALID_ORDER", "Line quantity must be positive.")
        unit_price = minor_to_major(line.get("unitPriceAmount", 0), field="line.unitPriceAmount")
        if line.get("lineTotalAmount") is not None:
            line_total = minor_to_major(line["lineTotalAmount"], field="line.lineTotalAmount")
        else:
            line_total = (unit_price * qty).quantize(Decimal("0.01"))
        product, variant = (resolve_line or _resolve_line_product)(business, connection, line)
        m.OrderItem.objects.create(
            order=order,
            product=product,
            product_variant=variant,
            external_product_id=str(line.get("externalProductId") or line.get("productSlug") or "")[:255] or None,
            product_name=str(line.get("productName") or "Storefront Item")[:255],
            sku=str(line.get("sku") or "")[:150] or None,
            quantity=qty,
            unit_price=unit_price,
            discount_amount=Decimal("0.00"),
            total_amount=line_total,
            metadata=_line_metadata(line),
            created_at=now,
        )

    m.OrderStatusHistory.objects.create(
        order=order,
        from_status=None,
        to_status=initial_status,
        source=history_source,
        note=f"Storefront order {order_number} placed",
        changed_at=placed_at,
        created_at=now,
    )
    if target_status != initial_status:
        _advance_order_status(order, target_status, changed_at=occurred_at, note="Initial storefront status sync")

    raw_pm = str(data.get("paymentMethodId") or "cod").strip().lower()
    raw_ps = str(data.get("paymentStatus") or "pending").strip().lower()
    payment_status = PAYMENT_STATUS_MAP.get(raw_ps, "PENDING")
    m.Payment.objects.create(
        business=business,
        order=order,
        customer=customer,
        integration_connection=connection,
        external_payment_id=f"{external_order_id}:payment",
        payment_method=PAYMENT_METHOD_MAP.get(raw_pm, "OTHER"),
        status=payment_status,
        amount=total,
        currency=currency,
        paid_at=occurred_at if payment_status == "PAID" else None,
        source_metadata={"source": "storefront", "payment_method_label": data.get("paymentMethodLabel")},
        created_at=now,
        updated_at=now,
    )

    m.CustomerTimelineEvent.objects.create(
        customer=customer,
        event_type="ORDER_CREATED",
        entity_type="Order",
        entity_id=order.pk,
        title=f"Order {order_number} placed via storefront",
        event_at=placed_at,
        metadata={"total": str(total), "currency": currency},
        created_at=now,
    )
    return order, True


def _handle_order_status_changed(
    business: m.Business,
    connection: m.IntegrationConnection,
    data: dict,
    *,
    occurred_at: datetime,
) -> tuple[m.Order, bool]:
    require(isinstance(data, dict), "INVALID_DATA", "Order status payload must be an object.")
    external_order_id = str(data.get("externalId") or data.get("publicId") or data.get("number") or "").strip()
    require(bool(external_order_id), "INVALID_IDENTIFIER", "Order external identifier is required.")

    order = m.Order.objects.filter(
        integration_connection=connection,
        external_order_id=external_order_id,
    ).first()
    if order is None:
        # Out-of-order delivery: if full snapshot was included, bootstrap order cleanly
        if isinstance(data.get("lines"), list) and data["lines"]:
            return _handle_order_placed(business, connection, data, occurred_at=occurred_at)
        raise StorefrontWebhookError(404, "ORDER_NOT_FOUND", f"Order {external_order_id} has not been synced yet.")

    prior_source_at = parse_datetime((order.source_metadata or {}).get("source_at", "") or "")
    if prior_source_at and occurred_at < prior_source_at:
        return order, False

    raw_status = str(data.get("status") or "").strip().lower()
    if raw_status:
        target = ORDER_STATUS_MAP.get(raw_status)
        require(target is not None, "INVALID_STATUS", f"Unsupported storefront status: {raw_status}")
        _advance_order_status(
            order,
            target,
            changed_at=occurred_at,
            note=str(data.get("note") or f"Storefront status -> {raw_status}"),
        )

    raw_ps = str(data.get("paymentStatus") or "").strip().lower()
    if raw_ps:
        target_ps = PAYMENT_STATUS_MAP.get(raw_ps)
        require(target_ps is not None, "INVALID_STATUS", f"Unsupported storefront payment status: {raw_ps}")
        _apply_payment_status(
            order,
            connection,
            target_ps,
            occurred_at=occurred_at,
            reason=str(data.get("note") or "Storefront full refund"),
            refund_ref=f"{external_order_id}:refund",
        )

    order.source_metadata = {**(order.source_metadata or {}), "source_at": occurred_at.isoformat()}
    order.updated_at = timezone.now()
    order.save(update_fields=["source_metadata", "updated_at"])
    return order, False


def _apply_payment_status(
    order: m.Order,
    connection: m.IntegrationConnection,
    target_ps: str,
    *,
    occurred_at: datetime,
    reason: str,
    refund_ref: str,
) -> bool:
    """Move the order's channel payment to PAID or REFUNDED (full refund). Returns True if changed."""
    payment = m.Payment.objects.filter(order=order, integration_connection=connection).order_by("id").first()
    if payment is None or payment.status == target_ps:
        return False
    now = timezone.now()
    if target_ps == "PAID" and payment.status in ("PENDING", "AUTHORIZED"):
        payment.status = "PAID"
        payment.paid_at = occurred_at
        payment.updated_at = now
        payment.save(update_fields=["status", "paid_at", "updated_at"])
        return True
    if target_ps == "REFUNDED" and payment.status == "PAID":
        m.Refund.objects.get_or_create(
            payment=payment,
            external_refund_id=refund_ref,
            defaults={
                "order": order,
                "amount": payment.amount,
                "currency": payment.currency,
                "status": "COMPLETED",
                "reason": reason[:500],
                "refunded_at": occurred_at,
                "created_at": now,
                "updated_at": now,
            },
        )
        payment.status = "REFUNDED"
        payment.updated_at = now
        payment.save(update_fields=["status", "updated_at"])
        return True
    return False


EVENT_HANDLERS = {
    "customer.upserted": _handle_customer_upserted,
    "product.upserted": _handle_product_upserted,
    "order.placed": _handle_order_placed,
    "order.status_changed": _handle_order_status_changed,
}


def _refresh_intelligence(business_id: int, occurred_at: datetime) -> None:
    """Recompute monthly sales, revenue, and customer BI snapshots inside savepoints."""
    period_type, period_start, period_end = default_period(occurred_at)
    scope = {
        "business_id": business_id,
        "period_type": period_type,
        "period_start": period_start,
        "period_end": period_end,
    }
    for fn in (
        lambda: metrics.sync_metric_registry(business_id=business_id),
        lambda: revenue.record_sales_metrics(**scope),
        lambda: revenue.record_revenue_metrics(**scope),
        lambda: customer_product.record_customer_metrics(**scope),
    ):
        try:
            with transaction.atomic():
                fn()
        except Exception:
            # Never fail webhook ingestion if a metric step is temporarily unavailable
            pass


@transaction.atomic
def ingest_storefront_webhook(
    business: m.Business,
    connection: m.IntegrationConnection,
    payload: dict,
    *,
    raw_digest: str,
    event_id_header: str | None = None,
) -> dict:
    """Persist immutable IntegrationPayload, apply domain mutation once, and refresh BI metrics."""
    require(isinstance(payload, dict), "INVALID_DATA", "Webhook payload must be a JSON object.")
    m.Business.objects.select_for_update().get(pk=business.pk)

    event_id = str(event_id_header or payload.get("event_id") or "").strip()
    require(bool(event_id) and len(event_id) <= 150, "INVALID_KEY", "event_id (max 150 chars) is required.")

    event_type = str(payload.get("event_type") or "").strip()
    handler = EVENT_HANDLERS.get(event_type)
    require(handler is not None, "UNSUPPORTED_EVENT", f"Unsupported storefront event: {event_type}")

    occurred_at = parse_event_timestamp(payload.get("occurred_at"))
    data = payload.get("data")
    require(isinstance(data, dict), "INVALID_DATA", "Webhook data must be an object.")

    receipt_key = f"storefront:{event_id}"
    prior = m.ProcessingReceipt.objects.filter(business=business, key=receipt_key).first()
    if prior is not None:
        canonical_hash = hashlib.sha256(
            json.dumps(payload, sort_keys=True, default=str).encode("utf-8")
        ).hexdigest()
        require(
            prior.payload_hash == canonical_hash and prior.resource == event_type,
            "IDEMPOTENCY_CONFLICT",
            "Webhook event_id was reused with a different payload.",
        )
        return {
            "status": "duplicate",
            "event_id": event_id,
            "event_type": event_type,
            "entity_id": prior.entity_id,
        }

    # Record immutable verified payload audit trail
    IntegrationPayload.objects.get_or_create(
        connection=connection,
        key=event_id,
        defaults={
            "body": payload,
            "digest": raw_digest,
            "signature_verified": True,
            "source_at": occurred_at,
        },
    )

    entity, created = handler(business, connection, data, occurred_at=occurred_at)
    canonical_hash = hashlib.sha256(
        json.dumps(payload, sort_keys=True, default=str).encode("utf-8")
    ).hexdigest()

    m.ProcessingReceipt.objects.create(
        business=business,
        connection=connection,
        key=receipt_key,
        resource=event_type,
        payload_hash=canonical_hash,
        entity_id=entity.pk,
        occurred_at=occurred_at,
    )

    now = timezone.now()
    connection.last_synced_at = now
    connection.last_successful_sync_at = now
    connection.updated_at = now
    connection.save(update_fields=["last_synced_at", "last_successful_sync_at", "updated_at"])

    m.IntegrationSyncLog.objects.create(
        integration_connection=connection,
        sync_type="WEBHOOK",
        status="COMPLETED",
        records_received=1,
        records_processed=1,
        records_succeeded=1,
        started_at=now,
        completed_at=now,
        created_at=now,
        entity_type=event_type,
        trigger="WEBHOOK",
    )

    if event_type in ("order.placed", "order.status_changed", "customer.upserted"):
        _refresh_intelligence(business.pk, occurred_at)

    return {
        "status": "created" if created else "updated",
        "event_id": event_id,
        "event_type": event_type,
        "entity_id": entity.pk,
        "connection_id": connection.pk,
    }


# Public names for the native storefront channel (storefront app). The underscored
# names stay for the webhook handlers and their tests.
upsert_customer = _upsert_customer
advance_order_status = _advance_order_status
apply_payment_status = _apply_payment_status
refresh_intelligence = _refresh_intelligence
