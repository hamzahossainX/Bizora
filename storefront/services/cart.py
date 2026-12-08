"""Guest and customer cart operations (stock is read from canonical variants)."""

from __future__ import annotations

import secrets
from typing import Any

from django.conf import settings
from django.db import transaction

from storefront.auth import current_account
from storefront.errors import StorefrontError
from storefront.models import Cart, CartLine, CustomerAccount, StorefrontSettings, StorefrontVariant


def _new_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(6)}"


def _sellable_variants(store: StorefrontSettings):
    return StorefrontVariant.objects.select_related("variant", "product__product").filter(
        business_id=store.business_id, product__is_published=True, product__product__status="ACTIVE"
    )


def resolve_cart(store: StorefrontSettings, request: Any) -> Cart | None:
    account = current_account(request)
    if account is not None:
        return Cart.objects.filter(business_id=store.business_id, account=account).first()
    cart_id = request.COOKIES.get(settings.STOREFRONT["CART_COOKIE"])
    if not cart_id:
        return None
    return Cart.objects.filter(business_id=store.business_id, public_id=cart_id, account__isnull=True).first()


def find_line(store: StorefrontSettings, request: Any, line_id: str) -> CartLine | None:
    cart = resolve_cart(store, request)
    if cart is None:
        return None
    return cart.lines.select_related("variant").filter(public_id=line_id).first()


def _line_for(cart: Cart, line_id: str) -> CartLine:
    line = cart.lines.filter(public_id=line_id).first()
    if line is None:
        raise StorefrontError(404, "LINE_NOT_FOUND", "Your cart was updated.")
    return line


def _check_capacity(store: StorefrontSettings, variant: StorefrontVariant, quantity: int, is_new_line: bool) -> None:
    available = variant.available_quantity
    cap = min(available, store.max_quantity_per_line)
    if is_new_line and available == 0:
        raise StorefrontError(
            409,
            "OUT_OF_STOCK",
            "Sorry, this is sold out.",
            details={"lines": [{"lineId": None, "variantId": variant.public_id, "available": 0}]},
        )
    if quantity > available or quantity > store.max_quantity_per_line:
        raise StorefrontError(
            409,
            "INSUFFICIENT_STOCK",
            f"Only {cap} left — we've updated the quantity.",
            details={"variantId": variant.public_id, "available": cap},
        )


@transaction.atomic
def add_item(store: StorefrontSettings, request: Any, body: dict[str, Any]) -> tuple[Cart, str | None]:
    quantity = body["quantity"]
    if quantity > store.max_quantity_per_line:
        raise StorefrontError(
            400,
            "VALIDATION_FAILED",
            "Validation failed.",
            {"quantity": [f"Must be at most {store.max_quantity_per_line}."]},
        )

    variant = _sellable_variants(store).filter(public_id=body["variantId"]).first()
    if variant is None:
        raise StorefrontError(404, "VARIANT_NOT_FOUND", "This option is no longer available.")

    cart = resolve_cart(store, request)
    existing = cart.lines.filter(variant=variant).first() if cart else None
    existing_quantity = existing.quantity if existing else 0
    _check_capacity(store, variant, existing_quantity + quantity, is_new_line=existing is None)

    account = current_account(request)
    new_guest_cart_id = None
    if cart is None:
        cart = Cart.objects.create(business_id=store.business_id, public_id=_new_id("cart"), account=account)
        if account is None:
            new_guest_cart_id = cart.public_id

    if existing is not None:
        existing.quantity = existing_quantity + quantity
        existing.save(update_fields=["quantity", "updated_at"])
    else:
        CartLine.objects.create(public_id=_new_id("line"), cart=cart, variant=variant, quantity=quantity)
    cart.save(update_fields=["updated_at"])
    return cart, new_guest_cart_id


@transaction.atomic
def update_line(store: StorefrontSettings, request: Any, line_id: str, quantity: int) -> Cart:
    cart = resolve_cart(store, request)
    if cart is None:
        raise StorefrontError(404, "LINE_NOT_FOUND", "Your cart was updated.")
    line = _line_for(cart, line_id)
    variant = _sellable_variants(store).filter(pk=line.variant_id).first()
    if variant is None:
        raise StorefrontError(404, "VARIANT_NOT_FOUND", "This option is no longer available.")
    _check_capacity(store, variant, quantity, is_new_line=False)
    line.quantity = quantity
    line.save(update_fields=["quantity", "updated_at"])
    cart.save(update_fields=["updated_at"])
    return cart


@transaction.atomic
def remove_line(store: StorefrontSettings, request: Any, line_id: str) -> Cart:
    cart = resolve_cart(store, request)
    if cart is None:
        raise StorefrontError(404, "LINE_NOT_FOUND", "Your cart was updated.")
    _line_for(cart, line_id).delete()
    cart.save(update_fields=["updated_at"])
    return cart


@transaction.atomic
def merge_guest_cart(store: StorefrontSettings, account: CustomerAccount, guest_cart_id: str | None) -> None:
    if not guest_cart_id:
        return
    guest_cart = Cart.objects.filter(
        business_id=store.business_id, public_id=guest_cart_id, account__isnull=True
    ).first()
    if guest_cart is None:
        return

    customer_cart = Cart.objects.filter(business_id=store.business_id, account=account).first()
    if customer_cart is None:
        guest_cart.account = account
        guest_cart.save(update_fields=["account", "updated_at"])
        return

    max_per_line = store.max_quantity_per_line
    for guest_line in guest_cart.lines.select_related("variant__variant"):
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
            public_id=_new_id("line"), cart=customer_cart, variant=guest_line.variant, quantity=max(1, quantity)
        )
    guest_cart.delete()
    customer_cart.save(update_fields=["updated_at"])
