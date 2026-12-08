"""Store configuration, home content and newsletter endpoints."""

from __future__ import annotations

from rest_framework.response import Response

from storefront.services import content
from storefront.views.base import StorefrontAPIView


class StoreView(StorefrontAPIView):
    public_cacheable = True

    def get(self, request):
        return Response(content.store_payload(self.store))


class HomeView(StorefrontAPIView):
    public_cacheable = True

    def get(self, request):
        return Response(content.home_payload(self.store))


class NewsletterView(StorefrontAPIView):
    def post(self, request):
        return Response(content.subscribe(self.store, request.data), status=202)
