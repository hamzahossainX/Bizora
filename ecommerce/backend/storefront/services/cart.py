"""Guest and customer cart operations."""

from __future__ import annotations

import secrets
from typing import Any

from django.conf import settings
from django.db import transaction

from storefront.errors import StorefrontError
from storefront.models import Cart, CartLine, Customer, Variant
from storefront.services.pricing import get_store


def _new_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(4)}"


def resolve_cart(request: Any) -> Cart | None:
    customer = getattr(getattr(request, "user", None), "customer", None)
    if customer is not None:
        return (
            Cart.objects.filter(customer=customer)
            .select_related("customer")
            .prefetch_related("lines__variant__product")
            .first()
        )

    cart_id = request.COOKIES.get(settings.STOREFRONT["CART_COOKIE"])
    if not cart_id:
        return None
    return (
        Cart.objects.filter(public_id=cart_id, customer__isnull=True)
        .prefetch_related("lines__variant__product")
        .first()
    )


def _line_for(cart: Cart, line_id: str) -> CartLine:
    line = cart.lines.filter(public_id=line_id).first()
    if line is None:
        raise StorefrontError(404, "LINE_NOT_FOUND", "Your cart was updated.")
    return line


def _check_capacity(variant: Variant, quantity: int, line_id: str | None) -> None:
    store = get_store()
    cap = min(variant.available_quantity, store.max_quantity_per_line)

    if line_id is None and variant.available_quantity == 0:
        raise StorefrontError(
            409,
            "OUT_OF_STOCK",
            "Sorry, this is sold out.",
            details={"lines": [{"lineId": None, "variantId": variant.public_id, "available": 0}]},
        )

    if quantity > variant.available_quantity or quantity > store.max_quantity_per_line:
        raise StorefrontError(
            409,
            "INSUFFICIENT_STOCK",
            f"Only {cap} left — we've updated the quantity.",
            details={"variantId": variant.public_id, "available": cap},
        )


def add_item(request: Any, body: dict[str, Any]) -> tuple[Cart, str | None]:
    store = get_store()
    variant_id = body["variantId"]
    quantity = body["quantity"]

    if quantity > store.max_quantity_per_line:
        raise StorefrontError(
            400,
            "VALIDATION_FAILED",
            "Validation failed.",
            {"quantity": [f"Must be at most {store.max_quantity_per_line}."]},
        )

    variant = Variant.objects.select_related("product").filter(public_id=variant_id).first()
    if variant is None:
        raise StorefrontError(404, "VARIANT_NOT_FOUND", "This option is no longer available.")

    cart = resolve_cart(request)
    existing = cart.lines.filter(variant=variant).first() if cart else None
    existing_quantity = existing.quantity if existing else 0
    _check_capacity(variant, existing_quantity + quantity, None)

    customer = getattr(getattr(request, "user", None), "customer", None)
    new_guest_cart_id: str | None = None
    if cart is None:
        cart = Cart.objects.create(public_id=_new_id("cart"), customer=customer)
        if customer is None:
            new_guest_cart_id = cart.public_id

    if existing is not None:
        existing.quantity = existing_quantity + quantity
        existing.save(update_fields=["quantity", "updated_at"])
    else:
        CartLine.objects.create(
            public_id=_new_id("line"), cart=cart, variant=variant, quantity=quantity
        )

    return cart, new_guest_cart_id


def update_line(request: Any, line_id: str, quantity: int) -> tuple[Cart, None]:
    cart = resolve_cart(request)
    if cart is None:
        raise StorefrontError(404, "LINE_NOT_FOUND", "Your cart was updated.")

    line = _line_for(cart, line_id)
    variant = Variant.objects.select_related("product").filter(pk=line.variant_id).first()
    if variant is None:
        raise StorefrontError(404, "VARIANT_NOT_FOUND", "This option is no longer available.")

    _check_capacity(variant, quantity, line.public_id)
    line.quantity = quantity
    line.save(update_fields=["quantity", "updated_at"])
    return cart, None


def remove_line(request: Any, line_id: str) -> tuple[Cart, None]:
    cart = resolve_cart(request)
    if cart is None:
        raise StorefrontError(404, "LINE_NOT_FOUND", "Your cart was updated.")
    line = _line_for(cart, line_id)
    line.delete()
    return cart, None


@transaction.atomic
def merge_guest_cart(customer: Customer, guest_cart_id: str | None) -> None:
    if not guest_cart_id:
        return
    guest_cart = Cart.objects.filter(public_id=guest_cart_id, customer__isnull=True).first()
    if guest_cart is None:
        return

    max_per_line = get_store().max_quantity_per_line
    customer_cart = Cart.objects.filter(customer=customer).first()

    if customer_cart is None:
        guest_cart.customer = customer
        guest_cart.save(update_fields=["customer", "updated_at"])
        return

    for guest_line in guest_cart.lines.select_related("variant"):
        available = guest_line.variant.available_quantity
        cap = min(available, max_per_line)
        existing = customer_cart.lines.filter(variant=guest_line.variant).first()
        if existing is not None:
            if available > 0:
                existing.quantity = max(1, min(existing.quantity + guest_line.quantity, cap))
                existing.save(update_fields=["quantity", "updated_at"])
            continue

        quantity = min(guest_line.quantity, cap) if available > 0 else min(guest_line.quantity, max_per_line)
        CartLine.objects.create(
            public_id=_new_id("line"),
            cart=customer_cart,
            variant=guest_line.variant,
            quantity=max(1, quantity),
        )
    guest_cart.delete()
