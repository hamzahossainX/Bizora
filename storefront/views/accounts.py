"""Customer registration, sign-in, sign-out and session lookup."""

from __future__ import annotations

from django.conf import settings
from rest_framework import serializers
from rest_framework.response import Response

from storefront.auth import require_account
from storefront.presenters import present_customer
from storefront.services import accounts, sessions
from storefront.services import cart as cart_service
from storefront.services import tracking
from storefront.views.base import StorefrontAPIView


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


def _signed_in_response(view, request, account, status: int = 200) -> Response:
    token = sessions.issue_token(account)
    view.after_sign_in(request, account)
    response = Response({"customer": present_customer(account)}, status=status)
    sessions.set_session_cookie(response, token)
    sessions.clear_cart_cookie(response)
    return response


class _AuthView(StorefrontAPIView):
    auth_throttled = True
    tracking_event = "LOGIN"

    def after_sign_in(self, request, account) -> None:
        """Move the guest cart into the account cart and link this browser's visits to the customer."""
        cart_service.merge_guest_cart(
            self.store, account, request.COOKIES.get(settings.STOREFRONT["CART_COOKIE"])
        )
        tracking.record_safely(self.store, request, self.tracking_event, customer_id=account.customer_id)


class RegisterView(_AuthView):
    tracking_event = "SIGNUP"

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        account = accounts.register(self.store, serializer.validated_data)
        return _signed_in_response(self, request, account, status=201)


class SignInView(_AuthView):
    def post(self, request):
        serializer = SignInSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        account = accounts.sign_in(self.store, serializer.validated_data)
        return _signed_in_response(self, request, account)


class SignOutView(StorefrontAPIView):
    def post(self, request):
        token = sessions.token_from_request(request)
        if token:
            sessions.revoke_token(token)
        response = Response(status=204)
        sessions.clear_session_cookie(response)
        sessions.clear_cart_cookie(response)
        return response


class MeView(StorefrontAPIView):
    def get(self, request):
        return Response({"customer": present_customer(require_account(request))})
