"""Media upload, update, delete and byte-serving endpoints."""

from __future__ import annotations

from django.http import FileResponse
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from backoffice.auth import require_admin
from backoffice.models import Media
from backoffice.presenters import present_media
from backoffice.read_views import MediaListView
from backoffice.services.media_library import compute_media_usage
from backoffice.services.media_uploads import store_upload
from backoffice.views import BackofficeAPIView
from storefront.errors import StorefrontError


class MediaWriteView(MediaListView):
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request: Request) -> Response:
        require_admin(request)
        upload = request.FILES.get("file")
        if upload is None:
            raise StorefrontError(
                400,
                "VALIDATION_FAILED",
                "Validation failed.",
                {"file": ["Choose an image to upload."]},
            )
        alt = request.data.get("alt", "")
        if not isinstance(alt, str):
            alt = ""
        media = store_upload(upload, alt)
        return Response(present_media(media, []), status=201)


class MediaItemView(BackofficeAPIView):
    def patch(self, request: Request, media_id: str) -> Response:
        require_admin(request)
        media = Media.objects.filter(public_id=media_id).first()
        if media is None:
            raise StorefrontError(404, "NOT_FOUND", "Media not found.")
        alt = request.data.get("alt")
        if isinstance(alt, str):
            media.alt = alt
            media.save(update_fields=["alt"])
        return Response(present_media(media, compute_media_usage(media)))

    def delete(self, request: Request, media_id: str) -> Response:
        require_admin(request)
        media = Media.objects.filter(public_id=media_id).first()
        if media is None:
            raise StorefrontError(404, "NOT_FOUND", "Media not found.")
        usage = compute_media_usage(media)
        if usage:
            raise StorefrontError(
                409, "MEDIA_IN_USE", "This image is used by other items.", details={"usage": usage}
            )
        if media.file:
            media.file.delete(save=False)
        media.delete()
        return Response(status=204)


class ServeMediaView(APIView):
    """Publicly serve uploaded media bytes for storefront images."""

    permission_classes = [AllowAny]
    authentication_classes: list = []

    def get(self, request: Request, media_id: str):
        media = Media.objects.filter(public_id=media_id).first()
        if media is None or not media.file or not media.file.storage.exists(media.file.name):
            raise StorefrontError(404, "NOT_FOUND", "Media not found.")
        return FileResponse(media.file.open("rb"), content_type=media.content_type)
