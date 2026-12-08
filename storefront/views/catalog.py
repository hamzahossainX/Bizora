"""Public catalog endpoints."""

from __future__ import annotations

from rest_framework.response import Response

from storefront.services import catalog
from storefront.views.base import StorefrontAPIView


class CategoriesView(StorefrontAPIView):
    public_cacheable = True

    def get(self, request):
        return Response(catalog.list_categories_payload(self.store))


class ProductsView(StorefrontAPIView):
    public_cacheable = True

    def get(self, request):
        return Response(catalog.list_products_payload(self.store, request.query_params))


class ProductDetailView(StorefrontAPIView):
    public_cacheable = True

    def get(self, request, slug: str):
        return Response(catalog.get_product_payload(self.store, slug))


class RelatedProductsView(StorefrontAPIView):
    public_cacheable = True

    def get(self, request, slug: str):
        return Response(catalog.get_related_payload(self.store, slug, request.query_params.get("limit")))


class SuggestView(StorefrontAPIView):
    public_cacheable = True

    def get(self, request):
        return Response(catalog.suggest_payload(self.store, request.query_params.get("q")))
