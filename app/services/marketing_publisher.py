"""
Meta Graph API publisher for approved MarketingDrafts (photo and video).
Never logs Page access tokens or secrets.
"""
from __future__ import annotations

import json
import mimetypes
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Any

from django.conf import settings
from django.core.files.storage import default_storage
from django.utils import timezone

from app.domains.common import DomainError
from app.models import Business, IntegrationConnection, MarketingDraft
from app.services.autopilot_config import feature_enabled, increment_usage, record_audit
from app.services.messenger_crypto import decrypt_token
from app.services.messenger_service import get_graph_api_version


def _encode_multipart(fields: dict[str, str], file_field: str, filename: str, file_bytes: bytes, mime_type: str) -> tuple[bytes, str]:
    boundary = f'----BizoraBoundary{uuid.uuid4().hex}'
    parts: list[bytes] = []
    for key, val in fields.items():
        parts.append(f'--{boundary}\r\n'.encode())
        parts.append(f'Content-Disposition: form-data; name="{key}"\r\n\r\n'.encode())
        parts.append(str(val).encode('utf-8'))
        parts.append(b'\r\n')

    parts.append(f'--{boundary}\r\n'.encode())
    parts.append(
        f'Content-Disposition: form-data; name="{file_field}"; filename="{filename}"\r\n'.encode()
    )
    parts.append(f'Content-Type: {mime_type}\r\n\r\n'.encode())
    parts.append(file_bytes)
    parts.append(b'\r\n')
    parts.append(f'--{boundary}--\r\n'.encode())
    return b''.join(parts), f'multipart/form-data; boundary={boundary}'


def publish_marketing_draft(business: Business, draft: MarketingDraft) -> dict[str, Any]:
    if not feature_enabled(business, 'publishing'):
        draft.status = 'failed'
        draft.error = 'Page publishing is turned OFF in Brain Settings.'
        draft.save(update_fields=['status', 'error', 'updated_at'])
        return {'published': False, 'error': draft.error}

    conn = None
    if draft.connection_id:
        conn = IntegrationConnection.objects.filter(
            pk=draft.connection_id,
            business=business,
            channel='MESSENGER',
            status='CONNECTED',
        ).first()
    if not conn:
        conn = IntegrationConnection.objects.filter(
            business=business,
            channel='MESSENGER',
            status='CONNECTED',
        ).order_by('id').first()
    if not conn or not conn.external_account_id:
        draft.status = 'failed'
        draft.error = 'No connected Facebook Page found for this workspace.'
        draft.save(update_fields=['status', 'error', 'updated_at'])
        return {'published': False, 'error': draft.error}

    enc_token = (conn.config or {}).get('page_access_token_enc')
    if not enc_token:
        draft.status = 'failed'
        draft.error = 'Missing encrypted Page access token. Reconnect Facebook Page.'
        draft.save(update_fields=['status', 'error', 'updated_at'])
        return {'published': False, 'error': draft.error}

    page_token = decrypt_token(enc_token)
    if not draft.media_file or not default_storage.exists(draft.media_file):
        draft.status = 'failed'
        draft.error = 'Rendered media file not found.'
        draft.save(update_fields=['status', 'error', 'updated_at'])
        return {'published': False, 'error': draft.error}

    with default_storage.open(draft.media_file, 'rb') as f:
        file_bytes = f.read()
    filename = Path(draft.media_file).name

    draft.status = 'publishing'
    draft.save(update_fields=['status', 'updated_at'])

    version = get_graph_api_version()
    page_id = conn.external_account_id
    if draft.kind == 'video':
        endpoint = f'https://graph.facebook.com/{version}/{page_id}/videos'
        fields = {'description': draft.caption, 'access_token': page_token}
        mime_type = draft.media_type or 'video/mp4'
    else:
        endpoint = f'https://graph.facebook.com/{version}/{page_id}/photos'
        fields = {'caption': draft.caption, 'access_token': page_token}
        mime_type = draft.media_type or mimetypes.guess_type(filename)[0] or 'image/jpeg'

    body, content_type = _encode_multipart(fields, 'source', filename, file_bytes, mime_type)
    req = urllib.request.Request(
        endpoint,
        data=body,
        method='POST',
        headers={'Content-Type': content_type},
    )

    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            payload = json.loads(resp.read().decode('utf-8'))
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode('utf-8', errors='replace')
        err_code = None
        err_msg = f'Meta Graph HTTP {exc.code}'
        try:
            err_json = json.loads(err_body).get('error', {})
            err_code = err_json.get('code')
            err_msg = err_json.get('message') or err_msg
        except Exception:
            pass

        if err_code == 190:
            err_msg = 'Facebook Page token expired or revoked. Reconnect Page.'
        elif err_code in (10, 200):
            err_msg = 'Missing pages_manage_posts permission. Reconnect Page to grant publishing permission.'
        elif err_code in (4, 17, 32) or exc.code >= 500:
            # Transient rate limit or server error: allow BackgroundJob retry
            draft.status = 'approved'
            draft.error = err_msg
            draft.save(update_fields=['status', 'error', 'updated_at'])
            raise DomainError('META_TRANSIENT', err_msg)

        draft.status = 'failed'
        draft.error = err_msg
        draft.save(update_fields=['status', 'error', 'updated_at'])
        return {'published': False, 'error': err_msg}
    except Exception as exc:
        draft.status = 'approved'
        draft.error = str(exc)[:300]
        draft.save(update_fields=['status', 'error', 'updated_at'])
        raise

    post_id = str(payload.get('post_id') or payload.get('id') or '')
    draft.status = 'published'
    draft.facebook_post_id = post_id
    draft.published_at = timezone.now()
    draft.error = ''
    draft.save(update_fields=['status', 'facebook_post_id', 'published_at', 'error', 'updated_at'])

    increment_usage(business, 'publishes', 1)
    record_audit(
        business=business,
        actor=draft.reviewed_by,
        action='marketing_draft.published',
        target_type='MarketingDraft',
        target_id=draft.id,
        details={'facebook_post_id': post_id, 'kind': draft.kind},
    )
    return {'published': True, 'facebook_post_id': post_id}
