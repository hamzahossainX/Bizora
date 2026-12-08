"""Live, deterministic status blocks for the Overview and Support projections.

Everything here is read from stored records or process configuration: no provider is called,
no fact, issue or recommendation is created, and AI text is only ever generated on demand by the
dedicated AI endpoints (which keep human review in the loop).
"""

from __future__ import annotations

import os
from datetime import timedelta

from django.db.models import Count, Max, Q, Sum
from django.utils import timezone

from app import models as m

ATTRIBUTION_WINDOW_DAYS = 30
OPEN_ISSUE_STATUSES = ('OPEN', 'ACKNOWLEDGED')
SERIOUS_SEVERITIES = ('HIGH', 'CRITICAL')
# KPIs the overview headline shows, keyed by their stable metric family (version suffix stripped).
HEADLINE_KPIS = (
    'bi.metric.revenue_gross', 'bi.metric.revenue_net', 'bi.metric.sales_average_order_value',
    'bi.metric.sales_total_orders', 'bi.metric.delivery_success_rate', 'bi.metric.website_cart_abandonment_rate',
    'bi.metric.website_conversion_rate', 'bi.metric.customer_repeat_rate',
)
PERIOD_PREFERENCE = {'MONTH': 0, 'ROLLING_30': 1, 'WEEK': 2, 'ROLLING_7': 3, 'DAY': 4}


def _iso(value):
    return value.isoformat() if value else None


def ai_provider_status():
    """Which AI provider the gateway would use; configuration only, never a network call."""
    from app.services.llm_gateway import DEFAULT_GROQ_MODEL, _groq_api_keys

    base = {'owner': 'AI Intelligence', 'mode': 'ON_DEMAND', 'requires_human_approval': True}
    if _groq_api_keys():
        model = os.environ.get('GROQ_MODEL', DEFAULT_GROQ_MODEL).strip() or DEFAULT_GROQ_MODEL
        return {**base, 'status': 'AVAILABLE', 'provider': 'groq', 'model': model}
    if os.environ.get('BIZORA_LLM_URL', '').strip():
        return {**base, 'status': 'AVAILABLE', 'provider': 'gateway', 'model': None}
    return {**base, 'status': 'UNAVAILABLE', 'provider': None, 'model': None,
            'reason': 'No AI provider is configured. Set GROQ_API_KEY (or BIZORA_LLM_URL) on the server.'}


def ai_answers(business):
    status = ai_provider_status()
    return {**status, 'assistant_endpoint': f'businesses/{business.pk}/ai/assistant/query/',
            'grounding': 'Answers use verified business facts only; without facts the assistant says so.'}


def _metric_family(key):
    head, _, tail = key.rpartition('.')
    return head if tail.startswith('v') and tail[1:].isdigit() else key


def latest_kpis(business):
    """The most recent snapshot per headline metric (whole business, no dimension)."""
    snapshots = (m.MetricSnapshot.objects.filter(business=business, metric__business=business, dimension_type__isnull=True)
                 .select_related('metric').order_by('-period_end', '-calculated_at', '-pk'))
    best = {}
    for snap in snapshots[:500]:
        family = _metric_family(snap.metric.key)
        if family not in HEADLINE_KPIS:
            continue
        rank = (PERIOD_PREFERENCE.get(snap.period_type, 9),)
        current = best.get(family)
        if current is None or (snap.period_end > current.period_end) or (
                snap.period_end == current.period_end and rank < (PERIOD_PREFERENCE.get(current.period_type, 9),)):
            best[family] = snap
    results = []
    for family in HEADLINE_KPIS:
        snap = best.get(family)
        if snap is None:
            continue
        results.append({'key': family, 'metric_key': snap.metric.key, 'name': snap.metric.name, 'unit': snap.metric.unit,
                        'value': float(snap.value) if snap.value is not None else None,
                        'currency': (snap.metadata or {}).get('inputs', {}).get('currency') or business.currency,
                        'period_type': snap.period_type, 'period_start': _iso(snap.period_start),
                        'period_end': _iso(snap.period_end), 'calculated_at': _iso(snap.calculated_at)})
    if not results:
        return {'status': 'UNAVAILABLE', 'owner': 'Business Intelligence', 'results': [],
                'reason': 'No metric snapshots are stored yet. Run the intelligence pipeline (run_intelligence).'}
    return {'status': 'AVAILABLE', 'owner': 'Business Intelligence', 'results': results}


def attribution(business, customer_id=None, now=None):
    """Observed sessions, conversions and purchase value per traffic source over a rolling window."""
    now = now or timezone.now()
    since = now - timedelta(days=ATTRIBUTION_WINDOW_DAYS)
    sessions = m.WebsiteSession.objects.filter(business=business, started_at__gte=since, started_at__lte=now)
    if customer_id is not None:
        sessions = sessions.filter(customer_id=customer_id)
    rows = list(sessions.values('traffic_source', 'traffic_medium', 'utm_campaign').annotate(
        sessions=Count('id'), conversions=Count('id', filter=Q(is_converted=True)),
        purchase_value=Sum('websiteevent__event_value', filter=Q(websiteevent__event_type='PURCHASE')),
    ).order_by('-conversions', '-sessions', 'traffic_source'))
    if not rows:
        return {'status': 'UNAVAILABLE', 'owner': 'Business Intelligence',
                'reason': f'No website sessions were recorded in the last {ATTRIBUTION_WINDOW_DAYS} days.'}
    channels = [{'source': r['traffic_source'] or 'unknown', 'medium': r['traffic_medium'] or 'unknown',
                 'campaign': r['utm_campaign'], 'sessions': r['sessions'], 'conversions': r['conversions'],
                 'conversion_rate': round(r['conversions'] / r['sessions'], 4) if r['sessions'] else None,
                 'purchase_value': float(r['purchase_value']) if r['purchase_value'] is not None else 0.0}
                for r in rows[:25]]
    return {'status': 'AVAILABLE', 'owner': 'Business Intelligence', 'model': 'SESSION_SOURCE',
            'window_days': ATTRIBUTION_WINDOW_DAYS, 'currency': business.currency,
            'totals': {'sessions': sum(r['sessions'] for r in rows), 'conversions': sum(r['conversions'] for r in rows)},
            'channels': channels, 'truncated': len(rows) > 25}


def freshness(business, now=None):
    """When each kind of business data was last recorded, plus integration connection sync state."""
    now = now or timezone.now()
    sources = (
        ('orders', m.Order.objects.filter(business=business), 'created_at'),
        ('payments', m.Payment.objects.filter(business=business), 'created_at'),
        ('shipments', m.Shipment.objects.filter(business=business), 'updated_at'),
        ('conversations', m.Conversation.objects.filter(business=business), 'updated_at'),
        ('website_sessions', m.WebsiteSession.objects.filter(business=business), 'started_at'),
        ('metrics', m.MetricSnapshot.objects.filter(business=business), 'calculated_at'),
    )
    domains = []
    for name, queryset, field in sources:
        latest = queryset.aggregate(latest=Max(field))['latest']
        domains.append({'resource': name, 'last_recorded_at': _iso(latest),
                        'age_seconds': int((now - latest).total_seconds()) if latest else None})
    connections = [{'id': c.pk, 'name': c.name or c.integration_source.name, 'source': c.integration_source.key,
                    'status': c.status, 'is_mock': c.is_mock, 'last_synced_at': _iso(c.last_synced_at),
                    'last_successful_sync_at': _iso(c.last_successful_sync_at)}
                   for c in m.IntegrationConnection.objects.filter(business=business).select_related('integration_source').order_by('pk')]
    if not any(d['last_recorded_at'] for d in domains):
        return {'status': 'UNAVAILABLE', 'owner': 'Integration & Data Observability', 'connections': connections,
                'reason': 'No business data has been recorded yet.'}
    return {'status': 'AVAILABLE', 'owner': 'Integration & Data Observability', 'as_of': _iso(now),
            'domains': domains, 'connections': connections}


def business_health(business, now=None):
    """Deterministic roll-up of open issues, support load, delivery state, integrations and AI setup."""
    now = now or timezone.now()
    issues = m.BusinessIssue.objects.filter(business=business, status__in=OPEN_ISSUE_STATUSES)
    issue_counts = {row['severity']: row['n'] for row in issues.values('severity').annotate(n=Count('id'))}
    conversations = m.Conversation.objects.filter(business=business).exclude(status__in=('RESOLVED', 'CLOSED'))
    urgent = conversations.filter(priority='URGENT').count()
    connections = list(m.IntegrationConnection.objects.filter(business=business).values_list('status', flat=True))
    broken = [s for s in connections if s in ('ERROR', 'EXPIRED', 'DISCONNECTED')]
    shipments_open = m.Shipment.objects.filter(business=business).exclude(
        status__in=('DELIVERED', 'RETURNED', 'CANCELLED')).count()
    latest_metric = m.MetricSnapshot.objects.filter(business=business).aggregate(at=Max('calculated_at'))['at']
    ai = ai_provider_status()

    signals = [
        {'key': 'open_issues', 'label': 'Open business issues', 'value': sum(issue_counts.values()),
         'detail': issue_counts, 'level': 'ATTENTION' if any(issue_counts.get(s) for s in SERIOUS_SEVERITIES) else 'OK'},
        {'key': 'open_conversations', 'label': 'Unresolved conversations', 'value': conversations.count(),
         'detail': {'urgent': urgent}, 'level': 'ATTENTION' if urgent else 'OK'},
        {'key': 'open_shipments', 'label': 'Shipments in progress', 'value': shipments_open, 'detail': {}, 'level': 'OK'},
        {'key': 'integrations', 'label': 'Integration connections', 'value': len(connections),
         'detail': {'needs_attention': len(broken)}, 'level': 'ATTENTION' if broken else ('OK' if connections else 'INFO')},
        {'key': 'metrics', 'label': 'Metrics last calculated', 'value': _iso(latest_metric), 'detail': {},
         'level': 'OK' if latest_metric and now - latest_metric <= timedelta(days=1) else 'INFO'},
        {'key': 'ai_provider', 'label': 'AI provider', 'value': ai.get('provider'), 'detail': {'model': ai.get('model')},
         'level': 'OK' if ai['status'] == 'AVAILABLE' else 'INFO'},
    ]
    overall = 'ATTENTION' if any(s['level'] == 'ATTENTION' for s in signals) else 'OK'
    return {'status': 'AVAILABLE', 'owner': 'Overview & Monitoring', 'overall': overall, 'as_of': _iso(now),
            'signals': signals}


def policy_context(business):
    """Active policies and knowledge the support assistant would ground replies in."""
    from app.services.ai_context import assemble_memory_context

    items = assemble_memory_context(business)
    if not items:
        return {'status': 'UNAVAILABLE', 'owner': 'Business Memory & Knowledge',
                'reason': 'No active policies or knowledge documents are stored for this business.'}
    return {'status': 'AVAILABLE', 'owner': 'Business Memory & Knowledge',
            'policies': [{'id': i['id'], 'title': i['title'], 'document_type': i['document_type'],
                          'version': i.get('version'), 'excerpt': (i.get('content') or '')[:500]} for i in items[:10]]}


def suggested_reply(business, conversation):
    return {**ai_provider_status(), 'endpoint': f'businesses/{business.pk}/ai/support/suggest-reply/',
            'method': 'POST', 'body': {'conversation_id': conversation.pk}}
