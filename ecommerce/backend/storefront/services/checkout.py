"""Server-side quote calculation and idempotent order placement."""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
from datetime import timedelta
from typing import Any

from django.db import transaction
from django.db.models import F
from django.utils import timezone

from storefront.errors import StorefrontError
from storefront.models import Cart, CheckoutIdempotency, Order, OrderLine, Product, ShippingMethod, Variant
from storefront.presenters import image, money, present_cart, present_order
from storefront.services import cart as cart_service
from storefront.services.pricing import calculate_tax, get_store
from storefront.services.webhooks import (
    enqueue_outbox_event,
    enqueue_products_upserted,
    order_placed_payload,
)


def request_hash(body: dict[str, Any]) -> str:
    canonical = json.dumps(body, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _shipping_method(external_id: str | None):
    store = get_store()
    return store.shipping_methods.filter(external_id=external_id, is_active=True).first()


def build_quote(cart_body: dict[str, Any], shipping_method: ShippingMethod, store: Any) -> dict[str, Any]:
    subtotal = cart_body["subtotal"]["amount"]
    threshold = store.free_shipping_threshold_amount
    free_shipping = bool(
        shipping_method.free_over_threshold and threshold is not None and subtotal >= threshold
    )
    shipping_amount = 0 if free_shipping else shipping_method.price_amount
    tax_amount = calculate_tax(subtotal + shipping_amount, store.tax_rate_bps)
    total_amount = subtotal + shipping_amount + tax_amount
    currency = store.currency
    return {
        "subtotal": money(subtotal, currency),
        "shipping": money(shipping_amount, currency),
        "tax": money(tax_amount, currency),
        "total": money(total_amount, currency),
        "shippingMethodId": shipping_method.external_id,
        "freeShippingApplied": free_shipping,
        "taxRateBps": store.tax_rate_bps,
        "itemCount": cart_body["itemCount"],
    }


def get_quote(request: Any, shipping_method_id: str | None) -> dict[str, Any]:
    cart = cart_service.resolve_cart(request)
    if cart is None or not cart.lines.exists():
        raise StorefrontError(409, "CART_EMPTY", "Your cart is empty.")
    if not shipping_method_id or _shipping_method(shipping_method_id) is None:
        raise StorefrontError(
            422, "SHIPPING_METHOD_UNAVAILABLE", "Please choose another delivery option."
        )
    store = get_store()
    return build_quote(present_cart(cart, store.currency), _shipping_method(shipping_method_id), store)


def _next_order_sequence() -> int:
    sequence = 200
    for number in Order.objects.values_list("number", flat=True):
        match = re.fullmatch(r"AUR-1(\d{5})", number)
        if match:
            sequence = max(sequence, int(match.group(1)) + 1)
    return sequence


def _validate_out_of_stock(cart: Cart) -> None:
    problems = []
    for line in cart.lines.select_related("variant"):
        available = line.variant.available_quantity
        if line.quantity > available:
            problems.append(
                {
                    "lineId": line.public_id,
                    "variantId": line.variant.public_id,
                    "available": available,
                }
            )
    if problems:
        raise StorefrontError(
            409, "OUT_OF_STOCK", "Sorry, this is sold out.", details={"lines": problems}
        )


@transaction.atomic
def place_order(request: Any, body: dict[str, Any], idempotency_key: str) -> dict[str, Any]:
    store = get_store()
    body_hash = request_hash(body)
    stored = CheckoutIdempotency.objects.filter(key=idempotency_key).first()
    if stored is not None:
        if stored.request_hash != body_hash:
            raise StorefrontError(
                409, "IDEMPOTENCY_CONFLICT", "Something went wrong. Please try again."
            )
        return stored.response_body

    country_code = body["shippingAddress"]["countryCode"]
    if not store.countries.filter(code=country_code).exists():
        raise StorefrontError(
            400,
            "VALIDATION_FAILED",
            "Validation failed.",
            {"shippingAddress.countryCode": ["Country is not supported."]},
        )

    cart = cart_service.resolve_cart(request)
    if cart is None or not cart.lines.exists():
        raise StorefrontError(409, "CART_EMPTY", "Your cart is empty.")

    shipping_method = _shipping_method(body["shippingMethodId"])
    if shipping_method is None:
        raise StorefrontError(
            422, "SHIPPING_METHOD_UNAVAILABLE", "Please choose another delivery option."
        )

    payment_method = store.payment_methods.filter(
        external_id=body["paymentMethodId"], enabled=True
    ).first()
    if payment_method is None:
        raise StorefrontError(
            422, "PAYMENT_METHOD_UNAVAILABLE", "Please choose another payment method."
        )

    locked_cart = Cart.objects.select_for_update().get(pk=cart.pk)
    variant_ids = list(locked_cart.lines.values_list("variant_id", flat=True))
    list(Variant.objects.select_for_update().filter(pk__in=variant_ids))
    _validate_out_of_stock(locked_cart)

    cart_body = present_cart(locked_cart, store.currency)
    quote = build_quote(cart_body, shipping_method, store)
    if (
        body["expectedTotal"]["amount"] != quote["total"]["amount"]
        or body["expectedTotal"]["currency"] != quote["total"]["currency"]
    ):
        raise StorefrontError(
            409,
            "PRICE_CHANGED",
            "Prices changed since you started checkout. Please review the new total.",
            details={"quote": quote},
        )

    sequence = _next_order_sequence()
    confirmation_token = f"tok_{secrets.token_hex(12)}"
    customer = getattr(getattr(request, "user", None), "customer", None)
    address = dict(body["shippingAddress"])
    address["line2"] = address.get("line2") or None

    order = Order.objects.create(
        public_id=f"ord_{sequence:04d}",
        number=f"AUR-1{sequence:05d}",
        customer=customer,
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
        status=Order.STATUS_PLACED,
        payment_status=Order.PAYMENT_PENDING,
        placed_at=timezone.now(),
        subtotal_amount=quote["subtotal"]["amount"],
        shipping_amount=quote["shipping"]["amount"],
        tax_amount=quote["tax"]["amount"],
        total_amount=quote["total"]["amount"],
        currency=store.currency,
    )

    affected_product_ids: set[int] = set()
    for index, line in enumerate(
        locked_cart.lines.select_related("variant__product").prefetch_related("variant__product__images")
    ):
        variant = line.variant
        product = variant.product
        affected_product_ids.add(product.pk)
        OrderLine.objects.create(
            public_id=f"oline_{sequence}_{index + 1}",
            order=order,
            product_slug=product.slug,
            product_name=product.name,
            variant_title=variant.title,
            sku=variant.sku,
            image=image(product.images.first()),
            unit_price_amount=variant.price_amount,
            quantity=line.quantity,
            line_total_amount=variant.price_amount * line.quantity,
            position=index,
        )
        Variant.objects.filter(pk=variant.pk).update(
            available_quantity=F("available_quantity") - line.quantity
        )

    if affected_product_ids:
        Product.objects.filter(pk__in=affected_product_ids).update(updated_at=order.placed_at)

    locked_cart.delete()
    response_body = {"order": present_order(order, store.currency), "confirmationToken": confirmation_token}
    CheckoutIdempotency.objects.create(
        key=idempotency_key,
        request_hash=body_hash,
        response_body=response_body,
        status=201,
        order=order,
        expires_at=timezone.now() + timedelta(hours=24),
    )
    enqueue_outbox_event(
        event_type="order.placed",
        aggregate_type="order",
        aggregate_id=order.public_id,
        data=order_placed_payload(order),
        occurred_at=order.placed_at,
    )
    enqueue_products_upserted(affected_product_ids, occurred_at=order.placed_at)
    return response_body


def confirmation_token_matches(order: Order, token: str | None) -> bool:
    if not token:
        return False
    candidate = hashlib.sha256(token.encode("utf-8")).hexdigest()
    return hmac.compare_digest(candidate, order.confirmation_token_hash)
