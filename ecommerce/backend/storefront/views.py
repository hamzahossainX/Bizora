"""Shared base view for all storefront endpoints."""

from rest_framework.permissions import AllowAny
from rest_framework.views import APIView


class StorefrontAPIView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
