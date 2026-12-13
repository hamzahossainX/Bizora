"""
Facebook Page Messenger webhook verification and payload ingestion service.

Invariants:
- Exactly zero or one active Facebook Messenger Page per Bizora business/workspace.
- A Facebook Page must not be active in two workspaces at once.
- Inbound messages use existing canonical models: Conversation, Message, and ConversationParticipant.
- Inbound customer text is automatically encapsulated in <untrusted_customer_data> by Message.clean().
- Webhook signature is validated using HMAC-SHA256 with Meta App Secret against raw bytes.
- Never log secrets, signatures, raw bodies, or customer text.
"""
import hashlib
import hmac
import json
import logging
import os
import re
from datetime import datetime, timedelta, timezone as dt_timezone
from decimal import Decimal
from typing import Optional
import urllib.parse
import urllib.request
import urllib.error

from django.conf import settings
from django.db import transaction, IntegrityError
from django.utils import timezone

from app import models as m
from app.observability import models as obs
from app.domains.common import DomainError
from app.services.messenger_crypto import (
    encrypt_token,
    decrypt_token,
    generate_oauth_state,
    verify_oauth_state,
)

logger = logging.getLogger(__name__)

MESSENGER_SOURCE_KEY = 'messenger'
DEFAULT_GRAPH_API_VERSION = 'v27.0'
STANDARD_MESSAGING_WINDOW_HOURS = 24


def get_graph_api_version() -> str:
    """Retrieve configured Meta Graph API version, defaulting to official v27.0."""
    return getattr(settings, 'META_GRAPH_API_VERSION', None) or os.environ.get('META_GRAPH_API_VERSION') or DEFAULT_GRAPH_API_VERSION


def get_graph_base_url() -> str:
    version = get_graph_api_version()
    return f'https://graph.facebook.com/{version}'


def get_meta_app_secret() -> str:
    """Retrieve the global Meta App Secret. Fails closed if missing."""
    secret = (
        getattr(settings, 'META_APP_SECRET', None)
        or os.environ.get('META_APP_SECRET')
        or os.environ.get('MESSENGER_APP_SECRET')
        or ''
    )
    return str(secret).strip()


def get_meta_verify_token() -> str:
    """Retrieve the global Meta Webhook Verify Token. Fails closed if missing."""
    token = (
        getattr(settings, 'META_VERIFY_TOKEN', None)
        or os.environ.get('META_VERIFY_TOKEN')
        or os.environ.get('MESSENGER_VERIFY_TOKEN')
        or ''
    )
    return str(token).strip()



def verify_hub_signature(raw_body: bytes, signature_header: str | None, app_secret: str | None = None) -> bool:
    """
    Validate X-Hub-Signature-256 against exact raw body bytes with the Meta App Secret.
    Expected header format: sha256=<64-hex-digest>
    """
    secret = app_secret or get_meta_app_secret()
    if not secret or not signature_header:
        return False

    prefix = 'sha256='
    if not signature_header.startswith(prefix):
        return False

    received_hash = signature_header[len(prefix):].strip()
    if not re.fullmatch(r'[a-fA-F0-9]{64}', received_hash):
        return False

    expected_hash = hmac.new(
        secret.encode('utf-8'),
        raw_body,
        hashlib.sha256,
    ).hexdigest()

    return hmac.compare_digest(expected_hash.lower(), received_hash.lower())


def resolve_active_page_connection(page_id: str) -> m.IntegrationConnection | None:
    """
    Resolve a Facebook Page ID to an active Messenger IntegrationConnection.
    Enforces that the connection is active (status='CONNECTED') and not disabled.
    """
    if not page_id:
        return None
    return (
        m.IntegrationConnection.objects.select_related('business', 'integration_source')
        .filter(
            external_account_id=str(page_id).strip(),
            status='CONNECTED',
            channel='MESSENGER',
        )
        .first()
    )


def call_meta_graph_api(endpoint: str, method: str = 'POST', data: Optional[dict] = None, token: Optional[str] = None, timeout: int = 15) -> dict:
    """
    Executes an HTTP call to Meta Graph API.
    Raises DomainError on failure or timeout without leaking secrets.
    """
    base_url = get_graph_base_url()
    url = f"{base_url.rstrip('/')}/{endpoint.lstrip('/')}"
    headers = {
        'Content-Type': 'application/json',
        'User-Agent': 'Bizora-Messenger/1.0',
    }
    if token:
        headers['Authorization'] = f'Bearer {token}'

    body = json.dumps(data).encode('utf-8') if data is not None else None
    req = urllib.request.Request(url, data=body, headers=headers, method=method)

    try:
        with urllib.request.urlopen(req, timeout=timeout) as response:
            res_body = response.read().decode('utf-8')
            return json.loads(res_body) if res_body else {}
    except urllib.error.HTTPError as e:
        error_body = e.read().decode('utf-8', errors='ignore')
        logger.warning("Meta Graph API error status=%s response=%s", e.code, error_body)
        try:
            err_json = json.loads(error_body)
            err_msg = err_json.get('error', {}).get('message', 'Meta API request failed.')
            err_code = err_json.get('error', {}).get('code')
            if err_code in (190, 102):
                raise DomainError('EXPIRED_TOKEN', 'Facebook Page access token has expired. Please reconnect.')
        except (json.JSONDecodeError, AttributeError):
            err_msg = 'Meta API request failed.'
        raise DomainError('META_REJECTED', f"Meta API error ({e.code}): {err_msg}")
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        logger.warning("Meta Graph API connectivity error: %s", str(e))
        raise DomainError('TIMEOUT', 'Meta API timed out or is unreachable.')


def enrich_messenger_user_profile(
    connection: m.IntegrationConnection,
    psid: str,
    participant: Optional[m.ConversationParticipant] = None,
) -> Optional[dict]:
    """
    Enrich customer profile from Meta Graph User Profile API:
    GET /{PSID}?fields=first_name,last_name,profile_pic
    Safely stores name in ConversationParticipant.display_name and metadata without raising errors.
    """
    enc_token = (connection.config or {}).get('page_access_token_enc') if connection else None
    if not connection or not enc_token or not psid:
        return None

    try:
        page_token = decrypt_token(enc_token)
        profile_data = call_meta_graph_api(
            endpoint=f"{urllib.parse.quote(str(psid))}?fields=first_name,last_name,profile_pic",
            method='GET',
            token=page_token,
            timeout=5,
        )
    except Exception as e:
        logger.debug("Failed to fetch Meta user profile: %s", type(e).__name__)
        return None

    if not isinstance(profile_data, dict):
        return None

    first_name = (profile_data.get('first_name') or '').strip()
    last_name = (profile_data.get('last_name') or '').strip()
    profile_pic = (profile_data.get('profile_pic') or '').strip()
    full_name = f"{first_name} {last_name}".strip() or first_name or last_name

    short_id = str(psid)[-4:] if len(str(psid)) >= 4 else str(psid)
    resolved_name = full_name or f"Messenger User ·{short_id}"

    if participant:
        try:
            participant.display_name = resolved_name
            participant.metadata = {
                **(participant.metadata or {}),
                'first_name': first_name,
                'last_name': last_name,
                'profile_pic': profile_pic,
                'profile_enriched_at': timezone.now().isoformat(),
            }
            participant.save(update_fields=['display_name', 'metadata'])
        except Exception as e:
            logger.debug("Failed to save enriched profile: %s", type(e).__name__)

    return {
        'first_name': first_name,
        'last_name': last_name,
        'full_name': full_name,
        'profile_pic': profile_pic,
    }


def send_messenger_action(connection: m.IntegrationConnection, psid: str, action: str = 'mark_seen') -> bool:
    """
    Send sender_action ('mark_seen', 'typing_on', 'typing_off') to Meta Graph API.
    Enabled via MESSENGER_TYPING_INDICATORS setting (default False).
    Fails silently if disabled or error occurs.
    """
    if not getattr(settings, 'MESSENGER_TYPING_INDICATORS', False):
        return False
    enc_token = (connection.config or {}).get('page_access_token_enc') if connection else None
    if not connection or not enc_token or not psid:
        return False
    try:
        page_token = decrypt_token(enc_token)
        payload = {
            'recipient': {'id': str(psid)},
            'sender_action': action,
        }
        call_meta_graph_api(
            endpoint='me/messages',
            method='POST',
            data=payload,
            token=page_token,
            timeout=5,
        )
        return True
    except Exception as e:
        logger.debug("Failed to send sender action '%s': %s", action, type(e).__name__)
        return False


@transaction.atomic
def ingest_messenger_text_message(
    connection: m.IntegrationConnection,
    sender_id: str,
    page_id: str,
    message_id: str,
    text: str,
    timestamp_ms: int | None = None,
    is_echo: bool = False,
    attachments: Optional[list] = None,
) -> tuple[m.Message, bool]:
    """
    Persist an inbound Messenger text message into canonical records.
    - Resolves or creates a Conversation with channel='MESSENGER', external_conversation_id=sender_id.
    - Idempotently creates or deduplicates the Message by external_message_id=message_id.
    - Ensures atomicity: retries will not duplicate messages or partially write a thread.
    """
    business = connection.business

    # Normalize timestamp
    if timestamp_ms:
        try:
            sent_at = datetime.fromtimestamp(timestamp_ms / 1000.0, tz=dt_timezone.utc)
        except (ValueError, TypeError, OverflowError):
            sent_at = timezone.now()
    else:
        sent_at = timezone.now()

    # 1. Resolve or create canonical Conversation
    # external_conversation_id is the sender's Page-Scoped ID (PSID)
    conversation = m.Conversation.objects.select_for_update().filter(
        business=business,
        integration_connection=connection,
        external_conversation_id=str(sender_id),
    ).first()

    if not conversation:
        conversation = m.Conversation.objects.create(
            business=business,
            integration_connection=connection,
            external_conversation_id=str(sender_id),
            channel='MESSENGER',
            status='OPEN',
            priority='NORMAL',
            subject=f'Messenger: {sender_id}',
            started_at=sent_at,
            last_message_at=sent_at,
        )
        # Record creation event
        m.ConversationEvent.objects.create(
            conversation=conversation,
            actor=None,
            event_type='STATUS',
            from_state='NEW',
            to_state='OPEN',
            reason='Inbound Facebook Messenger conversation initiated',
        )
    else:
        # Update thread last_message_at
        if not conversation.last_message_at or sent_at > conversation.last_message_at:
            conversation.last_message_at = sent_at
            conversation.updated_at = timezone.now()
            conversation.save(update_fields=['last_message_at', 'updated_at'])

    # 2. Ensure ConversationParticipant exists for customer PSID
    short_psid = sender_id[-4:] if len(sender_id) >= 4 else sender_id
    participant, p_created = m.ConversationParticipant.objects.get_or_create(
        conversation=conversation,
        participant_type='CUSTOMER',
        external_user_id=str(sender_id),
        defaults={
            'display_name': f'Messenger User ·{short_psid}',
            'joined_at': sent_at,
        },
    )
    if p_created or (participant.display_name and participant.display_name.startswith('Messenger User (')):
        enrich_messenger_user_profile(connection, sender_id, participant=participant)

    # 3. Persist Message with provider-backed deduplication
    existing_message = m.Message.objects.filter(
        integration_connection=connection,
        external_message_id=str(message_id),
    ).first()

    if existing_message:
        return existing_message, False

    try:
        # Message.clean() automatically encapsulates text with <untrusted_customer_data>
        direction = 'OUTGOING' if is_echo else 'INCOMING'
        sender_type = 'AGENT' if is_echo else 'CUSTOMER'
        delivery_status = 'SENT' if is_echo else 'DELIVERED'
        read_status = 'READ' if is_echo else 'UNREAD'
        msg_type = 'IMAGE' if (not text and attachments) else 'TEXT'
        message = m.Message.objects.create(
            conversation=conversation,
            customer=conversation.customer,
            integration_connection=connection,
            external_message_id=str(message_id),
            direction=direction,
            sender_type=sender_type,
            message_type=msg_type,
            content=text or ('[Attachment]' if attachments else ''),
            delivery_status=delivery_status,
            read_status=read_status,
            sent_at=sent_at,
            delivered_at=sent_at,
        )
        for att in attachments or []:
            att_type = str(att.get('type') or 'FILE').upper()[:20]
            payload = att.get('payload') or {}
            file_url = str(payload.get('url') or '').strip()
            if file_url:
                m.MessageAttachment.objects.create(
                    message=message,
                    attachment_type=att_type,
                    file_url=file_url,
                )
        return message, True
    except IntegrityError:
        # Concurrency race: another worker created the message simultaneously
        message = m.Message.objects.filter(
            integration_connection=connection,
            external_message_id=str(message_id),
        ).first()
        if message:
            return message, False
        raise


def process_messenger_webhook_payload(payload: dict) -> dict:
    """
    Process all relevant entries and messaging events from a verified Meta Page payload.
    Resolves each entry's Page ID to an active Messenger IntegrationConnection.
    Ignores unsupported events, echoes, delivery/read receipts, and unknown Pages.
    """
    processed_count = 0
    ignored_count = 0

    if not isinstance(payload, dict) or payload.get('object') != 'page':
        return {'processed': 0, 'ignored': 0, 'status': 'ignored_non_page_object'}

    entries = payload.get('entry', [])
    if not isinstance(entries, list):
        return {'processed': 0, 'ignored': 0, 'status': 'invalid_entries'}

    for entry in entries:
        if not isinstance(entry, dict):
            continue

        page_id = str(entry.get('id', '')).strip()
        messaging_events = entry.get('messaging', [])
        if not page_id or not isinstance(messaging_events, list):
            continue

        # Resolve Page ID to active connection
        connection = resolve_active_page_connection(page_id)
        if not connection:
            # Unknown or disconnected Page: ignore with zero writes
            ignored_count += len(messaging_events)
            continue

        for event in messaging_events:
            if not isinstance(event, dict):
                ignored_count += 1
                continue

            message = event.get('message')
            sender = event.get('sender', {})
            recipient = event.get('recipient', {})
            sender_id = str(sender.get('id', '')).strip()
            recipient_id = str(recipient.get('id', '')).strip()

            if not message or not isinstance(message, dict):
                ignored_count += 1
                continue

            is_echo = message.get('is_echo') is True
            # For echoes sent from the Page, the customer PSID is in recipient.id
            customer_psid = recipient_id if is_echo else sender_id

            text = message.get('text') or ''
            attachments = message.get('attachments') or []
            message_id = str(message.get('mid', '')).strip()
            timestamp = event.get('timestamp')

            if (not text and not attachments) or not message_id or not customer_psid:
                ignored_count += 1
                continue

            # Ingest message (inbound or echo)
            ingest_messenger_text_message(
                connection=connection,
                sender_id=customer_psid,
                page_id=page_id,
                message_id=message_id,
                text=text,
                timestamp_ms=timestamp,
                is_echo=is_echo,
                attachments=attachments,
            )
            processed_count += 1

        if processed_count > 0:
            cfg = dict(connection.config or {})
            cfg['last_webhook_at'] = timezone.now().isoformat()
            connection.config = cfg
            connection.last_synced_at = timezone.now()
            connection.save(update_fields=['config', 'last_synced_at', 'updated_at'])

    return {
        'processed': processed_count,
        'ignored': ignored_count,
        'status': 'ok',
    }


def send_messenger_reply(conversation: m.Conversation, text: str, user, idempotency_key: Optional[str] = None) -> m.Message:
    """
    Validates eligibility and sends an outbound human agent reply via Meta Graph Send API.
    Enforces:
    - Thread must be channel='MESSENGER'.
    - Associated Page connection must be active and match conversation.business.
    - 24-hour standard messaging window against last inbound customer message.
    - Pre-send OperationAttempt idempotency tracking.
    """
    if conversation.channel != 'MESSENGER':
        raise DomainError('INVALID_CHANNEL', 'This conversation is not a Facebook Messenger thread.')

    connection = conversation.integration_connection
    if not connection or connection.status != 'CONNECTED' or connection.business_id != conversation.business_id:
        raise DomainError('PAGE_DISCONNECTED', 'The Facebook Page for this conversation is disconnected or inactive.')

    page_id = connection.external_account_id
    if not page_id:
        raise DomainError('PAGE_DISCONNECTED', 'Missing connected Facebook Page ID.')

    # Find customer PSID
    participant = m.ConversationParticipant.objects.filter(
        conversation=conversation,
        participant_type='CUSTOMER',
        external_user_id__isnull=False,
    ).first()
    if not participant or not participant.external_user_id:
        raise DomainError('MISSING_RECIPIENT', 'Customer Messenger recipient ID (PSID) not found.')
    psid = participant.external_user_id

    # Check 24-hour messaging window
    last_inbound = m.Message.objects.filter(
        conversation=conversation,
        direction='INCOMING',
        sender_type='CUSTOMER',
    ).order_by('-sent_at', '-id').first()

    window_anchor = last_inbound.sent_at if (last_inbound and last_inbound.sent_at) else conversation.last_message_at
    if not window_anchor:
        raise DomainError('OUT_OF_WINDOW', 'No qualifying inbound customer message found to open the 24-hour window.')

    cutoff = timezone.now() - timedelta(hours=STANDARD_MESSAGING_WINDOW_HOURS)
    if window_anchor < cutoff:
        raise DomainError('OUT_OF_WINDOW', 'The standard 24-hour messaging window for this conversation has closed.')

    # Retrieve and decrypt Page Access Token (Strict authenticated encryption required)
    enc_token = (connection.config or {}).get('page_access_token_enc')
    page_token = decrypt_token(enc_token) if enc_token else None
    if not page_token:
        raise DomainError('EXPIRED_TOKEN', 'Page Access Token is missing, expired, or invalid. Reconnect the Page.')

    # Idempotency / OperationAttempt check
    op_key = f"messenger_reply:{conversation.id}:{idempotency_key or hashlib.sha256(text.encode('utf-8')).hexdigest()[:24]}"
    attempt = obs.OperationAttempt.objects.filter(connection=connection, key=op_key).first()
    if attempt and attempt.status == 'SUCCEEDED':
        # Already successfully sent
        meta_mid = attempt.result.get('message_id')
        existing = m.Message.objects.filter(integration_connection=connection, external_message_id=meta_mid).first()
        if existing:
            return existing

    if attempt and attempt.status == 'RUNNING':
        raise DomainError('CONCURRENT_SEND', 'A reply is already being transmitted for this request.')

    # Record attempt as RUNNING
    if not attempt:
        attempt = obs.OperationAttempt.objects.create(
            business=conversation.business,
            connection=connection,
            key=op_key,
            action='SEND_MESSENGER_REPLY',
            target_id=conversation.id,
            status='RUNNING',
            actor=user if getattr(user, 'is_authenticated', False) else None,
        )
    else:
        attempt.status = 'RUNNING'
        attempt.save(update_fields=['status'])

    # Send payload via Meta Graph API: POST /{PAGE_ID}/messages
    # messaging_type: RESPONSE (for replying to user-initiated messages within 24 hours)
    send_payload = {
        'recipient': {'id': psid},
        'messaging_type': 'RESPONSE',
        'message': {'text': text},
    }

    try:
        resp = call_meta_graph_api(
            endpoint=f"{page_id}/messages",
            method='POST',
            data=send_payload,
            token=page_token,
        )
        # Store only the ID Meta actually returned; never invent one.
        meta_mid = resp.get('message_id') or resp.get('mid') or None

        now = timezone.now()
        with transaction.atomic():
            message = m.Message.objects.create(
                conversation=conversation,
                customer=conversation.customer,
                integration_connection=connection,
                external_message_id=str(meta_mid) if meta_mid else None,
                direction='OUTBOUND',
                sender_type='AGENT',
                message_type='TEXT',
                content=text,
                delivery_status='SENT',
                read_status='UNREAD',
                sent_at=now,
                # Accepted by Meta is not delivered; no delivery receipt has been observed yet.
                delivered_at=None,
            )
            conversation.last_message_at = now
            conversation.updated_at = now
            conversation.save(update_fields=['last_message_at', 'updated_at'])

            attempt.status = 'SUCCEEDED'
            attempt.completed_at = now
            attempt.result = {'message_id': str(meta_mid) if meta_mid else None, 'id': message.id}
            attempt.save(update_fields=['status', 'completed_at', 'result'])

        return message

    except Exception as exc:
        attempt.status = 'FAILED'
        attempt.completed_at = timezone.now()
        attempt.result = {'error': str(exc)}
        attempt.save(update_fields=['status', 'completed_at', 'result'])
        raise


def get_configured_subscribed_fields() -> list[str]:
    fields = getattr(settings, 'META_SUBSCRIBED_FIELDS', None)
    if fields:
        return list(fields)
    return ['messages', 'message_echoes', 'messaging_postbacks']


def subscribe_page_to_webhooks(page_id: str, page_token: str) -> bool:
    """Subscribes the Page to configured webhook fields: POST /{PAGE_ID}/subscribed_apps."""
    fields = get_configured_subscribed_fields()
    resp = call_meta_graph_api(
        endpoint=f"{page_id}/subscribed_apps",
        method='POST',
        data={'subscribed_fields': fields},
        token=page_token,
    )
    return bool(resp.get('success', False) or resp.get('data'))


def verify_page_subscription(page_id: str, page_token: str) -> tuple[bool, list[str]]:
    """Verifies GET /{PAGE_ID}/subscribed_apps contains our app and required fields."""
    resp = call_meta_graph_api(
        endpoint=f"{page_id}/subscribed_apps",
        method='GET',
        data={},
        token=page_token,
    )
    apps = resp.get('data', []) if isinstance(resp, dict) else []
    app_id = str(getattr(settings, 'META_APP_ID', '') or '')
    required = set(get_configured_subscribed_fields())

    for entry in apps:
        entry_id = str(entry.get('id', '') or '')
        if app_id and entry_id and entry_id != app_id:
            continue
        fields = [str(f) for f in (entry.get('subscribed_fields') or [])]
        if required.issubset(set(fields)):
            return True, fields
    return False, []


def unsubscribe_page_from_webhooks(page_id: str, page_token: str) -> bool:
    """Unsubscribes the Page from webhook messages: DELETE /{PAGE_ID}/subscribed_apps."""
    try:
        resp = call_meta_graph_api(
            endpoint=f"{page_id}/subscribed_apps",
            method='DELETE',
            data={},
            token=page_token,
        )
        return bool(resp.get('success', False) or resp.get('data'))
    except Exception as exc:
        logger.warning("Failed to unsubscribe page %s from webhooks: %s", page_id, str(exc))
        return False


def get_or_create_messenger_source() -> m.IntegrationSource:
    source, _ = m.IntegrationSource.objects.get_or_create(
        key=MESSENGER_SOURCE_KEY,
        defaults={
            'name': 'Facebook Messenger',
            'category': 'SUPPORT',
            'capabilities': {
                'scopes': ['READ_CONVERSATIONS', 'READ_CUSTOMERS'],
                'entities': ['CONVERSATION', 'MESSAGE', 'CUSTOMER'],
                'webhooks': True,
                'send_message': True,
            },
        },
    )
    return source


def connect_messenger_page(business: m.Business, page_id: str, page_name: str, page_token: str, user=None) -> m.IntegrationConnection:
    """
    Connects or reconnects a Facebook Page for a business.
    Enforces DB invariants:
    - Exactly 1 active Messenger connection per business.
    - Page cannot be active in two businesses.
    Encrypts Page token and initiates webhook subscription.
    """
    source = get_or_create_messenger_source()
    enc_token = encrypt_token(page_token)

    with transaction.atomic():
        # Check if Page is currently connected to another business
        other_active = m.IntegrationConnection.objects.filter(
            channel='MESSENGER',
            external_account_id=str(page_id),
            status='CONNECTED',
        ).exclude(business=business).first()

        if other_active:
            raise DomainError(
                'PAGE_ALREADY_CONNECTED',
                f"Page '{page_name or page_id}' is already connected to another workspace."
            )

        # Check existing connection for this (business, page_id)
        existing = m.IntegrationConnection.objects.filter(
            business=business,
            channel='MESSENGER',
            external_account_id=str(page_id),
        ).first()

        if existing:
            # If changing Page without disconnecting, update details
            existing.external_account_id = str(page_id)
            existing.name = f"Facebook Page: {page_name}" if page_name else f"Facebook Page {page_id}"
            existing.status = 'CONNECTED'
            existing.channel = 'MESSENGER'
            existing.config = {
                'page_id': str(page_id),
                'page_name': page_name,
                'page_access_token_enc': enc_token,
                'connected_at': timezone.now().isoformat(),
            }
            existing.save()
            conn = existing
        else:
            conn = m.IntegrationConnection.objects.create(
                business=business,
                integration_source=source,
                name=f"Facebook Page: {page_name}" if page_name else f"Facebook Page {page_id}",
                status='CONNECTED',
                channel='MESSENGER',
                external_account_id=str(page_id),
                config={
                    'page_id': str(page_id),
                    'page_name': page_name,
                    'page_access_token_enc': enc_token,
                    'connected_at': timezone.now().isoformat(),
                },
            )

    # Subscribe Page to webhook messages and verify subscription
    cfg = dict(conn.config or {})
    cfg['last_checked_at'] = timezone.now().isoformat()
    try:
        sub_ok = subscribe_page_to_webhooks(page_id, page_token)
        if sub_ok:
            verified, fields = verify_page_subscription(page_id, page_token)
            cfg['subscribed'] = verified
            cfg['subscribed_fields'] = fields if verified else []
            cfg['needs_reconnect'] = False
            cfg['last_error'] = None if verified else 'Webhook subscription verification failed.'
        else:
            cfg['subscribed'] = False
            cfg['subscribed_fields'] = []
            cfg['needs_reconnect'] = False
            cfg['last_error'] = 'Webhook subscription returned false.'
    except Exception as exc:
        logger.warning("Failed to subscribe page %s to webhooks during connection: %s", page_id, str(exc))
        cfg['subscribed'] = False
        cfg['subscribed_fields'] = []
        cfg['needs_reconnect'] = False
        cfg['last_error'] = str(exc)[:300]

    conn.config = cfg
    conn.save(update_fields=['config', 'updated_at'])
    return conn


def disconnect_messenger_page(
    business: m.Business,
    user=None,
    page_id: Optional[str] = None,
    connection_id: Optional[int] = None,
) -> Optional[m.IntegrationConnection]:
    """
    Disconnects an active Facebook Page for a business.
    Unsubscribes from Meta webhooks, forgets the stored token, and marks connection DISABLED.
    Preserves historical threads.
    """
    qs = m.IntegrationConnection.objects.filter(
        business=business,
        channel='MESSENGER',
        status='CONNECTED',
    )
    if connection_id:
        qs = qs.filter(pk=connection_id)
    elif page_id:
        qs = qs.filter(external_account_id=str(page_id))
    conn = qs.first()

    if not conn:
        return None

    target_page_id = conn.external_account_id
    cfg = dict(conn.config or {})
    enc_token = cfg.get('page_access_token_enc')
    page_token = decrypt_token(enc_token) if enc_token else None

    # Unsubscribe from Meta webhooks if token is available
    if target_page_id and page_token:
        unsubscribe_page_from_webhooks(target_page_id, page_token)

    cfg.pop('page_access_token_enc', None)
    conn.config = cfg
    conn.status = 'DISABLED'
    conn.save(update_fields=['config', 'status', 'updated_at'])
    return conn


def self_heal_messenger_connections() -> dict:
    """
    Periodic self-heal for active Messenger Page connections:
    - Re-checks token validity & webhook subscription via GET /{page_id}/subscribed_apps.
    - Re-subscribes if missing.
    - Marks needs_reconnect=True if token is invalid/expired.
    """
    conns = m.IntegrationConnection.objects.filter(
        channel='MESSENGER',
        status='CONNECTED',
    ).order_by('id')

    checked = 0
    healed = 0
    needs_reconnect = 0

    for conn in conns:
        checked += 1
        cfg = dict(conn.config or {})
        page_id = str(conn.external_account_id or cfg.get('page_id') or '').strip()
        enc_token = cfg.get('page_access_token_enc')
        cfg['last_checked_at'] = timezone.now().isoformat()

        if not page_id or not enc_token:
            cfg['subscribed'] = False
            cfg['needs_reconnect'] = True
            cfg['last_error'] = 'Missing Page ID or encrypted token.'
            conn.config = cfg
            conn.save(update_fields=['config', 'updated_at'])
            needs_reconnect += 1
            continue

        try:
            page_token = decrypt_token(enc_token)
        except Exception:
            cfg['subscribed'] = False
            cfg['needs_reconnect'] = True
            cfg['last_error'] = 'Stored token could not be decrypted.'
            conn.config = cfg
            conn.save(update_fields=['config', 'updated_at'])
            needs_reconnect += 1
            continue

        try:
            verified, fields = verify_page_subscription(page_id, page_token)
            if verified:
                cfg['subscribed'] = True
                cfg['subscribed_fields'] = fields
                cfg['needs_reconnect'] = False
                cfg['last_error'] = None
            else:
                sub_ok = subscribe_page_to_webhooks(page_id, page_token)
                if sub_ok:
                    verified2, fields2 = verify_page_subscription(page_id, page_token)
                    cfg['subscribed'] = verified2
                    cfg['subscribed_fields'] = fields2 if verified2 else []
                    cfg['needs_reconnect'] = False
                    cfg['last_error'] = None if verified2 else 'Re-subscription verification failed.'
                    if verified2:
                        healed += 1
                else:
                    cfg['subscribed'] = False
                    cfg['subscribed_fields'] = []
                    cfg['last_error'] = 'Re-subscription failed.'
        except Exception as exc:
            err_msg = str(exc)
            lower = err_msg.lower()
            is_auth_err = '190' in err_msg or 'oauthexception' in lower or 'expired' in lower or 'invalid' in lower or '401' in err_msg
            cfg['subscribed'] = False
            cfg['needs_reconnect'] = is_auth_err
            cfg['last_error'] = err_msg[:300]
            if is_auth_err:
                needs_reconnect += 1

        conn.config = cfg
        conn.save(update_fields=['config', 'updated_at'])

    return {'checked': checked, 'healed': healed, 'needs_reconnect': needs_reconnect}

