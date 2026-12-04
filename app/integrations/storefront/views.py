"""HTTP views for storefront webhook ingestion and connection status inspection."""

from __future__ import annotations

import hashlib
import json

from django.db import IntegrityError
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app import models as m
from app.domains.common import DomainError
from app.integrations.storefront.sync import ingest_storefront_webhook
from app.integrations.storefront.webhooks import (
    StorefrontWebhookError,
    ensure_connected_storefront,
    find_storefront_connection,
    resolve_webhook_secret,
    verify_webhook_signature,
)
from app.observability.access import require_access


@method_decorator(csrf_exempt, name="dispatch")
class StorefrontWebhookView(APIView):
    """
    POST /api/v1/businesses/<business_id>/integrations/storefront/webhook/

    Receives HMAC-SHA256 signed storefront events (order.placed, order.status_changed,
    product.upserted, customer.upserted) and ingests them atomically into Bizora.
    """

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request, business_id: int):
        business = m.Business.objects.filter(pk=business_id).first()
        if business is None:
            return Response({"code": "NOT_FOUND", "detail": "Business not found."}, status=404)

        raw_body = request.body or b""
        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            return Response(
                {"code": "INVALID_JSON", "detail": "Webhook body must be valid UTF-8 JSON."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not isinstance(payload, dict):
            return Response(
                {"code": "INVALID_DATA", "detail": "Webhook payload must be a JSON object."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        source_meta = payload.get("source") if isinstance(payload.get("source"), dict) else {}
        external_account_id = source_meta.get("external_account_id")
        store_name = source_meta.get("store")

        existing_conn = find_storefront_connection(business, external_account_id=external_account_id)
        secret = resolve_webhook_secret(business_id, existing_conn)
        if not secret:
            return Response(
                {"code": "NOT_CONFIGURED", "detail": "Storefront webhook secret is not configured."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        signature = request.headers.get("X-Storefront-Signature-256")
        if not verify_webhook_signature(raw_body, secret=secret, signature_header=signature):
            return Response(
                {"code": "INVALID_SIGNATURE", "detail": "Invalid storefront webhook signature."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        try:
            connection = ensure_connected_storefront(
                business,
                external_account_id=external_account_id,
                store_name=store_name,
            )
            raw_digest = hashlib.sha256(raw_body).hexdigest()
            event_id_header = request.headers.get("X-Storefront-Event-Id")
            result = ingest_storefront_webhook(
                business,
                connection,
                payload,
                raw_digest=raw_digest,
                event_id_header=event_id_header,
            )
        except StorefrontWebhookError as exc:
            return Response({"code": exc.code, "detail": exc.message}, status=exc.http_status)
        except DomainError as exc:
            http_code = (
                409
                if exc.code in ("IDEMPOTENCY_CONFLICT", "STALE_EVENT", "STALE_STATE")
                else 403
                if exc.code == "FORBIDDEN"
                else 400
            )
            return Response({"code": exc.code, "detail": exc.message}, status=http_code)
        except IntegrityError:
            return Response(
                {"code": "CONSTRAINT_CONFLICT", "detail": "Webhook event conflicts with existing state."},
                status=status.HTTP_409_CONFLICT,
            )

        http_status = status.HTTP_201_CREATED if result.get("status") == "created" else status.HTTP_200_OK
        return Response(result, status=http_status)


class StorefrontStatusView(APIView):
    """GET /api/v1/businesses/<business_id>/integrations/storefront/status/"""

    permission_classes = [IsAuthenticated]

    def get(self, request, business_id: int):
        require_access(request.user, business_id)
        business = m.Business.objects.filter(pk=business_id).first()
        if business is None:
            return Response({"code": "NOT_FOUND", "detail": "Business not found."}, status=404)

        connection = find_storefront_connection(business)
        if connection is None:
            return Response(
                {
                    "connected": False,
                    "status": "NOT_CONNECTED",
                    "store_name": None,
                    "last_synced_at": None,
                    "recent_logs": [],
                }
            )

        logs = [
            {
                "id": log.pk,
                "entity_type": log.entity_type,
                "status": log.status,
                "records_processed": log.records_processed,
                "completed_at": log.completed_at,
            }
            for log in m.IntegrationSyncLog.objects.filter(integration_connection=connection)
            .order_by("-completed_at", "-id")[:10]
        ]
        return Response(
            {
                "connected": connection.status == "CONNECTED",
                "status": connection.status,
                "connection_id": connection.pk,
                "store_name": connection.external_account_name or connection.name,
                "external_account_id": connection.external_account_id,
                "last_synced_at": connection.last_synced_at,
                "last_successful_sync_at": connection.last_successful_sync_at,
                "recent_logs": logs,
            }
        )
