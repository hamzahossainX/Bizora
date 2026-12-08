"""Cart endpoints."""

from __future__ import annotations

from rest_framework import serializers
from rest_framework.response import Response

from storefront.presenters import present_cart
from storefront.services import cart as cart_service
from storefront.services.sessions import set_cart_cookie
from storefront.views.base import StorefrontAPIView


class AddItemSerializer(serializers.Serializer):
    variantId = serializers.CharField(max_length=140)
    quantity = serializers.IntegerField(min_value=1)


class UpdateLineSerializer(serializers.Serializer):
    quantity = serializers.IntegerField(min_value=1)


class CartView(StorefrontAPIView):
    def get(self, request):
        return Response(present_cart(cart_service.resolve_cart(self.store, request), self.store))


class CartItemsView(StorefrontAPIView):
    def post(self, request):
        serializer = AddItemSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        cart, new_guest_cart_id = cart_service.add_item(self.store, request, serializer.validated_data)
        response = Response(present_cart(cart, self.store))
        if new_guest_cart_id:
            set_cart_cookie(response, new_guest_cart_id)
        return response


class CartLineView(StorefrontAPIView):
    def patch(self, request, line_id: str):
        serializer = UpdateLineSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        cart = cart_service.update_line(self.store, request, line_id, serializer.validated_data["quantity"])
        return Response(present_cart(cart, self.store))

    def delete(self, request, line_id: str):
        return Response(present_cart(cart_service.remove_line(self.store, request, line_id), self.store))
