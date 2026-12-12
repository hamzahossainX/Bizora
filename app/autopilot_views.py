"""
API views for per-workspace Brain Settings (feature toggles, config, usage).
"""
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from app.domain_views import DomainAPIView
from app.domains.common import require
from app.services import autopilot_config as ac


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
