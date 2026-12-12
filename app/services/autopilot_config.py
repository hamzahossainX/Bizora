"""
Per-workspace feature toggles, configuration, usage counters, and audit logging.
"""
from __future__ import annotations

from typing import Any

from django.db import transaction
from django.db.models import F
from django.utils import timezone

from app.models import AuditLog, Business, UsageCounter, WorkspaceFeatureConfig

DEFAULT_MODULE_SETTINGS: dict[str, dict[str, Any]] = {
    'inbox': {
        'enabled': True,
        'label': 'Unified Inbox & Messenger',
        'config': {},
    },
    'marketing_drafts': {
        'enabled': True,
        'label': 'AI Marketing Drafts',
        'config': {
            'daily_cap': 10,
            'drafts_per_run': 3,
            'schedule_hour': 9,
            'language': 'bn',
            'tone': 'friendly',
            'brand_primary_color': '#1877F2',
            'brand_bg_color': '#F8FAFC',
            'banned_words': [],
            'scoring_weights': {
                'dead_stock': 0.30,
                'trending': 0.25,
                'inbox_interest': 0.20,
                'margin': 0.15,
                'recency_penalty': 0.10,
            },
        },
    },
    'image_posts': {
        'enabled': True,
        'label': 'Image Post Rendering',
        'config': {
            'daily_cap': 10,
            'cta_text': 'Order Now',
        },
    },
    'video_posts': {
        'enabled': True,
        'label': 'Video Slideshow Rendering',
        'config': {
            'daily_cap': 3,
            'duration_seconds': 10,
        },
    },
    'publishing': {
        'enabled': False,
        'label': 'Facebook Page Publishing',
        'config': {
            'daily_cap': 5,
            'require_approval': True,
        },
    },
    'order_calls': {
        'enabled': False,
        'label': 'Order Confirmation Calls',
        'config': {
            'provider': 'mock',
            'language': 'bn',
            'max_attempts': 2,
            'call_window_hours': '09:00-21:00',
        },
    },
}


def feature_enabled(business: Business, module_key: str) -> bool:
    row = WorkspaceFeatureConfig.objects.filter(business=business, module_key=module_key).first()
    if row is not None:
        return bool(row.enabled)
    return bool(DEFAULT_MODULE_SETTINGS.get(module_key, {}).get('enabled', False))


def get_feature_config(business: Business, module_key: str) -> dict[str, Any]:
    defaults = dict(DEFAULT_MODULE_SETTINGS.get(module_key, {}).get('config', {}))
    row = WorkspaceFeatureConfig.objects.filter(business=business, module_key=module_key).first()
    if row and isinstance(row.config, dict):
        merged = {**defaults, **row.config}
        return merged
    return defaults


def get_all_feature_configs(business: Business) -> list[dict[str, Any]]:
    existing = {
        row.module_key: row
        for row in WorkspaceFeatureConfig.objects.filter(business=business)
    }
    items = []
    for key, meta in DEFAULT_MODULE_SETTINGS.items():
        row = existing.get(key)
        cfg = dict(meta['config'])
        if row and isinstance(row.config, dict):
            cfg.update(row.config)
        items.append({
            'module_key': key,
            'label': meta['label'],
            'enabled': bool(row.enabled) if row is not None else bool(meta['enabled']),
            'config': cfg,
            'updated_at': row.updated_at.isoformat() if row and row.updated_at else None,
        })
    return items


@transaction.atomic
def update_feature_config(
    business: Business,
    module_key: str,
    enabled: bool | None = None,
    config: dict[str, Any] | None = None,
    user=None,
) -> WorkspaceFeatureConfig:
    if module_key not in DEFAULT_MODULE_SETTINGS:
        raise ValueError(f'Unknown module_key: {module_key}')

    meta = DEFAULT_MODULE_SETTINGS[module_key]
    row, _ = WorkspaceFeatureConfig.objects.get_or_create(
        business=business,
        module_key=module_key,
        defaults={
            'enabled': bool(meta['enabled']),
            'config': dict(meta['config']),
            'updated_by': user,
        },
    )
    if enabled is not None:
        row.enabled = bool(enabled)
    if config is not None and isinstance(config, dict):
        merged = dict(row.config or meta['config'])
        merged.update(config)
        row.config = merged
    if user is not None:
        row.updated_by = user
    row.save()

    record_audit(
        business=business,
        actor=user,
        action='feature_config.updated',
        target_type='WorkspaceFeatureConfig',
        target_id=module_key,
        details={'enabled': row.enabled},
    )
    return row


@transaction.atomic
def increment_usage(business: Business, metric: str, amount: int = 1) -> UsageCounter:
    today = timezone.localdate()
    counter, created = UsageCounter.objects.get_or_create(
        business=business,
        date=today,
        metric=metric,
        defaults={'count': amount},
    )
    if not created:
        UsageCounter.objects.filter(pk=counter.pk).update(count=F('count') + amount)
        counter.refresh_from_db()
    return counter


def get_usage_summary(business: Business) -> dict[str, Any]:
    today = timezone.localdate()
    counters = {
        c.metric: c.count
        for c in UsageCounter.objects.filter(business=business, date=today)
    }
    drafts_cap = int(get_feature_config(business, 'marketing_drafts').get('daily_cap', 10))
    images_cap = int(get_feature_config(business, 'image_posts').get('daily_cap', 10))
    videos_cap = int(get_feature_config(business, 'video_posts').get('daily_cap', 3))
    publishes_cap = int(get_feature_config(business, 'publishing').get('daily_cap', 5))
    return {
        'date': today.isoformat(),
        'metrics': {
            'llm_calls': {'used': counters.get('llm_calls', 0), 'cap': drafts_cap},
            'images': {'used': counters.get('images', 0), 'cap': images_cap},
            'videos': {'used': counters.get('videos', 0), 'cap': videos_cap},
            'publishes': {'used': counters.get('publishes', 0), 'cap': publishes_cap},
        },
    }


def record_audit(
    business: Business,
    actor,
    action: str,
    target_type: str = '',
    target_id: str = '',
    details: dict[str, Any] | None = None,
) -> AuditLog:
    return AuditLog.objects.create(
        business=business,
        actor=actor if getattr(actor, 'is_authenticated', False) else None,
        action=action,
        target_type=target_type,
        target_id=str(target_id),
        details=details or {},
    )


def resolve_credential(business: Business, provider: str, env_var_name: str = '') -> str | None:
    """
    Resolution order:
    1. Active WorkspaceCredential for (business, provider)
    2. Platform environment variable default
    3. None (graceful not-configured state)
    """
    import os
    from app.models import WorkspaceCredential
    from app.services.messenger_crypto import decrypt_token

    cred = WorkspaceCredential.objects.filter(
        business=business,
        provider=provider,
        is_active=True,
    ).first()
    if cred and cred.encrypted_value:
        val = decrypt_token(cred.encrypted_value)
        if val:
            return val
    if env_var_name:
        env_val = os.environ.get(env_var_name, '').strip()
        if env_val:
            return env_val
    return None
