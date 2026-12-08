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
        # distinct: the purchase-value join yields one row per event, not per session.
        sessions=Count('id', distinct=True), conversions=Count('id', filter=Q(is_converted=True), distinct=True),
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


# -- trends and channels (Overview "Trends" tab) ---------------------------------------------------

TREND_DAYS = 30
NON_REVENUE_ORDER_STATUSES = ('CANCELLED', 'CANCELED', 'FAILED', 'REFUNDED')


def _tz(business):
    from zoneinfo import ZoneInfo

    try:
        return ZoneInfo(business.timezone or 'UTC')
    except Exception:  # noqa: BLE001 - an unknown zone falls back to UTC
        return ZoneInfo('UTC')


def activity_trend(business, now=None):
    """Orders, order value and audit events per local day (last 30 days) and per hour (last 24 hours)."""
    from django.db.models import DecimalField, Value
    from django.db.models.functions import Coalesce, TruncDate, TruncHour

    now = now or timezone.now()
    tz = _tz(business)
    orders = m.Order.objects.filter(business=business).annotate(at=Coalesce('ordered_at', 'created_at'))
    audits = m.DomainAudit.objects.filter(business=business)

    def series(trunc, since, buckets, step, key_fmt):
        order_rows = orders.filter(at__gte=since, at__lte=now).annotate(bucket=trunc('at', tzinfo=tz)).values('bucket').annotate(
            orders=Count('id'),
            revenue=Coalesce(Sum('total_amount', filter=~Q(status__in=NON_REVENUE_ORDER_STATUSES)),
                             Value(0), output_field=DecimalField(max_digits=18, decimal_places=2)))
        audit_rows = audits.filter(created_at__gte=since, created_at__lte=now).annotate(
            bucket=trunc('created_at', tzinfo=tz)).values('bucket').annotate(activity=Count('id'))
        by_order = {key_fmt(r['bucket']): r for r in order_rows}
        by_audit = {key_fmt(r['bucket']): r['activity'] for r in audit_rows}
        local_now = now.astimezone(tz)
        points = []
        for offset in range(buckets - 1, -1, -1):
            key = key_fmt(local_now - step * offset)
            row = by_order.get(key, {})
            points.append({'bucket': key, 'orders': row.get('orders', 0),
                           'revenue': float(row.get('revenue') or 0), 'activity': by_audit.get(key, 0)})
        return points

    daily = series(TruncDate, now - timedelta(days=TREND_DAYS), TREND_DAYS, timedelta(days=1),
                   lambda d: d.strftime('%Y-%m-%d'))
    hourly = series(TruncHour, now - timedelta(hours=24), 24, timedelta(hours=1),
                    lambda d: d.astimezone(tz).strftime('%Y-%m-%dT%H:00') if hasattr(d, 'astimezone') else str(d))
    return {'status': 'AVAILABLE', 'owner': 'Overview & Monitoring', 'timezone': str(tz), 'currency': business.currency,
            'revenue_rule': 'Order totals excluding cancelled, failed and refunded orders.', 'daily': daily, 'hourly': hourly}


CHANNEL_LABELS = {'MESSENGER': 'Facebook Messenger', 'WHATSAPP': 'WhatsApp', 'EMAIL': 'Email', 'WEB_CHAT': 'Web chat',
                  'SMS': 'SMS', 'INSTAGRAM': 'Instagram'}


def channel_mix(business):
    """Recorded customer touchpoints per channel: conversations by channel, calls and website sessions."""
    rows = [{'channel': r['channel'] or 'OTHER', 'label': CHANNEL_LABELS.get(r['channel'], (r['channel'] or 'Other').replace('_', ' ').title()),
             'count': r['n']} for r in m.Conversation.objects.filter(business=business).values('channel').annotate(n=Count('id'))]
    calls = m.Call.objects.filter(business=business).count()
    sessions = m.WebsiteSession.objects.filter(business=business).count()
    if calls:
        rows.append({'channel': 'PHONE', 'label': 'Phone calls', 'count': calls})
    if sessions:
        rows.append({'channel': 'WEBSITE', 'label': 'Website sessions', 'count': sessions})
    total = sum(r['count'] for r in rows)
    if not total:
        return {'status': 'UNAVAILABLE', 'owner': 'Overview & Monitoring',
                'reason': 'No conversations, calls or website sessions are recorded yet.'}
    for r in rows:
        r['share'] = round(r['count'] / total, 4)
    rows.sort(key=lambda r: (-r['count'], r['label']))
    return {'status': 'AVAILABLE', 'owner': 'Overview & Monitoring', 'total': total, 'channels': rows}


# -- website analytics (Growth > Website > Analytics) ------------------------------------------------

FUNNEL_STEPS = (('PAGE_VIEW', 'Viewed a page'), ('PRODUCT_VIEW', 'Viewed a product'), ('ADD_TO_CART', 'Added to cart'),
                ('BEGIN_CHECKOUT', 'Started checkout'), ('PURCHASE', 'Purchased'))


def _unavailable_web(reason):
    return {'status': 'UNAVAILABLE', 'owner': 'Business Intelligence', 'reason': reason}


def website_analytics(business, now=None):
    """Deterministic session/event analytics over the attribution window; one block per Growth panel."""
    now = now or timezone.now()
    since = now - timedelta(days=ATTRIBUTION_WINDOW_DAYS)
    sessions = m.WebsiteSession.objects.filter(business=business, started_at__gte=since, started_at__lte=now)
    total = sessions.count()
    names = ('traffic_source_performance', 'conversion_funnel', 'cart_abandonment', 'checkout_dropoff',
             'landing_page_performance', 'device_performance', 'experience_analysis')
    if not total:
        reason = f'No website sessions were recorded in the last {ATTRIBUTION_WINDOW_DAYS} days.'
        return {name: _unavailable_web(reason) for name in names}
    base = {'status': 'AVAILABLE', 'owner': 'Business Intelligence', 'window_days': ATTRIBUTION_WINDOW_DAYS}
    events = m.WebsiteEvent.objects.filter(session__in=sessions)

    def sessions_with(event_type):
        return set(events.filter(event_type=event_type).values_list('session_id', flat=True).distinct())

    reached = {step: sessions_with(step) for step, _ in FUNNEL_STEPS}
    funnel = []
    for step, label in FUNNEL_STEPS:
        count = len(reached[step])
        funnel.append({'step': step, 'label': label, 'sessions': count, 'share_of_sessions': round(count / total, 4)})
    purchased = reached['PURCHASE'] | set(sessions.filter(is_converted=True).values_list('id', flat=True))

    def abandonment(step):
        started = reached[step]
        if not started:
            return _unavailable_web(f'No session reached {step.replace("_", " ").lower()} in the window.')
        abandoned = len(started - purchased)
        return {**base, 'sessions_started': len(started), 'sessions_abandoned': abandoned,
                'rate': round(abandoned / len(started), 4)}

    def grouped(field, limit=15):
        rows = sessions.values(field).annotate(sessions=Count('id'), conversions=Count('id', filter=Q(is_converted=True)),
                                               avg_duration=Sum('duration_seconds')).order_by('-sessions', field)
        out = []
        for r in rows[:limit]:
            out.append({'key': r[field] or 'unknown', 'sessions': r['sessions'], 'conversions': r['conversions'],
                        'conversion_rate': round(r['conversions'] / r['sessions'], 4),
                        'avg_duration_seconds': round((r['avg_duration'] or 0) / r['sessions'])})
        return out

    views_per_session = events.filter(event_type__in=('PAGE_VIEW', 'PRODUCT_VIEW', 'CATEGORY_VIEW')).values(
        'session_id').annotate(n=Count('id'))
    multi_view = sum(1 for r in views_per_session if r['n'] > 1)
    durations = sessions.aggregate(total=Sum('duration_seconds'))['total'] or 0
    searches = events.filter(event_type='SEARCH').count()
    attribution_block = attribution(business, now=now)
    return {
        'traffic_source_performance': attribution_block,
        'conversion_funnel': {**base, 'sessions': total, 'steps': funnel},
        'cart_abandonment': abandonment('ADD_TO_CART'),
        'checkout_dropoff': abandonment('BEGIN_CHECKOUT'),
        'landing_page_performance': {**base, 'pages': grouped('landing_page_url')},
        'device_performance': {**base, 'devices': grouped('device_type')},
        'experience_analysis': {**base, 'sessions': total,
                                'single_view_rate': round((total - multi_view) / total, 4),
                                'avg_session_seconds': round(durations / total), 'searches': searches,
                                'note': 'Single-view rate counts sessions with at most one page, product or category view.'},
    }
