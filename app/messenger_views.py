"""
Facebook Messenger API endpoints:
- Outbound reply: POST /api/businesses/<business_id>/conversations/<conversation_id>/messenger/reply/
- OAuth start: GET /api/businesses/<business_id>/integrations/messenger/oauth/start/
- OAuth callback: GET /api/businesses/<business_id>/integrations/messenger/oauth/callback/
- Connect Page: POST /api/businesses/<business_id>/integrations/messenger/connect/
- Disconnect Page: POST /api/businesses/<business_id>/integrations/messenger/disconnect/
- Status: GET /api/businesses/<business_id>/integrations/messenger/status/
"""
import os
import urllib.parse
from django.conf import settings
from django.http import HttpResponseRedirect
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated

from app import models as m
from app.domains.common import DomainError, require, authorize
from app.domain_views import DomainAPIView
from app.services import messenger_service as ms
from app.services.messenger_crypto import generate_oauth_state, verify_oauth_state, encrypt_token, decrypt_token


def _build_messenger_oauth_redirect_uri(request, business_id):
    """Build the OAuth redirect_uri matching the browser-facing origin when proxied."""
    configured = getattr(settings, 'META_OAUTH_REDIRECT_URI', None) or os.environ.get('META_OAUTH_REDIRECT_URI')
    if configured:
        return configured.format(business_id=business_id)

    origin = request.META.get('HTTP_ORIGIN') or ''
    if not origin:
        referer = request.META.get('HTTP_REFERER') or ''
        if referer:
            parsed = urllib.parse.urlsplit(referer)
            if parsed.scheme and parsed.netloc:
                origin = f"{parsed.scheme}://{parsed.netloc}"

    if origin and request.get_host().startswith(('127.0.0.1:', 'localhost:')):
        parsed_origin = urllib.parse.urlsplit(origin)
        if parsed_origin.scheme in ('http', 'https') and parsed_origin.netloc:
            return f"{parsed_origin.scheme}://{parsed_origin.netloc}/api/backend/businesses/{business_id}/integrations/messenger/oauth/callback/"

    return request.build_absolute_uri(
        f"/api/businesses/{business_id}/integrations/messenger/oauth/callback/"
    )


class MessengerReplyView(DomainAPIView):
    """
    Dedicated authenticated Messenger reply action scoped to business and conversation.
    Reuses existing agent write permissions (OWNER, MANAGER, OPERATOR).
    Resolves Page ID, Page Access Token, and recipient PSID server-side.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request, business_id, conversation_id):
        business = self.business(request, business_id, write=True)
        conversation = m.Conversation.objects.filter(
            pk=conversation_id,
            business=business,
        ).first()
        require(conversation is not None, 'NOT_FOUND', 'Conversation not found.')

        text = request.data.get('content') or request.data.get('text') or ''
        text = str(text).strip()
        require(bool(text), 'INVALID_DATA', 'Message text cannot be empty.')

        idempotency_key = (
            request.headers.get('Idempotency-Key')
            or request.data.get('idempotency_key')
            or request.data.get('client_request_id')
        )

        message = ms.send_messenger_reply(
            conversation=conversation,
            text=text,
            user=request.user,
            idempotency_key=idempotency_key,
        )

        return Response({
            'id': message.id,
            'external_message_id': message.external_message_id,
            'direction': message.direction,
            'sender_type': message.sender_type,
            'content': message.content,
            'delivery_status': message.delivery_status,
            'created_at': message.created_at.isoformat() if message.created_at else None,
        }, status=201)


class MessengerStatusView(DomainAPIView):
    """Returns the current Facebook Page connection status for this business."""
    permission_classes = [IsAuthenticated]

    def get(self, request, business_id):
        business = self.business(request, business_id, write=False)
        conns = list(
            m.IntegrationConnection.objects.filter(
                business=business,
                channel='MESSENGER',
                status='CONNECTED',
            ).order_by('id')
        )

        prefix = f"{business.id}:"
        pending_pages = [
            {'id': val['page_id'], 'name': val.get('page_name') or val['page_id']}
            for key, val in (request.session.get('messenger_page_handles') or {}).items()
            if key.startswith(prefix) and val.get('page_id')
        ]

        if not conns:
            return Response({
                'connected': False,
                'status': 'NOT_CONFIGURED',
                'page_id': None,
                'page_name': None,
                'token_health': 'NONE',
                'last_webhook_at': None,
                'missing_publish_scopes': [],
                'pages': [],
                'pending_pages': pending_pages,
            })

        check_perms = request.query_params.get('check_permissions') == '1'
        pages = []
        for conn in conns:
            cfg = conn.config or {}
            token_health = 'VALID' if cfg.get('page_access_token_enc') else 'MISSING_TOKEN'
            missing_publish_scopes = []

            if check_perms and cfg.get('page_access_token_enc'):
                try:
                    from app.services.messenger_crypto import decrypt_token
                    page_token = decrypt_token(cfg['page_access_token_enc'])
                    perm_resp = ms.call_meta_graph_api(
                        endpoint='me/permissions',
                        method='GET',
                        data={},
                        token=page_token,
                    )
                    granted = {
                        p.get('permission')
                        for p in perm_resp.get('data', [])
                        if p.get('status') == 'granted'
                    }
                    for req_scope in ('pages_manage_posts', 'pages_read_engagement'):
                        if req_scope not in granted:
                            missing_publish_scopes.append(req_scope)
                except Exception:
                    token_health = 'CHECK_FAILED'

            if cfg.get('needs_reconnect') or token_health != 'VALID':
                health = 'NEEDS_RECONNECT'
            elif missing_publish_scopes:
                health = 'MISSING_PERMISSION'
            elif not cfg.get('subscribed', True):
                health = 'NEEDS_RECONNECT'
            else:
                health = 'HEALTHY'

            pages.append({
                'id': conn.id,
                'page_id': conn.external_account_id,
                'page_name': cfg.get('page_name') or conn.name,
                'connected_at': cfg.get('connected_at'),
                'last_webhook_at': cfg.get('last_webhook_at'),
                'token_health': token_health,
                'missing_publish_scopes': missing_publish_scopes,
                'subscribed': cfg.get('subscribed', True),
                'subscribed_fields': cfg.get('subscribed_fields', []),
                'last_checked_at': cfg.get('last_checked_at'),
                'last_error': cfg.get('last_error'),
                'needs_reconnect': bool(cfg.get('needs_reconnect', False)),
                'health': health,
            })

        primary = pages[0]
        return Response({
            'connected': True,
            'status': 'CONNECTED',
            'page_id': primary['page_id'],
            'page_name': primary['page_name'],
            'connected_at': primary['connected_at'],
            'last_webhook_at': primary['last_webhook_at'],
            'token_health': primary['token_health'],
            'missing_publish_scopes': primary['missing_publish_scopes'],
            'pages': pages,
        })


class MessengerOAuthStartView(DomainAPIView):
    """
    Initiates Facebook OAuth flow with state verification.
    Requires manager role (OWNER, MANAGER).
    Supports META_OAUTH_CONFIG_ID (Facebook Login for Business) if configured, with classic scopes fallback.
    """
    permission_classes = [IsAuthenticated]

    def get(self, request, business_id):
        business = self.business(request, business_id, manager=True)
        app_id = getattr(settings, 'META_APP_ID', None) or os.environ.get('META_APP_ID')
        require(bool(app_id), 'CONFIGURATION_ERROR', 'META_APP_ID is not configured.')

        # Ensure session exists to bind state
        if not request.session.session_key:
            request.session.save()
        session_key = request.session.session_key

        state = generate_oauth_state(business.id, request.user.id, session_key)

        # Store state in session for strict one-time single-use tracking
        valid_states = request.session.get('messenger_oauth_states', [])
        valid_states.append(state)
        request.session['messenger_oauth_states'] = valid_states[-10:]
        request.session.modified = True

        redirect_uri = _build_messenger_oauth_redirect_uri(request, business_id)

        config_id = getattr(settings, 'META_OAUTH_CONFIG_ID', None) or os.environ.get('META_OAUTH_CONFIG_ID')
        version = ms.get_graph_api_version()

        params = {
            'client_id': app_id,
            'redirect_uri': redirect_uri,
            'state': state,
            'response_type': 'code',
        }
        if config_id:
            # Facebook Login for Business (FLfB) configuration template
            params['config_id'] = config_id
        else:
            # Classic OAuth scopes read from settings/env
            params['scope'] = (
                getattr(settings, 'META_OAUTH_SCOPES', None)
                or os.environ.get('META_OAUTH_SCOPES')
                or 'pages_show_list,pages_messaging,pages_read_engagement,pages_manage_metadata,pages_manage_posts'
            )

        oauth_url = f"https://www.facebook.com/{version}/dialog/oauth?{urllib.parse.urlencode(params)}"
        return Response({
            'oauth_url': oauth_url,
            'state': state,
        })


class MessengerOAuthCallbackView(DomainAPIView):
    """
    Handles OAuth code exchange with Meta Graph API and lists candidate Pages.
    Never returns, logs, or URL-encodes Page Access Tokens.
    Stores Page Access Tokens encrypted in server-side session under opaque selection handles.
    """
    permission_classes = [IsAuthenticated]

    def get(self, request, business_id):
        business = self.business(request, business_id, manager=True)
        state_param = request.query_params.get('state')
        code = request.query_params.get('code')

        require(bool(state_param), 'INVALID_STATE', 'Missing OAuth state parameter.')
        require(bool(code), 'INVALID_CODE', 'Missing OAuth authorization code.')

        session_key = request.session.session_key or ''
        state_data = verify_oauth_state(state_param, session_key)
        require(state_data is not None, 'INVALID_STATE', 'Invalid or expired OAuth state.')
        require(state_data.get('business_id') == business.id, 'FORBIDDEN', 'State does not match workspace.')
        require(state_data.get('user_id') == request.user.id, 'FORBIDDEN', 'State does not match user.')

        # Single-use check: consume state
        valid_states = request.session.get('messenger_oauth_states', [])
        require(state_param in valid_states, 'INVALID_STATE', 'OAuth state has already been used or expired.')
        valid_states.remove(state_param)
        request.session['messenger_oauth_states'] = valid_states
        request.session.modified = True

        app_id = getattr(settings, 'META_APP_ID', None) or os.environ.get('META_APP_ID')
        app_secret = getattr(settings, 'META_APP_SECRET', None) or os.environ.get('META_APP_SECRET')
        require(bool(app_id and app_secret), 'CONFIGURATION_ERROR', 'Meta app credentials missing.')

        redirect_uri = _build_messenger_oauth_redirect_uri(request, business_id)

        # 1. Exchange code for user access token with exact matching parameters
        token_params = {
            'client_id': app_id,
            'client_secret': app_secret,
            'redirect_uri': redirect_uri,
            'code': code,
        }
        token_data = ms.call_meta_graph_api(
            endpoint=f"oauth/access_token?{urllib.parse.urlencode(token_params)}",
            method="GET",
            data=None,
        )
        user_access_token = token_data.get('access_token')
        require(bool(user_access_token), 'OAUTH_FAILED', 'Failed to obtain user access token from Meta.')

        # 2. Fetch user's pages: GET /me/accounts
        pages_data = ms.call_meta_graph_api(
            endpoint="me/accounts",
            method="GET",
            token=user_access_token,
        )

        # 3. Store Page tokens encrypted in server-side session mapped to opaque handles
        page_handles = request.session.get('messenger_page_handles', {})
        pages = []
        for p in pages_data.get('data', []):
            page_id = str(p.get('id', '')).strip()
            page_name = p.get('name', '')
            page_token = p.get('access_token', '')
            if page_id and page_token:
                # Encrypt token before storing in server session
                enc_token = encrypt_token(page_token)
                handle_key = f"{business.id}:{page_id}"
                page_handles[handle_key] = {
                    'page_id': page_id,
                    'page_name': page_name,
                    'token_enc': enc_token,
                }
                pages.append({
                    'id': page_id,
                    'name': page_name,
                    'category': p.get('category'),
                })

        request.session['messenger_page_handles'] = page_handles
        request.session.modified = True

        if (
            'text/html' in request.META.get('HTTP_ACCEPT', '')
            or bool(request.META.get('HTTP_USER_AGENT'))
        ):
            return HttpResponseRedirect(
                f"/business/{business_id}/admin/integrations?messenger_oauth=1"
            )

        return Response({
            'pages': pages,
            'count': len(pages),
        })


class MessengerConnectView(DomainAPIView):
    """
    Connects a chosen Facebook Page for this business workspace.
    Requires manager role (OWNER, MANAGER).
    Resolves Page Access Token server-side via session handle or manual token input.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request, business_id):
        business = self.business(request, business_id, manager=True)
        page_id = str(request.data.get('page_id', '')).strip()
        page_name = str(request.data.get('page_name', '')).strip()
        page_token = str(request.data.get('page_access_token', '')).strip()

        require(bool(page_id), 'INVALID_DATA', 'page_id is required.')

        # Resolve Page token from server-side session handle if not passed explicitly
        if not page_token:
            page_handles = request.session.get('messenger_page_handles', {})
            handle_key = f"{business.id}:{page_id}"
            stored = page_handles.get(handle_key)
            if stored and stored.get('token_enc'):
                page_token = decrypt_token(stored['token_enc'])
                if not page_name and stored.get('page_name'):
                    page_name = stored['page_name']

        require(bool(page_token), 'INVALID_DATA', 'Page Access Token could not be resolved. Please restart OAuth.')

        conn = ms.connect_messenger_page(
            business=business,
            page_id=page_id,
            page_name=page_name,
            page_token=page_token,
            user=request.user,
        )

        return Response({
            'status': 'CONNECTED',
            'page_id': conn.external_account_id,
            'name': conn.name,
            'channel': conn.channel,
        }, status=200)


class MessengerDisconnectView(DomainAPIView):
    """
    Disconnects the active Facebook Page for this business workspace.
    Requires manager role (OWNER, MANAGER).
    """
    permission_classes = [IsAuthenticated]

    def post(self, request, business_id):
        business = self.business(request, business_id, manager=True)
        conn = ms.disconnect_messenger_page(
            business=business,
            user=request.user,
            page_id=request.data.get('page_id'),
            connection_id=request.data.get('connection_id'),
        )

        return Response({
            'status': 'DISCONNECTED',
            'disconnected': conn is not None,
        }, status=200)


class MessengerPlatformWebhookStatusView(APIView):
    """
    Platform-admin-only webhook health & telemetry endpoint.
    Never exposes secrets, verify tokens, signatures, or customer text.
    """
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not (request.user.is_staff or request.user.is_superuser):
            return Response({'detail': 'Platform admin access required.'}, status=403)
        from django.core.cache import cache
        return Response({
            'last_received_at': cache.get('meta_webhook:last_received_at'),
            'signature_failures': int(cache.get('meta_webhook:signature_failures') or 0),
            'total_events': int(cache.get('meta_webhook:total_events') or 0),
        })
