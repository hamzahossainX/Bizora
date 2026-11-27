"""Cart endpoints."""

from __future__ import annotations

from rest_framework import serializers
from rest_framework.request import Request
from rest_framework.response import Response

from storefront.presenters import present_cart
from storefront.services import cart as cart_service
from storefront.services.identity import set_cart_cookie
from storefront.services.pricing import get_store
from storefront.views import StorefrontAPIView


class AddItemSerializer(serializers.Serializer):
    variantId = serializers.CharField()
    quantity = serializers.IntegerField(min_value=1)


class UpdateLineSerializer(serializers.Serializer):
    quantity = serializers.IntegerField(min_value=1)


class CartView(StorefrontAPIView):
    def get(self, request: Request) -> Response:
        return Response(present_cart(cart_service.resolve_cart(request), get_store().currency))


class CartItemsView(StorefrontAPIView):
    def post(self, request: Request) -> Response:
        serializer = AddItemSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        active_cart, new_guest_cart_id = cart_service.add_item(request, serializer.validated_data)
        response = Response(present_cart(active_cart, get_store().currency))
        if new_guest_cart_id:
            set_cart_cookie(response, new_guest_cart_id)
        return response


class CartLineView(StorefrontAPIView):
    def patch(self, request: Request, line_id: str) -> Response:
        serializer = UpdateLineSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        active_cart, _ = cart_service.update_line(request, line_id, serializer.validated_data["quantity"])
        return Response(present_cart(active_cart, get_store().currency))

    def delete(self, request: Request, line_id: str) -> Response:
        active_cart, _ = cart_service.remove_line(request, line_id)
        return Response(present_cart(active_cart, get_store().currency))
