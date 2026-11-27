"""Public store, content and catalog endpoints."""

from __future__ import annotations

from rest_framework.request import Request
from rest_framework.response import Response

from storefront.services import catalog
from storefront.views import StorefrontAPIView


class StoreView(StorefrontAPIView):
    def get(self, request: Request) -> Response:
        return Response(catalog.get_store_payload())


class HomeView(StorefrontAPIView):
    def get(self, request: Request) -> Response:
        return Response(catalog.get_home_payload())


class NewsletterView(StorefrontAPIView):
    def post(self, request: Request) -> Response:
        return Response(catalog.subscribe_payload(request.data), status=202)


class CategoriesView(StorefrontAPIView):
    def get(self, request: Request) -> Response:
        return Response(catalog.list_categories_payload())


class ProductsView(StorefrontAPIView):
    def get(self, request: Request) -> Response:
        return Response(catalog.list_products_payload(request.query_params))


class ProductDetailView(StorefrontAPIView):
    def get(self, request: Request, slug: str) -> Response:
        return Response(catalog.get_product_payload(slug))


class RelatedProductsView(StorefrontAPIView):
    def get(self, request: Request, slug: str) -> Response:
        return Response(catalog.get_related_payload(slug, request.query_params.get("limit")))


class SuggestView(StorefrontAPIView):
    def get(self, request: Request) -> Response:
        return Response(catalog.suggest_payload(request.query_params.get("q")))
