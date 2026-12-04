"""URL routes for the Storefront integration."""

from django.urls import path

from .views import StorefrontStatusView, StorefrontWebhookView

urlpatterns = [
    path("webhook/", StorefrontWebhookView.as_view(), name="storefront-webhook"),
    path("status/", StorefrontStatusView.as_view(), name="storefront-status"),
]
