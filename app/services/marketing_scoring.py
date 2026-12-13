"""
Pure-Python product scoring for Marketing Autopilot.
No LLM calls; deterministic and configurable per business.
"""
from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from typing import Any

from django.db.models import Sum
from django.utils import timezone

from app.models import Business, MarketingDraft, Message, OrderItem, Product
from app.services.autopilot_config import get_feature_config


def score_products_for_business(business: Business, limit: int = 10) -> list[dict[str, Any]]:
    cfg = get_feature_config(business, 'marketing_drafts')
    weights = cfg.get('scoring_weights') or {}
    w_dead = float(weights.get('dead_stock', 0.30))
    w_trend = float(weights.get('trending', 0.25))
    w_inbox = float(weights.get('inbox_interest', 0.20))
    w_margin = float(weights.get('margin', 0.15))
    w_recency = float(weights.get('recency_penalty', 0.10))

    now = timezone.now()
    since_30d = now - timedelta(days=30)
    since_7d = now - timedelta(days=7)

    products = list(Product.objects.filter(business=business, status='ACTIVE'))
    if not products:
        return []

    # Aggregate 30d & 7d sales quantities per product
    sales_30d = dict(
        OrderItem.objects.filter(order__business=business, order__created_at__gte=since_30d)
        .values_list('product_id')
        .annotate(qty=Sum('quantity'))
    )
    sales_7d = dict(
        OrderItem.objects.filter(order__business=business, order__created_at__gte=since_7d)
        .values_list('product_id')
        .annotate(qty=Sum('quantity'))
    )

    # Recent drafts cooldown (7 days)
    recent_draft_pids = set(
        MarketingDraft.objects.filter(business=business, created_at__gte=since_7d)
        .values_list('product_id', flat=True)
    )

    # Recent customer messages for aggregate inbox interest (never exposed as PII)
    recent_msgs = list(
        Message.objects.filter(
            conversation__business=business,
            direction__in=['INBOUND', 'INCOMING'],
            created_at__gte=since_30d,
        ).values_list('content', flat=True)[:200]
    )
    msgs_lower = [str(c or '').lower() for c in recent_msgs]

    scored = []
    for prod in products:
        reasons: list[str] = []
        stock = int(getattr(prod, 'inventory_quantity', 0) or 0)
        qty_30 = int(sales_30d.get(prod.id, 0) or 0)
        qty_7 = int(sales_7d.get(prod.id, 0) or 0)

        # 1. Dead stock signal (high stock, low sales)
        dead_score = 0.0
        if stock >= 10 and qty_30 <= 2:
            dead_score = min(1.0, stock / 50.0)
            reasons.append(f'High stock ({stock} units) with low 30d sales ({qty_30})')

        # 2. Trending signal (recent 7d velocity)
        trend_score = 0.0
        if qty_7 >= 2:
            trend_score = min(1.0, qty_7 / 20.0)
            reasons.append(f'Trending: {qty_7} units sold in last 7 days')

        # 3. Inbox interest signal (product name mentioned in inbound messages)
        pname_lower = (prod.name or '').lower()
        mentions = sum(1 for m in msgs_lower if pname_lower and pname_lower in m)
        inbox_score = min(1.0, mentions / 5.0) if mentions > 0 else 0.0
        if mentions > 0:
            reasons.append(f'Customer interest: mentioned in {mentions} recent inbox messages')

        # 4. Margin signal
        price = Decimal(str(getattr(prod, 'price', 0) or 0))
        cost = Decimal(str(getattr(prod, 'cost_price', 0) or 0))
        margin_score = 0.0
        if price > 0 and cost > 0 and price > cost:
            margin_ratio = float((price - cost) / price)
            margin_score = min(1.0, margin_ratio)
            reasons.append(f'Healthy margin ({int(margin_ratio * 100)}%)')
        elif price > 0:
            margin_score = 0.4

        # 5. Cooldown / recency penalty
        penalty = 0.0
        if prod.id in recent_draft_pids:
            penalty = 1.0
            reasons.append('Recently drafted within 7 days (cooldown applied)')

        total = (
            (w_dead * dead_score)
            + (w_trend * trend_score)
            + (w_inbox * inbox_score)
            + (w_margin * margin_score)
            - (w_recency * penalty)
        )
        if not reasons:
            reasons.append('Active catalog product eligible for promotion')

        scored.append({
            'product': prod,
            'score': round(max(0.0, total) * 100.0, 2),
            'reasons': reasons,
            'signals': {
                'stock': stock,
                'sales_7d': qty_7,
                'sales_30d': qty_30,
                'inbox_mentions': mentions,
            },
        })

    scored.sort(key=lambda x: x['score'], reverse=True)
    return scored[:limit]
