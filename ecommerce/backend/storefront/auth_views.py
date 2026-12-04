"""Customer registration, sign-in, sign-out and session lookup."""

from __future__ import annotations

from django.conf import settings
from django.db import transaction
from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response

from storefront.auth import require_customer
from storefront.presenters import present_customer
from storefront.services import accounts
from storefront.services import cart as cart_service
from storefront.services import identity
from storefront.services.webhooks import customer_upserted_payload, enqueue_outbox_event
from storefront.views import StorefrontAPIView


class RegisterSerializer(serializers.Serializer):
    firstName = serializers.CharField(min_length=1, max_length=60)
    lastName = serializers.CharField(min_length=1, max_length=60)
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(min_length=8, max_length=128)


class SignInSerializer(serializers.Serializer):
    email = serializers.EmailField(required=False)
    username = serializers.CharField(required=False)
    password = serializers.CharField()

    def validate(self, attrs: dict) -> dict:
        if not attrs.get("email") and not attrs.get("username"):
            raise serializers.ValidationError({"email": ["This field is required."]})
        return attrs


class RegisterView(StorefrontAPIView):
    def post(self, request: Request) -> Response:
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            customer = accounts.register(serializer.validated_data)
            enqueue_outbox_event(
                event_type="customer.upserted",
                aggregate_type="customer",
                aggregate_id=customer.public_id,
                data=customer_upserted_payload(customer),
                occurred_at=customer.created_at,
            )
        token = identity.issue_token(customer)
        cart_service.merge_guest_cart(
            customer, request.COOKIES.get(settings.STOREFRONT["CART_COOKIE"])
        )
        response = Response({"customer": present_customer(customer)}, status=201)
        identity.set_session_cookie(response, token)
        identity.clear_cart_cookie(response)
        return response


class SignInView(StorefrontAPIView):
    def post(self, request: Request) -> Response:
        serializer = SignInSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        customer = accounts.sign_in(serializer.validated_data)
        token = identity.issue_token(customer)
        cart_service.merge_guest_cart(customer, request.COOKIES.get(settings.STOREFRONT["CART_COOKIE"]))
        response = Response({"customer": present_customer(customer)})
        identity.set_session_cookie(response, token)
        identity.clear_cart_cookie(response)
        return response


class SignOutView(StorefrontAPIView):
    def post(self, request: Request) -> Response:
        token = identity.token_from_request(request)
        if token:
            identity.revoke_token(token)
        response = Response(status=204)
        identity.clear_session_cookie(response)
        identity.clear_cart_cookie(response)
        return response


class MeView(StorefrontAPIView):
    def get(self, request: Request) -> Response:
        return Response({"customer": present_customer(require_customer(request))})
