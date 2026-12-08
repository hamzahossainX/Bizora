"""Read-only business data tools the AI assistant may call.

Every tool:
* is scoped to one business (the caller's tenant) and never writes anything;
* validates and bounds its arguments (windows, limits, string lengths);
* returns compact JSON computed by deterministic queries, so numbers come from the database,
  not from the language model;
* never returns customer contact details, and refers to customers as "Customer #<id>" unless
  BIZORA_AI_SHARE_CUSTOMER_NAMES is enabled.

The registry doubles as the OpenAI-compatible ``tools`` schema sent to the model.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal
from typing import Any, Callable

from django.db.models import Avg, Count, DurationField, ExpressionWrapper, F, Max, Q, Sum
from django.utils import timezone

from app import models as m

MAX_RESULT_CHARS = 12000
NON_REVENUE_ORDER_STATUSES = ('CANCELLED', 'CANCELED', 'FAILED', 'REFUNDED')
OPEN_CONVERSATION_EXCLUDED = ('RESOLVED', 'CLOSED')
FINAL_SHIPMENT_STATUSES = ('DELIVERED', 'RETURNED', 'CANCELLED')


class ToolArgumentError(ValueError):
    """Raised when the model supplies arguments outside a tool's contract."""


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    parameters: dict[str, Any]
    handler: Callable[[m.Business, dict[str, Any]], dict[str, Any]]

    def schema(self) -> dict[str, Any]:
        return {'type': 'function', 'function': {'name': self.name, 'description': self.description,
                                                 'parameters': self.parameters}}


# -- argument helpers ---------------------------------------------------------------------------

def _int_arg(args, name, default, low, high):
    value = args.get(name, default)
    if isinstance(value, bool) or not isinstance(value, (int, float)) or int(value) != value:
        raise ToolArgumentError(f'{name} must be a whole number.')
    value = int(value)
    if not low <= value <= high:
        raise ToolArgumentError(f'{name} must be between {low} and {high}.')
    return value


def _str_arg(args, name, *, required=False, max_length=120):
    value = args.get(name)
    if value is None or (isinstance(value, str) and not value.strip()):
        if required:
            raise ToolArgumentError(f'{name} is required.')
        return None
    if not isinstance(value, str):
        raise ToolArgumentError(f'{name} must be text.')
    return value.strip()[:max_length]


def _enum_arg(args, name, choices, default):
    value = args.get(name, default)
    if value not in choices:
        raise ToolArgumentError(f'{name} must be one of {", ".join(choices)}.')
    return value


def _days_schema(default=30):
    return {'type': 'integer', 'minimum': 1, 'maximum': 365, 'default': default,
            'description': f'Look-back window in days, ending now (default {default}).'}


def _money(value) -> float:
    return float(value or 0)


def _window(days):
    now = timezone.now()
    return now - timedelta(days=days), now


def share_customer_names() -> bool:
    return os.environ.get('BIZORA_AI_SHARE_CUSTOMER_NAMES', '').strip().lower() in {'1', 'true', 'yes'}


def customer_label(customer_id, display_name=None) -> str | None:
    if customer_id is None:
        return None
    if share_customer_names() and display_name:
        return f'{display_name} (Customer #{customer_id})'
    return f'Customer #{customer_id}'


def _orders(business, since, until):
    from django.db.models.functions import Coalesce

    return m.Order.objects.filter(business=business).annotate(at=Coalesce('ordered_at', 'created_at')).filter(
        at__gte=since, at__lte=until)


# -- tools ----------------------------------------------------------------------------------------

def business_overview(business, args):
    from app.domains import live_status
    from app.domains.registry import scoped

    counts = {name: scoped(name, business).count() for name in
              ('customers', 'products', 'orders', 'payments', 'conversations', 'shipments', 'campaigns', 'sessions')}
    kpis = live_status.latest_kpis(business)
    return {'business': business.name, 'currency': business.currency, 'timezone': business.timezone,
            'record_counts_all_time': counts,
            'latest_metrics': [{k: v for k, v in r.items() if k in ('name', 'unit', 'value', 'currency', 'period_type',
                                                                   'period_start', 'period_end')}
                               for r in kpis.get('results', [])],
            'metrics_note': kpis.get('reason') or 'Latest calculated value per metric; RATIO values are fractions (0.25 = 25%).'}


def _calendar_period(business, period):
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    try:
        zone = ZoneInfo(business.timezone or 'UTC')
    except (ZoneInfoNotFoundError, ValueError):
        zone = ZoneInfo('UTC')
    now = timezone.now().astimezone(zone)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    previous_start = (month_start - timedelta(days=1)).replace(day=1)
    if period == 'this_month':
        # Compare with the same number of elapsed days of the previous month.
        elapsed = now - month_start
        return month_start, now, previous_start, min(previous_start + elapsed, month_start)
    previous_previous = (previous_start - timedelta(days=1)).replace(day=1)
    return previous_start, month_start, previous_previous, previous_start


def sales_summary(business, args):
    period = _enum_arg(args, 'period', ('rolling', 'this_month', 'last_month'), 'rolling')
    if period == 'rolling':
        days = _int_arg(args, 'days', 30, 1, 365)
        since, until = _window(days)
        prev_since, prev_until = since - timedelta(days=days), since
    else:
        if 'days' in args:
            raise ToolArgumentError('Use days only with period=rolling.')
        since, until, prev_since, prev_until = _calendar_period(business, period)
        days = max(1, (until - since).days + 1)
    orders = _orders(business, since, until)
    by_status = {r['status']: r['n'] for r in orders.values('status').annotate(n=Count('id'))}
    eligible = orders.exclude(status__in=NON_REVENUE_ORDER_STATUSES)
    agg = eligible.aggregate(total=Sum('total_amount'), n=Count('id'))
    previous = _orders(business, prev_since, prev_until).exclude(status__in=NON_REVENUE_ORDER_STATUSES)
    prev = previous.aggregate(total=Sum('total_amount'), n=Count('id'))
    result = {'period': period, 'from': since.isoformat(), 'to': until.isoformat(), 'window_days': days,
              'currency': business.currency, 'orders_by_status': by_status,
              'orders_total': sum(by_status.values()), 'revenue_eligible_orders': agg['n'],
              'revenue': _money(agg['total']),
              'average_order_value': round(_money(agg['total']) / agg['n'], 2) if agg['n'] else None,
              'previous_window': {'from': prev_since.isoformat(), 'to': prev_until.isoformat(),
                                  'revenue_eligible_orders': prev['n'], 'revenue': _money(prev['total'])},
              'revenue_rule': 'Order totals excluding cancelled, failed and refunded orders.'}
    if period == 'rolling' and days <= 30:
        from app.domains.live_status import activity_trend

        series = activity_trend(business)['daily'][-days:]
        result['daily_columns'] = ['date', 'orders', 'revenue']
        result['daily'] = [[p['bucket'], p['orders'], p['revenue']] for p in series if p['orders']]
        result['daily_note'] = 'Days without orders are omitted.'
    return result


def top_products(business, args):
    days = _int_arg(args, 'days', 30, 1, 365)
    limit = _int_arg(args, 'limit', 10, 1, 25)
    rank_by = _enum_arg(args, 'rank_by', ('units', 'revenue'), 'units')
    since, until = _window(days)
    items = m.OrderItem.objects.filter(order__in=_orders(business, since, until).exclude(
        status__in=NON_REVENUE_ORDER_STATUSES))
    rows = items.values('product_id', 'product_name').annotate(units=Sum('quantity'), revenue=Sum('total_amount'),
                                                               orders=Count('order_id', distinct=True))
    rows = rows.order_by('-units' if rank_by == 'units' else '-revenue', 'product_name')[:limit]
    return {'window_days': days, 'rank_by': rank_by, 'currency': business.currency,
            'products': [{'product_id': r['product_id'], 'name': r['product_name'], 'units': r['units'] or 0,
                          'revenue': _money(r['revenue']), 'orders': r['orders']} for r in rows]}


def order_sources(business, orders):
    """How orders arrived: website traffic source of the purchasing session, else the connected sales channel."""
    order_ids = list(orders.values_list('id', flat=True)[:5000])
    via_web = {}
    for row in (m.WebsiteEvent.objects.filter(session__business=business, order_id__in=order_ids, session__isnull=False)
                .values('order_id', 'session__traffic_source', 'session__traffic_medium').order_by('order_id', '-occurred_at')):
        via_web.setdefault(row['order_id'], f"{row['session__traffic_source'] or 'direct'}/{row['session__traffic_medium'] or 'none'}")
    sources = {}
    for source in via_web.values():
        sources[source] = sources.get(source, 0) + 1
    channels = {r['integration_connection__name'] or 'Unattributed': r['n'] for r in
                orders.exclude(id__in=list(via_web)).values('integration_connection__name').annotate(n=Count('id'))}
    return {'website_traffic_source': dict(sorted(sources.items(), key=lambda kv: -kv[1])),
            'other_orders_by_sales_channel': channels,
            'note': 'Website source comes from the session that placed the order; other orders are grouped by the '
                    'connected sales channel.'}


def _buyers(business, items):
    rows = list(items.filter(order__customer__isnull=False).values('order__customer_id', 'order__customer__display_name')
                .annotate(units=Sum('quantity'), orders=Count('order_id', distinct=True)).order_by('-units')[:200])
    return {'distinct_buyers': len(rows), 'repeat_buyers': sum(1 for r in rows if r['orders'] > 1),
            'top_buyers': [{'customer': customer_label(r['order__customer_id'], r['order__customer__display_name']),
                            'units': r['units'], 'orders': r['orders']} for r in rows[:5]]}


def product_lookup(business, args):
    query = _str_arg(args, 'query', required=True, max_length=80)
    products = m.Product.objects.filter(business=business).filter(Q(name__icontains=query) | Q(sku__iexact=query))[:3]
    since, until = _window(30)
    sold = {r['product_id']: r for r in m.OrderItem.objects.filter(
        product__in=products, order__in=_orders(business, since, until).exclude(status__in=NON_REVENUE_ORDER_STATUSES)
    ).values('product_id').annotate(units=Sum('quantity'), revenue=Sum('total_amount'))}
    out = []
    for p in products:
        variants = list(p.productvariant_set.values('name', 'sku', 'price', 'inventory_quantity', 'status')[:10])
        items_90 = m.OrderItem.objects.filter(product=p, order__in=_orders(business, *_window(90)).exclude(
            status__in=NON_REVENUE_ORDER_STATUSES))
        out.append({'product_id': p.id, 'name': p.name, 'sku': p.sku, 'category': p.category, 'status': p.status,
                    'last_90_days_buyers': _buyers(business, items_90),
                    'last_90_days_order_sources': order_sources(business, m.Order.objects.filter(
                        id__in=items_90.values('order_id'))),
                    'price': _money(p.price), 'currency': p.currency or business.currency,
                    'stock': p.inventory_quantity,
                    'variants': [{**v, 'price': _money(v['price'])} for v in variants],
                    'last_30_days': {'units_sold': (sold.get(p.id) or {}).get('units') or 0,
                                     'revenue': _money((sold.get(p.id) or {}).get('revenue'))}})
    return {'query': query, 'matches': out, 'note': None if out else 'No product matched this name or SKU.'}


def delivery_summary(business, args):
    days = _int_arg(args, 'days', 30, 1, 365)
    since, until = _window(days)
    shipments = m.Shipment.objects.filter(business=business, created_at__gte=since, created_at__lte=until)
    by_status = {r['status']: r['n'] for r in shipments.values('status').annotate(n=Count('id'))}
    by_provider = [{'provider': r['provider'], 'shipments': r['n'], 'delivered': r['delivered'], 'returned': r['returned']}
                   for r in shipments.values('provider').annotate(
                       n=Count('id'), delivered=Count('id', filter=Q(status='DELIVERED')),
                       returned=Count('id', filter=Q(status='RETURNED'))).order_by('-n')]
    timed = shipments.filter(delivered_at__isnull=False, submitted_at__isnull=False).annotate(
        took=ExpressionWrapper(F('delivered_at') - F('submitted_at'), output_field=DurationField()))
    avg = timed.aggregate(avg=Avg('took'))['avg']
    finished = sum(by_status.get(s, 0) for s in ('DELIVERED', 'RETURNED'))
    return {'window_days': days, 'shipments_total': sum(by_status.values()), 'by_status': by_status,
            'by_provider': by_provider, 'in_progress': shipments.exclude(status__in=FINAL_SHIPMENT_STATUSES).count(),
            'delivery_success_rate': round(by_status.get('DELIVERED', 0) / finished, 4) if finished else None,
            'average_delivery_hours': round(avg.total_seconds() / 3600, 1) if avg else None,
            'delivery_charges': _money(shipments.aggregate(s=Sum('delivery_charge'))['s'])}


def support_summary(business, args):
    days = _int_arg(args, 'days', 30, 1, 365)
    since, until = _window(days)
    conversations = m.Conversation.objects.filter(business=business, started_at__gte=since, started_at__lte=until)
    open_all = m.Conversation.objects.filter(business=business).exclude(status__in=OPEN_CONVERSATION_EXCLUDED)
    resolved = conversations.filter(resolved_at__isnull=False).annotate(
        took=ExpressionWrapper(F('resolved_at') - F('started_at'), output_field=DurationField()))
    avg = resolved.aggregate(avg=Avg('took'))['avg']
    subjects = [s for s in open_all.order_by('-last_message_at').values_list('subject', flat=True)[:8] if s]
    return {'window_days': days, 'conversations_started': conversations.count(),
            'by_channel': {r['channel'] or 'OTHER': r['n'] for r in conversations.values('channel').annotate(n=Count('id'))},
            'by_status': {r['status']: r['n'] for r in conversations.values('status').annotate(n=Count('id'))},
            'open_now': open_all.count(),
            'open_by_priority': {r['priority']: r['n'] for r in open_all.values('priority').annotate(n=Count('id'))},
            'average_resolution_hours': round(avg.total_seconds() / 3600, 1) if avg else None,
            'recent_open_subjects': subjects,
            'calls': m.Call.objects.filter(business=business, started_at__gte=since).count()}


def marketing_summary(business, args):
    from app.domains.live_status import attribution, website_analytics

    days = _int_arg(args, 'days', 30, 1, 365)
    since, until = _window(days)
    metrics = m.CampaignMetric.objects.filter(campaign__business=business, metric_date__gte=since.date())
    campaigns = [{'campaign_id': r['campaign_id'], 'name': r['campaign__name'], 'platform': r['campaign__platform'],
                  'status': r['campaign__status'], 'spend': _money(r['spend']), 'clicks': r['clicks'],
                  'impressions': r['impressions'], 'conversions': r['conversions'],
                  'conversion_value': _money(r['value']),
                  'roas': round(_money(r['value']) / _money(r['spend']), 2) if r['spend'] else None}
                 for r in metrics.values('campaign_id', 'campaign__name', 'campaign__platform', 'campaign__status').annotate(
                     spend=Sum('spend'), clicks=Sum('clicks'), impressions=Sum('impressions'),
                     conversions=Sum('conversions'), value=Sum('conversion_value')).order_by('-spend')[:15]]
    web = website_analytics(business)
    return {'window_days': days, 'currency': business.currency,
            'campaigns_platform_reported': campaigns,
            'campaign_note': 'Spend, clicks and conversions are as reported by the ad platform.',
            'website_traffic_sources_30d': attribution(business),
            'website_funnel_30d': web['conversion_funnel'], 'cart_abandonment_30d': web['cart_abandonment']}


def customer_lookup(business, args):
    customer_id = args.get('customer_id')
    query = _str_arg(args, 'query', max_length=80)
    customers = m.Customer.objects.filter(business=business)
    if customer_id is not None:
        customers = customers.filter(pk=_int_arg(args, 'customer_id', None, 1, 2**62))
    elif query:
        digits = ''.join(ch for ch in query if ch.isdigit())
        match = Q(display_name__icontains=query)
        if len(digits) >= 6:
            match |= Q(customercontact__normalized_value__endswith=digits[-10:])
        if '@' in query:
            match |= Q(customercontact__normalized_value__iexact=query.lower())
        customers = customers.filter(match).distinct()
    else:
        raise ToolArgumentError('Give customer_id or query.')
    out = []
    for c in customers.order_by('pk')[:5]:
        orders = m.Order.objects.filter(business=business, customer=c)
        valid = orders.exclude(status__in=NON_REVENUE_ORDER_STATUSES)
        agg = valid.aggregate(total=Sum('total_amount'), n=Count('id'), last=Max('created_at'))
        products = list(m.OrderItem.objects.filter(order__in=valid).values('product_name').annotate(
            units=Sum('quantity')).order_by('-units')[:5])
        conversations = m.Conversation.objects.filter(business=business, customer=c)
        out.append({'customer': customer_label(c.pk, c.display_name), 'customer_id': c.pk,
                    'orders_total': orders.count(), 'orders_by_status': {r['status']: r['n'] for r in orders.values('status').annotate(n=Count('id'))},
                    'lifetime_value': _money(agg['total']), 'last_order_at': agg['last'].isoformat() if agg['last'] else None,
                    'top_products': [{'name': p['product_name'], 'units': p['units']} for p in products],
                    'open_conversations': conversations.exclude(status__in=OPEN_CONVERSATION_EXCLUDED).count(),
                    'conversations_total': conversations.count(),
                    'website_sessions': m.WebsiteSession.objects.filter(business=business, customer=c).count()})
    return {'currency': business.currency, 'matches': out,
            'note': None if out else 'No customer matched.',
            'privacy': 'Contact details are never returned.'}


def order_lookup(business, args):
    number = _str_arg(args, 'order_number', required=True, max_length=60)
    order = m.Order.objects.filter(business=business).filter(
        Q(order_number__iexact=number) | Q(external_order_id__iexact=number)).first()
    if order is None:
        return {'order_number': number, 'found': False}
    items = list(order.orderitem_set.values('product_name', 'sku', 'quantity', 'unit_price', 'total_amount'))
    history = list(m.OrderStatusHistory.objects.filter(order=order).order_by('changed_at', 'id').values(
        'from_status', 'to_status', 'source', 'changed_at')[:20])
    return {'found': True, 'order_number': order.order_number, 'status': order.status, 'currency': order.currency,
            'total': _money(order.total_amount), 'customer': customer_label(order.customer_id),
            'placed_at': (order.ordered_at or order.created_at).isoformat(),
            'items': [{**i, 'unit_price': _money(i['unit_price']), 'total_amount': _money(i['total_amount'])} for i in items],
            'payments': [{'status': p['status'], 'method': p['payment_method'], 'amount': _money(p['amount'])}
                         for p in order.payment_set.values('status', 'payment_method', 'amount')],
            'shipments': [{'status': s['status'], 'provider': s['provider'],
                           'delivered_at': s['delivered_at'].isoformat() if s['delivered_at'] else None}
                          for s in order.shipment_set.values('status', 'provider', 'delivered_at')],
            'status_history': [{'from': h['from_status'], 'to': h['to_status'], 'source': h['source'],
                                'at': h['changed_at'].isoformat() if h['changed_at'] else None} for h in history]}


def facts_and_issues(business, args):
    from app.domains.contracts import current_facts, safe_records

    facts = safe_records(current_facts(business), business)[:15]
    issues = m.BusinessIssue.objects.filter(business=business, status__in=('OPEN', 'ACKNOWLEDGED')).order_by('-detected_at')[:15]
    return {'verified_facts': [{'fact_type': f.fact_type, 'statement': f.statement,
                                'detected_at': f.detected_at.isoformat() if f.detected_at else None} for f in facts],
            'open_issues': [{'title': i.title, 'type': i.issue_type, 'severity': i.severity, 'status': i.status,
                             'detected_at': i.detected_at.isoformat() if i.detected_at else None} for i in issues]}


def search_knowledge(business, args):
    from app.services.knowledge_search import search_business_knowledge

    query = _str_arg(args, 'query', required=True, max_length=200)
    return search_business_knowledge(business, query, top_k=_int_arg(args, 'limit', 5, 1, 10))


def explore_relationships(business, args):
    from app.services.graph_rag import explore

    entity_type = _enum_arg(args, 'entity_type', ('CUSTOMER', 'ORDER', 'PRODUCT', 'CAMPAIGN'), None)
    return explore(business, entity_type,
                   entity_id=args.get('entity_id'), reference=_str_arg(args, 'reference', max_length=80),
                   max_depth=_int_arg(args, 'max_depth', 2, 1, 3))


_DAYS = {'days': _days_schema()}
TOOLS: dict[str, Tool] = {t.name: t for t in [
    Tool('business_overview', 'Business currency, timezone, all-time record counts and the latest calculated KPIs '
         '(revenue, AOV, delivery success, conversion, repeat rate...). Start here for general questions.',
         {'type': 'object', 'properties': {}, 'additionalProperties': False}, business_overview),
    Tool('sales_summary', 'Orders by status, revenue, average order value and the previous period for comparison. '
         'period=this_month is the calendar month to date (compared with the same days of last month); '
         'period=last_month is the previous full calendar month; period=rolling uses the last N days '
         '(daily series included when days <= 30).',
         {'type': 'object', 'properties': {
             'period': {'type': 'string', 'enum': ['rolling', 'this_month', 'last_month'], 'default': 'rolling'},
             **_DAYS}, 'additionalProperties': False}, sales_summary),
    Tool('top_products', 'Best-selling products in a window ranked by units or revenue.',
         {'type': 'object', 'properties': {**_DAYS, 'limit': {'type': 'integer', 'minimum': 1, 'maximum': 25, 'default': 10},
                                           'rank_by': {'type': 'string', 'enum': ['units', 'revenue'], 'default': 'units'}},
          'additionalProperties': False}, top_products),
    Tool('product_lookup', 'Find products by name or SKU: price, stock, variants, last-30-day sales, who buys it '
         '(buyers, repeat buyers) and how its orders arrive (website traffic source / sales channel).',
         {'type': 'object', 'properties': {'query': {'type': 'string', 'description': 'Product name or SKU'}},
          'required': ['query'], 'additionalProperties': False}, product_lookup),
    Tool('delivery_summary', 'Shipments by status and courier, success rate, average delivery time and charges.',
         {'type': 'object', 'properties': _DAYS, 'additionalProperties': False}, delivery_summary),
    Tool('support_summary', 'Customer conversations by channel, status and priority, open load, resolution time and '
         'recent open subjects.', {'type': 'object', 'properties': _DAYS, 'additionalProperties': False}, support_summary),
    Tool('marketing_summary', 'Ad campaign spend/conversions/ROAS (platform-reported), website traffic sources, '
         'conversion funnel and cart abandonment.',
         {'type': 'object', 'properties': _DAYS, 'additionalProperties': False}, marketing_summary),
    Tool('customer_lookup', 'One customer by id, name, phone or email: orders, lifetime value, top products, open '
         'conversations. Contact details are never returned.',
         {'type': 'object', 'properties': {'customer_id': {'type': 'integer', 'minimum': 1},
                                           'query': {'type': 'string', 'description': 'Name, phone or email'}},
          'additionalProperties': False}, customer_lookup),
    Tool('order_lookup', 'One order by order number: status, items, payments, shipments and status history.',
         {'type': 'object', 'properties': {'order_number': {'type': 'string'}}, 'required': ['order_number'],
          'additionalProperties': False}, order_lookup),
    Tool('facts_and_issues', 'Verified business facts and currently open business issues.',
         {'type': 'object', 'properties': {}, 'additionalProperties': False}, facts_and_issues),
    Tool('search_knowledge', "Search the business's own policies, FAQs and documents (refund, delivery, exchange, "
         'payment, product care...). Use for any policy or how-to question.',
         {'type': 'object', 'properties': {'query': {'type': 'string'},
                                           'limit': {'type': 'integer', 'minimum': 1, 'maximum': 10, 'default': 5}},
          'required': ['query'], 'additionalProperties': False}, search_knowledge),
    Tool('explore_relationships', 'Graph view of how one customer, order, product or campaign connects to other '
         'records (orders, products, payments, shipments, conversations, sessions, campaigns). Use for "why", '
         '"which customers", journey and cross-domain questions. Identify the entity by id or reference (order '
         'number, product name or SKU, campaign name).',
         {'type': 'object', 'properties': {
             'entity_type': {'type': 'string', 'enum': ['CUSTOMER', 'ORDER', 'PRODUCT', 'CAMPAIGN']},
             'entity_id': {'type': 'integer', 'minimum': 1},
             'reference': {'type': 'string'},
             'max_depth': {'type': 'integer', 'minimum': 1, 'maximum': 3, 'default': 2}},
          'required': ['entity_type'], 'additionalProperties': False}, explore_relationships),
]}


def tool_schemas() -> list[dict[str, Any]]:
    return [tool.schema() for tool in TOOLS.values()]


def _jsonable(value):
    if isinstance(value, Decimal):
        return float(value)
    if hasattr(value, 'isoformat'):
        return value.isoformat()
    return str(value)


def run_tool(business: m.Business, name: str, args: Any) -> dict[str, Any]:
    """Execute one tool for a business. Never raises: errors become a structured result."""
    tool = TOOLS.get(name)
    if tool is None:
        return {'ok': False, 'error': f'Unknown tool {name!r}.'}
    if not isinstance(args, dict):
        return {'ok': False, 'error': 'Arguments must be a JSON object.'}
    unknown = set(args) - set(tool.parameters.get('properties', {}))
    if unknown:
        return {'ok': False, 'error': f'Unknown arguments: {", ".join(sorted(unknown))}.'}
    try:
        data = tool.handler(business, args)
    except ToolArgumentError as exc:
        return {'ok': False, 'error': str(exc)}
    except Exception:  # noqa: BLE001 - a failing tool must not break the answer or leak internals
        import logging

        logging.getLogger(__name__).exception('AI tool %s failed for business %s', name, business.pk)
        return {'ok': False, 'error': 'The data could not be retrieved.'}
    data = json.loads(json.dumps(data, default=_jsonable))
    return {'ok': True, 'as_of': timezone.now().isoformat(), 'data': data}


def serialize_result(result: dict[str, Any]) -> str:
    """Bounded JSON for the model's context window."""
    text = json.dumps(result, ensure_ascii=False, default=_jsonable)
    if len(text) > MAX_RESULT_CHARS:
        text = text[:MAX_RESULT_CHARS] + '…[truncated]'
    return text
