"""Checkout quote, order placement and customer order history endpoints."""

from __future__ import annotations

import re
from typing import Any

from django.core.validators import validate_email
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.request import Request
from rest_framework.response import Response

from storefront.auth import require_customer
from storefront.errors import StorefrontError
from storefront.models import Order
from storefront.presenters import paginated, present_order, present_order_summary
from storefront.services import checkout
from storefront.services.identity import clear_cart_cookie
from storefront.services.pricing import get_store
from storefront.views import StorefrontAPIView

PHONE_RE = re.compile(r"^\+?[0-9 ()-]{7,20}$")
POSTAL_RE = re.compile(r"^[A-Za-z0-9 -]{3,10}$")
MAX_NOTE_LENGTH = 500


def _fields() -> dict[str, list[str]]:
    return {}


def _add(fields: dict[str, list[str]], key: str, message: str) -> None:
    fields.setdefault(key, []).append(message)


def _string(
    body: dict[str, Any],
    fields: dict[str, list[str]],
    key: str,
    minimum: int,
    maximum: int,
    field_key: str | None = None,
) -> str | None:
    value = body.get(key)
    if not isinstance(value, str) or not minimum <= len(value) <= maximum:
        _add(fields, field_key or key, f"Must be between {minimum} and {maximum} characters.")
        return None
    return value


def _validate_address(address: Any, fields: dict[str, list[str]]) -> dict[str, Any] | None:
    if not isinstance(address, dict):
        _add(fields, "shippingAddress", "This field is required.")
        return None

    result: dict[str, Any] = {}
    for key in ("firstName", "lastName", "line1", "city", "postalCode", "countryCode"):
        prefix = f"shippingAddress.{key}"
        if key == "firstName":
            result[key] = _string(address, fields, key, 1, 60, prefix)
        elif key == "lastName":
            result[key] = _string(address, fields, key, 1, 60, prefix)
        elif key == "line1":
            result[key] = _string(address, fields, key, 3, 120, prefix)
        elif key == "city":
            result[key] = _string(address, fields, key, 2, 60, prefix)
        elif key == "postalCode":
            value = address.get(key)
            if not isinstance(value, str) or not POSTAL_RE.fullmatch(value):
                _add(fields, prefix, "Invalid postal code.")
            else:
                result[key] = value
        else:
            result[key] = _string(address, fields, key, 2, 3, prefix)

    line2 = address.get("line2")
    if line2 is not None:
        if not isinstance(line2, str) or len(line2) > 120:
            _add(fields, "shippingAddress.line2", "Must be at most 120 characters.")
        else:
            result["line2"] = line2
    else:
        result["line2"] = None

    return result


def validate_place_order_body(body: Any) -> dict[str, Any]:
    """Validate the checkout body with the same field paths as the API contract."""
    fields = _fields()
    if not isinstance(body, dict):
        raise StorefrontError(400, "VALIDATION_FAILED", "Validation failed.", {"body": ["Invalid request body."]})

    validated: dict[str, Any] = {"shippingAddress": _validate_address(body.get("shippingAddress"), fields)}

    email = body.get("email")
    if not isinstance(email, str):
        _add(fields, "email", "Enter a valid email address.")
    else:
        try:
            validate_email(email)
            validated["email"] = email
        except DjangoValidationError:
            _add(fields, "email", "Enter a valid email address.")

    phone = body.get("phone")
    if not isinstance(phone, str) or not PHONE_RE.fullmatch(phone):
        _add(fields, "phone", "Invalid phone number.")
    else:
        validated["phone"] = phone

    for key in ("shippingMethodId", "paymentMethodId"):
        value = _string(body, fields, key, 1, 200)
        if value is not None:
            validated[key] = value

    note = body.get("note")
    if note is not None:
        if not isinstance(note, str) or len(note) > MAX_NOTE_LENGTH:
            _add(fields, "note", f"Must be at most {MAX_NOTE_LENGTH} characters.")
        else:
            validated["note"] = note
    else:
        validated["note"] = None

    expected_total = body.get("expectedTotal")
    if not isinstance(expected_total, dict):
        _add(fields, "expectedTotal", "This field is required.")
    else:
        amount = expected_total.get("amount")
        if not isinstance(amount, int) or isinstance(amount, bool) or amount < 0:
            _add(fields, "expectedTotal.amount", "Must be a whole number ≥ 0.")
        currency = expected_total.get("currency")
        if not isinstance(currency, str) or len(currency) != 3:
            _add(fields, "expectedTotal.currency", "Must be exactly 3 characters.")
        if isinstance(amount, int) and not isinstance(amount, bool) and isinstance(currency, str):
            validated["expectedTotal"] = {"amount": amount, "currency": currency}

    if fields:
        raise StorefrontError(400, "VALIDATION_FAILED", "Validation failed.", fields)
    return validated


class CheckoutQuoteView(StorefrontAPIView):
    def get(self, request: Request) -> Response:
        return Response(checkout.get_quote(request, request.query_params.get("shippingMethodId")))


class CheckoutView(StorefrontAPIView):
    def post(self, request: Request) -> Response:
        idempotency_key = request.headers.get("Idempotency-Key")
        if not idempotency_key or not idempotency_key.strip():
            raise StorefrontError(
                400,
                "IDEMPOTENCY_KEY_REQUIRED",
                "Something went wrong. Please try again.",
            )
        if len(idempotency_key) > 200:
            raise StorefrontError(
                400,
                "VALIDATION_FAILED",
                "Validation failed.",
                {"Idempotency-Key": ["Must be at most 200 characters."]},
            )

        body = validate_place_order_body(request.data)
        result = checkout.place_order(request, body, idempotency_key.strip())
        response = Response(result, status=201)
        clear_cart_cookie(response)
        return response


class OrdersView(StorefrontAPIView):
    def get(self, request: Request) -> Response:
        customer = require_customer(request)
        fields: dict[str, list[str]] = {}

        page_raw = request.query_params.get("page")
        page = 1
        if page_raw is not None:
            if not re.fullmatch(r"\d+", page_raw) or int(page_raw) < 1:
                _add(fields, "page", "Must be an integer ≥ 1.")
            else:
                page = int(page_raw)

        page_size_raw = request.query_params.get("pageSize")
        page_size = 10
        if page_size_raw is not None:
            if not re.fullmatch(r"\d+", page_size_raw) or not 1 <= int(page_size_raw) <= 50:
                _add(fields, "pageSize", "Must be between 1 and 50.")
            else:
                page_size = int(page_size_raw)

        if fields:
            raise StorefrontError(400, "VALIDATION_FAILED", "Validation failed.", fields)

        orders = Order.objects.filter(customer=customer).prefetch_related("lines")
        total_items = orders.count()
        start = (page - 1) * page_size
        items = [
            present_order_summary(order, get_store().currency)
            for order in orders.order_by("-placed_at", "-id")[start : start + page_size]
        ]
        return Response(paginated(items, page, page_size, total_items))


class OrderDetailView(StorefrontAPIView):
    def get(self, request: Request, number: str) -> Response:
        order = (
            Order.objects.filter(number=number).prefetch_related("lines").select_related("customer").first()
        )
        if order is None:
            raise StorefrontError(404, "NOT_FOUND", "Order not found.")

        customer = getattr(getattr(request, "user", None), "customer", None)
        is_owner = customer is not None and order.customer_id == customer.pk
        has_token = checkout.confirmation_token_matches(order, request.query_params.get("token"))
        if not is_owner and not has_token:
            raise StorefrontError(404, "NOT_FOUND", "Order not found.")

        return Response(present_order(order, get_store().currency))
