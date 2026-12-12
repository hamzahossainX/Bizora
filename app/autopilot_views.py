"""
API views for per-workspace Brain Settings (feature toggles, config, usage)
and Marketing Autopilot Drafts.
"""
from pathlib import Path

from django.conf import settings
from django.http import FileResponse, Http404
from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from app.domain_views import DomainAPIView
from app.domains.common import related, require
from app.management.commands.run_jobs import run_due_jobs
from app import models as m
from app.models import BackgroundJob, MarketingDraft
from app.services import autopilot_config as ac
from app.services.marketing_caption import generate_product_caption
from app.services.marketing_jobs import run_quality_checks


class FeatureSettingsView(DomainAPIView):
    """GET/PATCH /api/businesses/<id>/settings/features/ (OWNER/MANAGER only)."""
    permission_classes = [IsAuthenticated]

    def get(self, request, business_id):
        business = self.business(request, business_id, manager=True)
        return Response({
            'business_id': business.id,
            'modules': ac.get_all_feature_configs(business),
        })

    def patch(self, request, business_id):
        business = self.business(request, business_id, manager=True)
        module_key = request.data.get('module_key')
        require(
            module_key in ac.DEFAULT_MODULE_SETTINGS,
            'INVALID_DATA',
            f'Invalid module_key: {module_key}',
        )
        enabled = request.data.get('enabled')
        if enabled is not None:
            enabled = bool(enabled)
        config = request.data.get('config')
        if config is not None and not isinstance(config, dict):
            require(False, 'INVALID_DATA', 'config must be a JSON object.')

        row = ac.update_feature_config(
            business=business,
            module_key=module_key,
            enabled=enabled,
            config=config,
            user=request.user,
        )
        return Response({
            'module_key': row.module_key,
            'enabled': row.enabled,
            'config': ac.get_feature_config(business, row.module_key),
            'updated_at': row.updated_at.isoformat() if row.updated_at else None,
        })


class UsageSummaryView(DomainAPIView):
    """GET /api/businesses/<id>/settings/usage/."""
    permission_classes = [IsAuthenticated]

    def get(self, request, business_id):
        business = self.business(request, business_id, write=False)
        return Response(ac.get_usage_summary(business))


def _serialize_draft(draft: MarketingDraft) -> dict:
    return {
        'id': draft.id,
        'business_id': draft.business_id,
        'product_id': draft.product_id,
        'connection_id': draft.connection_id,
        'product_name': draft.product.name if draft.product_id else '',
        'product_price': str(draft.product.price) if draft.product_id else '',
        'kind': draft.kind,
        'status': draft.status,
        'caption': draft.caption,
        'media_file': draft.media_file,
        'media_url': (
            f'/api/businesses/{draft.business_id}/marketing/media/{draft.media_file}'
            if draft.media_file else ''
        ),
        'media_type': draft.media_type,
        'score': draft.score,
        'reasons': draft.reasons or [],
        'quality_checks': draft.quality_checks or {},
        'generated_with': draft.generated_with or {},
        'facebook_post_id': draft.facebook_post_id,
        'error': draft.error,
        'reviewed_at': draft.reviewed_at.isoformat() if draft.reviewed_at else None,
        'published_at': draft.published_at.isoformat() if draft.published_at else None,
        'created_at': draft.created_at.isoformat() if draft.created_at else None,
    }


class MarketingDraftListView(DomainAPIView):
    """GET /api/businesses/<id>/marketing/drafts/."""
    permission_classes = [IsAuthenticated]

    def get(self, request, business_id):
        business = self.business(request, business_id, write=False)
        qs = MarketingDraft.objects.filter(business=business).select_related('product').order_by('-created_at', '-id')
        status_filter = request.query_params.get('status')
        if status_filter and status_filter != 'ALL':
            qs = qs.filter(status=status_filter)
        drafts = list(qs[:50])
        jobs_running = BackgroundJob.objects.filter(
            business=business,
            kind__in=['generate_drafts', 'render_media', 'publish_draft'],
            status__in=['queued', 'running'],
        ).exists()
        return Response({
            'count': len(drafts),
            'jobs_running': jobs_running,
            'results': [_serialize_draft(d) for d in drafts],
        })


class MarketingDraftGenerateView(DomainAPIView):
    """POST /api/businesses/<id>/marketing/drafts/generate/."""
    permission_classes = [IsAuthenticated]

    def post(self, request, business_id):
        business = self.business(request, business_id, manager=True)
        require(
            ac.feature_enabled(business, 'marketing_drafts'),
            'FEATURE_DISABLED',
            'marketing_drafts module is disabled for this workspace.',
        )
        product_ids = request.data.get('product_ids')
        kinds = request.data.get('kinds')
        options = request.data.get('options') or {}
        count = int(request.data.get('count') or (len(product_ids) if isinstance(product_ids, list) and product_ids else 3))
        job = BackgroundJob.objects.create(
            business=business,
            kind='generate_drafts',
            payload={
                'count': max(1, min(count, 10)),
                'product_ids': product_ids if isinstance(product_ids, list) else None,
                'kinds': kinds if isinstance(kinds, list) else None,
                'options': options if isinstance(options, dict) else {},
            },
        )
        run_due_jobs(limit=15)
        return Response({'queued': True, 'job_id': job.id}, status=202)


class MarketingDraftDetailView(DomainAPIView):
    """PATCH /api/businesses/<id>/marketing/drafts/<pk>/."""
    permission_classes = [IsAuthenticated]

    def patch(self, request, business_id, pk):
        business = self.business(request, business_id, manager=True)
        draft = related(MarketingDraft, pk, business)
        action = request.data.get('action')

        if action == 'reject':
            draft.status = 'rejected'
            draft.reviewed_by = request.user
            draft.reviewed_at = timezone.now()
            draft.save(update_fields=['status', 'reviewed_by', 'reviewed_at', 'updated_at'])
            ac.record_audit(business, request.user, 'marketing_draft.rejected', 'MarketingDraft', draft.id)
        elif action == 'regenerate':
            cap_res = generate_product_caption(business, draft.product, draft.reasons or [])
            draft.caption = cap_res['caption']
            draft.generated_with = cap_res['generated_with']
            draft.quality_checks = run_quality_checks(business, draft)
            draft.status = 'draft' if draft.quality_checks.get('passed') else 'needs_attention'
            draft.save(update_fields=['caption', 'generated_with', 'quality_checks', 'status', 'updated_at'])
        elif 'caption' in request.data:
            draft.caption = str(request.data['caption'])
            draft.quality_checks = run_quality_checks(business, draft)
            if draft.status in ('draft', 'needs_attention'):
                draft.status = 'draft' if draft.quality_checks.get('passed') else 'needs_attention'
            draft.save(update_fields=['caption', 'quality_checks', 'status', 'updated_at'])

        return Response(_serialize_draft(draft))


class MarketingDraftApproveView(DomainAPIView):
    """POST /api/businesses/<id>/marketing/drafts/<pk>/approve/."""
    permission_classes = [IsAuthenticated]

    def post(self, request, business_id, pk):
        business = self.business(request, business_id, manager=True)
        require(
            ac.feature_enabled(business, 'publishing'),
            'FEATURE_DISABLED',
            'Page publishing is turned OFF in Brain Settings.',
        )
        draft = related(MarketingDraft, pk, business)
        override = bool(request.data.get('override'))
        if draft.status == 'needs_attention' and not override:
            require(False, 'NEEDS_ATTENTION', 'Draft has quality warnings. Confirm override to publish.')
        require(
            draft.status in ('draft', 'needs_attention', 'failed'),
            'INVALID_STATE',
            f'Cannot approve draft in status {draft.status}.',
        )
        connection_id = request.data.get('connection_id')
        if connection_id:
            from app.models import IntegrationConnection
            conn = IntegrationConnection.objects.filter(
                pk=connection_id,
                business=business,
                channel='MESSENGER',
                status='CONNECTED',
            ).first()
            require(conn is not None, 'INVALID_DATA', 'Target Facebook Page connection not found.')
            draft.connection = conn
        draft.status = 'approved'
        draft.reviewed_by = request.user
        draft.reviewed_at = timezone.now()
        draft.save(update_fields=['connection', 'status', 'reviewed_by', 'reviewed_at', 'updated_at'])

        job = BackgroundJob.objects.create(
            business=business,
            kind='publish_draft',
            payload={'draft_id': draft.id},
        )
        ac.record_audit(business, request.user, 'marketing_draft.approved', 'MarketingDraft', draft.id)
        return Response({'approved': True, 'job_id': job.id, 'draft': _serialize_draft(draft)}, status=202)


class MarketingMediaView(DomainAPIView):
    """GET /api/businesses/<id>/marketing/media/<path:rel_path>."""
    permission_classes = [IsAuthenticated]

    def get(self, request, business_id, rel_path):
        from django.core.files.storage import default_storage
        business = self.business(request, business_id, write=False)
        expected_prefix = f'marketing/{business.id}/'
        if not rel_path.startswith(expected_prefix) or '..' in rel_path:
            raise Http404('Media not found.')
        if not default_storage.exists(rel_path):
            raise Http404('Media not found.')
        return FileResponse(default_storage.open(rel_path, 'rb'))


class WorkspaceCredentialView(DomainAPIView):
    """GET / PUT / DELETE /api/businesses/<id>/settings/credentials/ (OWNER only)."""
    permission_classes = [IsAuthenticated]

    def _require_owner(self, request, business_id):
        business = self.business(request, business_id, manager=True)
        membership = m.BusinessMembership.objects.filter(
            business=business, user=request.user, is_active=True
        ).first()
        require(membership and membership.role == 'OWNER', 'FORBIDDEN', 'Only workspace OWNER can manage credentials.')
        return business

    def get(self, request, business_id):
        business = self._require_owner(request, business_id)
        creds = {
            c.provider: c
            for c in m.WorkspaceCredential.objects.filter(business=business, is_active=True)
        }
        items = []
        for provider, label in m.WorkspaceCredential.PROVIDER_CHOICES:
            c = creds.get(provider)
            env_key = 'GROQ_API_KEY' if provider == 'groq' else 'CLOUDINARY_API_KEY'
            has_env = bool(ac.resolve_credential(business, provider, env_key))
            items.append({
                'provider': provider,
                'label': label,
                'configured': bool(c),
                'using_platform_default': (not c) and has_env,
                'last4': c.last4 if c else '',
                'updated_at': c.updated_at.isoformat() if c and c.updated_at else None,
            })
        return Response({'credentials': items})

    def put(self, request, business_id):
        from app.services.messenger_crypto import encrypt_token
        business = self._require_owner(request, business_id)
        provider = str(request.data.get('provider') or '').strip()
        secret_val = str(request.data.get('value') or '').strip()
        valid_providers = {p for p, _ in m.WorkspaceCredential.PROVIDER_CHOICES}
        require(provider in valid_providers, 'INVALID_DATA', f'Unsupported provider: {provider}')
        require(len(secret_val) >= 6, 'INVALID_DATA', 'Credential value is too short.')

        enc = encrypt_token(secret_val)
        last4 = secret_val[-4:]
        cred, _ = m.WorkspaceCredential.objects.update_or_create(
            business=business,
            provider=provider,
            defaults={
                'encrypted_value': enc,
                'last4': last4,
                'is_active': True,
                'created_by': request.user,
            },
        )
        ac.record_audit(business, request.user, 'credential.updated', 'WorkspaceCredential', provider, {'last4': last4})
        return Response({
            'provider': cred.provider,
            'configured': True,
            'last4': cred.last4,
            'updated_at': cred.updated_at.isoformat() if cred.updated_at else None,
        })

    def delete(self, request, business_id):
        business = self._require_owner(request, business_id)
        provider = str(request.data.get('provider') or request.query_params.get('provider') or '').strip()
        m.WorkspaceCredential.objects.filter(business=business, provider=provider).delete()
        ac.record_audit(business, request.user, 'credential.removed', 'WorkspaceCredential', provider)
        return Response({'deleted': True, 'provider': provider})


class WorkspaceCredentialTestView(DomainAPIView):
    """POST /api/businesses/<id>/settings/credentials/test/ (OWNER only)."""
    permission_classes = [IsAuthenticated]

    def post(self, request, business_id):
        business = self.business(request, business_id, manager=True)
        provider = str(request.data.get('provider') or 'groq').strip()
        env_key = 'GROQ_API_KEY' if provider == 'groq' else 'CLOUDINARY_API_KEY'
        val = ac.resolve_credential(business, provider, env_key)
        if not val:
            return Response({'ok': False, 'status': 'not_configured', 'message': f'{provider} is not configured.'})
        return Response({'ok': True, 'status': 'configured', 'last4': val[-4:]})
