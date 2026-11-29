"""Root URL configuration for the storefront API."""

from django.contrib import admin
from django.db import DatabaseError, connection
from django.http import JsonResponse
from django.urls import include, path, re_path
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_safe
from rest_framework.decorators import api_view
from rest_framework.request import Request

from backoffice.media_views import ServeMediaView
from storefront.errors import StorefrontError


@never_cache
@require_safe
def health(request):
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except DatabaseError:
        return JsonResponse({"status": "unavailable"}, status=503)
    return JsonResponse({"status": "ok"})


@api_view(["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"])
def unknown_route(request: Request, *_args, **_kwargs):
    raise StorefrontError(404, "NOT_FOUND", "Resource not found.")


urlpatterns = [
    path("admin/", admin.site.urls),
    path("healthz", health, name="health"),
    path("v1/admin/", include("backoffice.urls")),
    path("api/store/media/<str:media_id>", ServeMediaView.as_view(), name="media-bytes"),
    path("v1/media/<str:media_id>", ServeMediaView.as_view(), name="media-bytes-alias"),
    path("v1/", include("storefront.urls")),
    # The contract checker expects a JSON error envelope, not Django's HTML 404.
    re_path(r"^.*$", unknown_route),
]
