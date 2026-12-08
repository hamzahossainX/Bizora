"""Server-side quote and idempotent order placement into canonical Bizora orders.

Lock order (deadlock-free): cart row -> canonical variant rows (ascending id) -> store settings row.
The order is written through ``create_canonical_order``, the same path the legacy webhook uses,
so Bizora sees identical Order / OrderItem / OrderStatusHistory / Payment / timeline records.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import secrets
from datetime import timedelta
from typing import Any

from django.db import transaction
from django.db.models import F
from django.utils import timezone

from app import models as core
from app.integrations.storefront.sync import create_canonical_order, refresh_intelligence
from storefront.auth import current_account
from storefront.errors import StorefrontError
from storefront.models import (
    Cart,
    CheckoutIdempotency,
    ShippingMethod,
    StorefrontOrder,
    StorefrontSettings,
)
from storefront.money import calculate_tax, money
from storefront.presenters import image, present_cart, present_order
from storefront.services import cart as cart_service
from storefront.services import tracking
from storefront.services.catalog_sync import sync_product_inventory
from storefront.services.customers import resolve_customer

IDEMPOTENCY_TTL = timedelta(hours=24)


def request_hash(body: dict[str, Any]) -> str:
    canonical = json.dumps(body, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _shipping_method(store: StorefrontSettings, external_id: str | None) -> ShippingMethod | None:
    if not external_id:
        return None
    return store.shipping_methods.filter(external_id=external_id, is_active=True).first()


def build_quote(cart_body: dict[str, Any], shipping_method: ShippingMethod, store: StorefrontSettings) -> dict[str, Any]:
    subtotal = cart_body["subtotal"]["amount"]
    threshold = store.free_shipping_threshold_amount
    free_shipping = bool(shipping_method.free_over_threshold and threshold is not None and subtotal >= threshold)
    shipping_amount = 0 if free_shipping else shipping_method.price_amount
    tax_amount = calculate_tax(subtotal + shipping_amount, store.tax_rate_bps)
    currency = store.currency
    return {
        "subtotal": money(subtotal, currency),
        "shipping": money(shipping_amount, currency),
        "tax": money(tax_amount, currency),
        "total": money(subtotal + shipping_amount + tax_amount, currency),
        "shippingMethodId": shipping_method.external_id,
        "freeShippingApplied": free_shipping,
        "taxRateBps": store.tax_rate_bps,
        "itemCount": cart_body["itemCount"],
    }


def get_quote(store: StorefrontSettings, request: Any, shipping_method_id: str | None) -> dict[str, Any]:
    cart = cart_service.resolve_cart(store, request)
    if cart is None or not cart.lines.exists():
        raise StorefrontError(409, "CART_EMPTY", "Your cart is empty.")
    method = _shipping_method(store, shipping_method_id)
    if method is None:
        raise StorefrontError(422, "SHIPPING_METHOD_UNAVAILABLE", "Please choose another delivery option.")
    return build_quote(present_cart(cart, store), method, store)


def _validate_stock(cart: Cart) -> None:
    problems = []
    for line in cart.lines.select_related("variant__variant"):
        available = line.variant.available_quantity
        if line.quantity > available:
            problems.append({"lineId": line.public_id, "variantId": line.variant.public_id, "available": available})
    if problems:
        raise StorefrontError(409, "OUT_OF_STOCK", "Sorry, this is sold out.", details={"lines": problems})


def _replay(store: StorefrontSettings, key: str, body_hash: str) -> dict[str, Any] | None:
    stored = CheckoutIdempotency.objects.filter(business_id=store.business_id, key=key).first()
    if stored is None:
        return None
    if stored.request_hash != body_hash:
        raise StorefrontError(409, "IDEMPOTENCY_CONFLICT", "Something went wrong. Please try again.")
    return stored.response_body


@transaction.atomic
def place_order(store: StorefrontSettings, request: Any, body: dict[str, Any], idempotency_key: str) -> dict[str, Any]:
    body_hash = request_hash(body)
    replay = _replay(store, idempotency_key, body_hash)
    if replay is not None:
        return replay

    if not store.countries.filter(code=body["shippingAddress"]["countryCode"]).exists():
        raise StorefrontError(
            400,
            "VALIDATION_FAILED",
            "Validation failed.",
            {"shippingAddress.countryCode": ["Country is not supported."]},
        )

    cart = cart_service.resolve_cart(store, request)
    if cart is None or not cart.lines.exists():
        raise StorefrontError(409, "CART_EMPTY", "Your cart is empty.")

    shipping_method = _shipping_method(store, body["shippingMethodId"])
    if shipping_method is None:
        raise StorefrontError(422, "SHIPPING_METHOD_UNAVAILABLE", "Please choose another delivery option.")
    payment_method = store.payment_methods.filter(external_id=body["paymentMethodId"], enabled=True).first()
    if payment_method is None:
        raise StorefrontError(422, "PAYMENT_METHOD_UNAVAILABLE", "Please choose another payment method.")

    # Lock the cart and the canonical stock rows, then validate against the locked values.
    cart = Cart.objects.select_for_update().get(pk=cart.pk)
    core_variant_ids = sorted(cart.lines.values_list("variant__variant_id", flat=True))
    list(core.ProductVariant.objects.select_for_update().filter(pk__in=core_variant_ids).order_by("id"))
    _validate_stock(cart)

    cart_body = present_cart(cart, store)
    quote = build_quote(cart_body, shipping_method, store)
    expected = body["expectedTotal"]
    if expected["amount"] != quote["total"]["amount"] or expected["currency"] != quote["total"]["currency"]:
        raise StorefrontError(
            409,
            "PRICE_CHANGED",
            "Prices changed since you started checkout. Please review the new total.",
            details={"quote": quote},
        )

    # Allocate the order number; re-check the key now that concurrent duplicates are serialized.
    locked_store = StorefrontSettings.objects.select_for_update().get(pk=store.pk)
    replay = _replay(store, idempotency_key, body_hash)
    if replay is not None:
        return replay
    sequence = locked_store.next_order_sequence
    StorefrontSettings.objects.filter(pk=store.pk).update(next_order_sequence=F("next_order_sequence") + 1)
    number = f"{locked_store.order_number_prefix}-{sequence:06d}"
    public_id = f"ord_{secrets.token_hex(8)}"

    now = timezone.now()
    account = current_account(request)
    address = {**body["shippingAddress"], "line2": body["shippingAddress"].get("line2") or None}
    customer = resolve_customer(
        store,
        email=body["email"],
        phone=body["phone"],
        first_name=address["firstName"],
        last_name=address["lastName"],
        external_id=account.public_id if account else None,
    )
    if account is not None and account.customer_id != customer.id:
        customer = account.customer

    lines = list(
        cart.lines.select_related("variant__variant", "variant__product__product")
        .prefetch_related("variant__product__images")
        .order_by("id")
    )
    by_variant_id = {line.variant.public_id: line.variant for line in lines}
    snapshot_lines = []
    for index, line in enumerate(lines):
        variant = line.variant
        listing = variant.product
        unit = variant.price_amount
        snapshot_lines.append(
            {
                "externalProductId": listing.public_id,
                "productName": listing.name,
                "variantTitle": variant.title,
                "sku": variant.sku,
                "quantity": line.quantity,
                "unitPriceAmount": unit,
                "lineTotalAmount": unit * line.quantity,
                "metadata": {
                    "publicId": f"oline_{sequence}_{index + 1}",
                    "productSlug": listing.slug,
                    "variantId": variant.public_id,
                    "image": image(next(iter(listing.images.all()), None)),
                    "position": index,
                },
            }
        )

    def resolve_line(_business, _connection, line: dict) -> tuple[core.Product, core.ProductVariant]:
        sf_variant = by_variant_id[line["metadata"]["variantId"]]
        return sf_variant.product.product, sf_variant.variant

    order, _ = create_canonical_order(
        store.business,
        store.connection,
        {
            "externalId": public_id,
            "number": number,
            "status": "placed",
            "currency": store.currency,
            "placedAt": now.isoformat(),
            "subtotalAmount": quote["subtotal"]["amount"],
            "shippingAmount": quote["shipping"]["amount"],
            "taxAmount": quote["tax"]["amount"],
            "totalAmount": quote["total"]["amount"],
            "shippingAddress": address,
            "shippingMethodId": shipping_method.external_id,
            "shippingMethodLabel": shipping_method.label,
            "paymentMethodId": payment_method.external_id,
            "paymentMethodLabel": payment_method.label,
            "paymentStatus": "pending",
            "note": body.get("note"),
            "lines": snapshot_lines,
        },
        occurred_at=now,
        resolve_line=resolve_line,
        history_source="STOREFRONT_CHECKOUT",
        customer=customer,
    )

    touched_products = set()
    for line in lines:
        core.ProductVariant.objects.filter(pk=line.variant.variant_id).update(
            inventory_quantity=F("inventory_quantity") - line.quantity, updated_at=now
        )
        touched_products.add(line.variant.product.product)
    for product in touched_products:
        sync_product_inventory(product)

    confirmation_token = f"tok_{secrets.token_hex(16)}"
    sf_order = StorefrontOrder.objects.create(
        business=store.business,
        order=order,
        account=account,
        public_id=public_id,
        number=number,
        confirmation_token_hash=hashlib.sha256(confirmation_token.encode()).hexdigest(),
        email=body["email"],
        phone=body["phone"],
        shipping_address=address,
        shipping_method_id=shipping_method.external_id,
        shipping_method_label=shipping_method.label,
        shipping_method_price_amount=quote["shipping"]["amount"],
        payment_method_id=payment_method.external_id,
        payment_method_label=payment_method.label,
        note=body.get("note") or None,
        placed_at=now,
    )
    cart.delete()

    response_body = {"order": present_order(_load_order(sf_order.pk), store), "confirmationToken": confirmation_token}
    CheckoutIdempotency.objects.create(
        business=store.business,
        key=idempotency_key,
        request_hash=body_hash,
        response_body=response_body,
        status=201,
        order=sf_order,
        expires_at=now + IDEMPOTENCY_TTL,
    )
    tracking.record_safely(
        store,
        request,
        "PURCHASE",
        customer_id=order.customer_id,
        order=order,
        value=order.total_amount,
        properties={"orderNumber": number},
    )
    business_id = store.business_id
    transaction.on_commit(lambda: refresh_intelligence(business_id, now))
    return response_body


def _load_order(pk: int) -> StorefrontOrder:
    return StorefrontOrder.objects.select_related("order").prefetch_related(
        "order__orderitem_set", "order__payment_set"
    ).get(pk=pk)


def orders_for(store: StorefrontSettings, account) -> Any:
    return (
        StorefrontOrder.objects.filter(business_id=store.business_id, account=account)
        .select_related("order")
        .prefetch_related("order__orderitem_set", "order__payment_set")
        .order_by("-placed_at", "-id")
    )


def find_order(store: StorefrontSettings, number: str) -> StorefrontOrder | None:
    return (
        StorefrontOrder.objects.filter(business_id=store.business_id, number=number)
        .select_related("order")
        .prefetch_related("order__orderitem_set", "order__payment_set")
        .first()
    )


def confirmation_token_matches(order: StorefrontOrder, token: str | None) -> bool:
    if not token:
        return False
    candidate = hashlib.sha256(token.encode("utf-8")).hexdigest()
    return hmac.compare_digest(candidate, order.confirmation_token_hash)
