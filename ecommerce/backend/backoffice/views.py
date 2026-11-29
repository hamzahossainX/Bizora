"""Back office API views."""

from __future__ import annotations

from django.conf import settings
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from backoffice.auth import BackofficeAuthentication, require_staff
from backoffice.presenters import present_meta, present_staff
from backoffice.services import session as session_service


class BackofficeAPIView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = [BackofficeAuthentication]


class SignInSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField()


class SignInView(BackofficeAPIView):
    def post(self, request: Request) -> Response:
        serializer = SignInSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        staff, token = session_service.sign_in(
            serializer.validated_data["email"], serializer.validated_data["password"]
        )
        response = Response({"staff": present_staff(staff)})
        session_service.set_session_cookie(response, token)
        return response


class SignOutView(BackofficeAPIView):
    def post(self, request: Request) -> Response:
        token = request.COOKIES.get(settings.BACKOFFICE["SESSION_COOKIE"])
        session_service.sign_out(token)
        response = Response(status=204)
        session_service.clear_session_cookie(response)
        return response


class MeView(BackofficeAPIView):
    def get(self, request: Request) -> Response:
        return Response({"staff": present_staff(require_staff(request))})


class MetaView(BackofficeAPIView):
    def get(self, request: Request) -> Response:
        require_staff(request)
        return Response(present_meta())
