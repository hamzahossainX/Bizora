"""
Marketing Draft quality checks and BackgroundJob handlers.
"""
from __future__ import annotations

from datetime import timedelta
from pathlib import Path
from typing import Any

from django.conf import settings
from django.utils import timezone

from app.models import BackgroundJob, Business, MarketingDraft, Product, ProductImage
from app.services.autopilot_config import feature_enabled, get_feature_config, get_usage_summary
from app.services.marketing_caption import generate_product_caption
from app.services.marketing_render_image import render_marketing_image
from app.services.marketing_scoring import score_products_for_business


def run_quality_checks(business: Business, draft: MarketingDraft) -> dict[str, Any]:
    product = draft.product
    cfg = get_feature_config(business, 'marketing_drafts')
    banned = [str(w).lower() for w in (cfg.get('banned_words') or []) if w]

    failures: list[str] = []
    caption_lower = (draft.caption or '').lower()

    if str(product.name or '').lower() not in caption_lower:
        failures.append('Product name missing from caption.')
    if str(product.price) not in (draft.caption or ''):
        failures.append('Product price missing from caption.')
    if int(getattr(product, 'inventory_quantity', 0) or 0) <= 0:
        failures.append('Product is out of stock.')
    for word in banned:
        if word in caption_lower:
            failures.append(f'Caption contains banned word: {word}')

    if draft.media_file:
        from django.core.files.storage import default_storage
        if not default_storage.exists(draft.media_file) or default_storage.size(draft.media_file) < 2048:
            failures.append('Rendered media file is missing or too small.')
    else:
        failures.append('No media file rendered yet.')

    return {
        'passed': len(failures) == 0,
        'failures': failures,
    }


def run_generate_drafts_job(business: Business, payload: dict[str, Any]) -> dict[str, Any]:
    if not feature_enabled(business, 'marketing_drafts'):
        return {'skipped': True, 'reason': 'marketing_drafts module disabled'}

    cfg = get_feature_config(business, 'marketing_drafts')
    count = int(payload.get('count') or cfg.get('drafts_per_run', 3))
    usage = get_usage_summary(business)['metrics']['llm_calls']
    remaining = max(0, int(usage['cap']) - int(usage['used']))
    count = min(count, remaining) if remaining > 0 else 0
    if count <= 0:
        return {'created': 0, 'reason': 'Daily draft cap reached'}

    product_ids = payload.get('product_ids')
    requested_kinds = payload.get('kinds') or []
    options = payload.get('options') or {}

    if product_ids:
        target_products = list(Product.objects.filter(business=business, pk__in=product_ids, status='ACTIVE'))
        items_to_process = [
            {'product': p, 'score': 100.0, 'reasons': [options.get('note') or 'On-demand product selection'], 'signals': {}}
            for p in target_products
        ]
    else:
        today = timezone.localdate()
        already_today = set(
            MarketingDraft.objects.filter(business=business, created_at__date=today)
            .values_list('product_id', flat=True)
        )
        scored = score_products_for_business(business, limit=count * 3)
        items_to_process = [it for it in scored if it['product'].id not in already_today]

    created_ids: list[int] = []
    video_on = feature_enabled(business, 'video_posts')
    v_usage = get_usage_summary(business)['metrics']['videos']
    v_remaining = max(0, int(v_usage['cap']) - int(v_usage['used']))

    for item in items_to_process:
        if len(created_ids) >= count and not product_ids:
            break
        prod = item['product']
        img_count = ProductImage.objects.filter(product=prod).count()

        if requested_kinds:
            kinds_for_prod = [k for k in requested_kinds if k in ('image', 'video')] or ['image']
        else:
            kinds_for_prod = ['video' if (video_on and v_remaining > 0 and img_count >= 2) else 'image']

        for kind in kinds_for_prod:
            if kind == 'video':
                if not video_on or v_remaining <= 0:
                    continue
                v_remaining -= 1

            cap_res = generate_product_caption(business, prod, item['reasons'])
            draft = MarketingDraft.objects.create(
                business=business,
                product=prod,
                kind=kind,
                status='draft',
                caption=cap_res['caption'],
                brief={'signals': item['signals'], 'options': options},
                score=item['score'],
                reasons=item['reasons'],
                generated_with=cap_res['generated_with'],
            )
            BackgroundJob.objects.create(
                business=business,
                kind='render_media',
                payload={'draft_id': draft.id},
            )
            created_ids.append(draft.id)

    return {'created': len(created_ids), 'draft_ids': created_ids}


def run_render_media_job(business: Business, payload: dict[str, Any]) -> dict[str, Any]:
    draft_id = payload.get('draft_id')
    draft = MarketingDraft.objects.filter(business=business, pk=draft_id).select_related('product').first()
    if not draft:
        return {'skipped': True, 'reason': 'Draft not found'}

    if draft.kind == 'video':
        from app.services.marketing_render_video import render_marketing_video
        rel_path = render_marketing_video(business, draft.product, draft.id)
        draft.media_type = 'video/mp4'
    else:
        rel_path = render_marketing_image(business, draft.product, draft.id)
        draft.media_type = 'image/jpeg'

    draft.media_file = rel_path
    qc = run_quality_checks(business, draft)
    draft.quality_checks = qc
    draft.status = 'draft' if qc['passed'] else 'needs_attention'
    draft.save(update_fields=['media_file', 'media_type', 'quality_checks', 'status', 'updated_at'])
    return {'draft_id': draft.id, 'media_file': rel_path, 'qc_passed': qc['passed']}


def run_publish_draft_job(business: Business, payload: dict[str, Any]) -> dict[str, Any]:
    from app.services.marketing_publisher import publish_marketing_draft
    draft_id = payload.get('draft_id')
    draft = MarketingDraft.objects.filter(business=business, pk=draft_id).first()
    if not draft:
        return {'skipped': True, 'reason': 'Draft not found'}
    return publish_marketing_draft(business, draft)


def enqueue_scheduled_drafts() -> int:
    """Enqueues daily generate_drafts for businesses with marketing_drafts enabled."""
    now = timezone.localtime()
    today = now.date()
    enqueued = 0
    for biz in Business.objects.filter(is_active=True):
        if not feature_enabled(biz, 'marketing_drafts'):
            continue
        cfg = get_feature_config(biz, 'marketing_drafts')
        sched_hour = int(cfg.get('schedule_hour', 9))
        if now.hour < sched_hour:
            continue
        exists_today = BackgroundJob.objects.filter(
            business=biz,
            kind='generate_drafts',
            created_at__date=today,
        ).exists()
        if not exists_today:
            BackgroundJob.objects.create(
                business=biz,
                kind='generate_drafts',
                payload={'count': int(cfg.get('drafts_per_run', 3)), 'scheduled': True},
            )
            enqueued += 1
    return enqueued
