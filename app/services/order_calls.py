"""
Order confirmation call hook (default OFF).
Provides VoiceProvider interface, MockVoiceProvider, and un-wired DialyraVoiceProvider stub.
"""
from __future__ import annotations

from typing import Any

from django.utils import timezone

from app.models import BackgroundJob, Business, Call, Order
from app.services.autopilot_config import feature_enabled, get_feature_config


class VoiceProvider:
    def place_confirmation_call(self, business: Business, order: Order, config: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError


class MockVoiceProvider(VoiceProvider):
    def place_confirmation_call(self, business: Business, order: Order, config: dict[str, Any]) -> dict[str, Any]:
        call = Call.objects.create(
            business=business,
            customer=order.customer,
            direction='OUTGOING',
            status='COMPLETED',
            started_at=timezone.now(),
            ended_at=timezone.now(),
            duration_seconds=18,
        )
        return {'provider': 'mock', 'call_id': call.id, 'status': 'COMPLETED'}


class DialyraVoiceProvider(VoiceProvider):
    def place_confirmation_call(self, business: Business, order: Order, config: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError('Dialyra order confirmation adapter is not wired yet (see AUTOPILOT_DECISIONS.md).')


def enqueue_order_confirmation_call(business: Business, order: Order) -> BackgroundJob | None:
    if not feature_enabled(business, 'order_calls'):
        return None
    return BackgroundJob.objects.create(
        business=business,
        kind='confirm_order_call',
        payload={'order_id': order.id},
    )


def run_confirm_order_call_job(business: Business, payload: dict[str, Any]) -> dict[str, Any]:
    if not feature_enabled(business, 'order_calls'):
        return {'skipped': True, 'reason': 'order_calls disabled'}
    order = Order.objects.filter(business=business, pk=payload.get('order_id')).first()
    if not order:
        return {'skipped': True, 'reason': 'Order not found'}
    cfg = get_feature_config(business, 'order_calls')
    provider_name = cfg.get('provider', 'mock')
    provider: VoiceProvider = DialyraVoiceProvider() if provider_name == 'dialyra' else MockVoiceProvider()
    return provider.place_confirmation_call(business, order, cfg)
