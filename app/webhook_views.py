"""
Meta / Facebook Messenger webhook view endpoints.

Handles:
- GET /api/webhooks/meta/messenger/: Webhook verification with hub.mode, hub.verify_token, and hub.challenge
- POST /api/webhooks/meta/messenger/: Signed event processing with X-Hub-Signature-256 validation
"""
import json
import logging

from django.http import HttpResponse, JsonResponse
from django.utils.decorators import method_decorator
from django.views import View
from django.views.decorators.csrf import csrf_exempt

from app.services.messenger_service import (
    get_meta_verify_token,
    process_messenger_webhook_payload,
    verify_hub_signature,
)

logger = logging.getLogger(__name__)


@method_decorator(csrf_exempt, name='dispatch')
class MetaMessengerWebhookView(View):
    """
    Public webhook receiver for Meta / Facebook Page Messenger.
    """

    def get(self, request, *args, **kwargs):
        """
        Meta Webhook Verification handshake.
        Validates hub.mode == 'subscribe' and hub.verify_token against configured secret,
        then returns hub.challenge as plain text.
        """
        mode = request.GET.get('hub.mode')
        token = request.GET.get('hub.verify_token')
        challenge = request.GET.get('hub.challenge')

        expected_token = get_meta_verify_token()

        if mode == 'subscribe' and token and expected_token and token == expected_token:
            # Return plain text challenge as required by Meta specifications
            return HttpResponse(challenge or '', content_type='text/plain', status=200)

        return HttpResponse('Verification failed.', content_type='text/plain', status=403)

    def post(self, request, *args, **kwargs):
        """
        Inbound webhook notification.
        Validates X-Hub-Signature-256 against raw body before parsing or persisting.
        """
        signature_header = request.headers.get('X-Hub-Signature-256')
        raw_body = request.body

        from django.core.cache import cache
        from django.utils import timezone

        if not verify_hub_signature(raw_body, signature_header):
            cache.set('meta_webhook:signature_failures', int(cache.get('meta_webhook:signature_failures') or 0) + 1, timeout=None)
            return HttpResponse('Invalid signature.', content_type='text/plain', status=401)

        cache.set('meta_webhook:last_received_at', timezone.now().isoformat(), timeout=None)
        cache.set('meta_webhook:total_events', int(cache.get('meta_webhook:total_events') or 0) + 1, timeout=None)

        try:
            payload = json.loads(raw_body.decode('utf-8'))
        except (ValueError, UnicodeDecodeError):
            return JsonResponse({'error': 'Invalid JSON body.'}, status=400)

        if not isinstance(payload, dict):
            return JsonResponse({'error': 'Payload must be a JSON object.'}, status=400)

        # Ingest events from payload
        result = process_messenger_webhook_payload(payload)

        # Return standard 200 OK acknowledging reception
        return HttpResponse('EVENT_RECEIVED', content_type='text/plain', status=200)
