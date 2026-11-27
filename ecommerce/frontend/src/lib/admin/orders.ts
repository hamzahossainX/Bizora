import type { AdminMeta, AdminOrder, OrderEvent } from '@/lib/admin/types';
import { statusPill } from '@/lib/admin/status';

export function allowedStatuses(
  order: Pick<AdminOrder, 'status'>,
  meta: Pick<AdminMeta, 'orderStatusTransitions'>,
): string[] {
  if (!meta?.orderStatusTransitions) return [];
  return meta.orderStatusTransitions[order.status] ?? [];
}

export function allowedPaymentStatuses(
  order: Pick<AdminOrder, 'paymentStatus'>,
  meta: Pick<AdminMeta, 'paymentStatusTransitions'>,
): string[] {
  if (!meta?.paymentStatusTransitions) return [];
  return meta.paymentStatusTransitions[order.paymentStatus] ?? [];
}

export function describeEvent(e: Pick<OrderEvent, 'type' | 'from' | 'to' | 'by'>): string {
  const bySuffix = e.by ? ` by ${e.by}` : '';

  if (e.type === 'placed') {
    return 'Placed by Customer';
  }

  if (e.type === 'status') {
    const fromLabel = e.from ? statusPill('order', e.from).label : '';
    const toLabel = e.to ? statusPill('order', e.to).label : '';
    return `Status changed from ${fromLabel} to ${toLabel}${bySuffix}`;
  }

  if (e.type === 'payment') {
    const toLabel = e.to ? statusPill('payment', e.to).label : '';
    return `Payment marked ${toLabel}${bySuffix}`;
  }

  if (e.type === 'note') {
    return `Note added${bySuffix}`;
  }

  return 'Event recorded';
}

export function isFinal(
  order: Pick<AdminOrder, 'status' | 'paymentStatus'>,
  meta: Pick<AdminMeta, 'orderStatusTransitions' | 'paymentStatusTransitions'>,
): boolean {
  return (
    allowedStatuses(order, meta).length === 0 && allowedPaymentStatuses(order, meta).length === 0
  );
}
