'use client';

import * as React from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/admin/ui/PageHeader';
import { SectionCard } from '@/components/admin/ui/SectionCard';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/admin/ui/Textarea';
import { Button } from '@/components/ui/Button';
import { StatusPill } from '@/components/admin/ui/StatusPill';
import { MetadataPanel } from '@/components/admin/ui/MetadataPanel';
import { Banner } from '@/components/admin/ui/Banner';
import { useConfirm } from '@/components/admin/ui/ConfirmDialog';
import { useMetaStore } from '@/stores/admin/meta-store';
import { useStaffStore } from '@/stores/admin/staff-store';
import { toast } from '@/stores/admin/toast-store';
import { adminApi } from '@/lib/admin/browser';
import { toAdminMessage } from '@/lib/admin/errors';
import { isApiError } from '@/lib/api/errors';
import { formatDateTime } from '@/lib/admin/format';
import { formatMoney } from '@/lib/format/money';
import { statusPill } from '@/lib/admin/status';
import {
  allowedStatuses,
  allowedPaymentStatuses,
  describeEvent,
  isFinal,
} from '@/lib/admin/orders';
import type { AdminOrder } from '@/lib/admin/types';

export interface OrderDetailViewProps {
  number: string;
}

export function OrderDetailView({ number }: OrderDetailViewProps) {
  const staff = useStaffStore((s) => s.staff);
  const isViewer = staff?.role === 'viewer';
  const { confirm } = useConfirm();

  const meta = useMetaStore((s) => s.meta);
  const loadMeta = useMetaStore((s) => s.load);

  const [order, setOrder] = React.useState<AdminOrder | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [staleError, setStaleError] = React.useState(false);

  // Update card state
  const [selectedStatus, setSelectedStatus] = React.useState<string>('');
  const [selectedPayment, setSelectedPayment] = React.useState<string>('');
  const [staffNote, setStaffNote] = React.useState<string>('');
  const [updating, setUpdating] = React.useState(false);

  const [reloadKey, setReloadKey] = React.useState(0);
  const fetchOrder = React.useCallback(() => {
    setReloadKey((k) => k + 1);
  }, []);

  React.useEffect(() => {
    let active = true;
    adminApi.orders
      .get(number)
      .then((res) => {
        if (!active) return;
        setOrder(res);
        setSelectedStatus(res.status);
        setSelectedPayment(res.paymentStatus);
        setStaffNote(res.staffNote || '');
        setError(null);
        setStaleError(false);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(toAdminMessage(err));
        setLoading(false);
      });

    loadMeta();

    return () => {
      active = false;
    };
  }, [number, reloadKey, loadMeta]);

  if (loading && !order) {
    return (
      <div className="space-y-6">
        <PageHeader title={`Order ${number}`} description="Loading order details..." />
        <div className="p-8 text-center text-fg-muted bg-surface rounded-lg border border-border">
          Loading order...
        </div>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="space-y-6">
        <PageHeader title={`Order ${number}`} description="Order details" />
        <Banner tone="danger" title="Could not load order">
          {error || 'Order not found.'}
        </Banner>
        <Button asChild variant="secondary">
          <Link href="/admin/orders">Back to orders</Link>
        </Button>
      </div>
    );
  }

  const effectiveMeta = meta || {
    maxUploadBytes: 5242880,
    allowedImageTypes: ['image/jpeg', 'image/png', 'image/webp'],
    maxImagesPerProduct: 12,
    badges: [],
    orderStatusTransitions: {
      placed: ['processing', 'cancelled'],
      processing: ['shipped', 'cancelled'],
      shipped: ['delivered'],
      delivered: [],
      cancelled: [],
    },
    paymentStatusTransitions: {
      pending: ['paid'],
      paid: ['refunded'],
      refunded: [],
    },
  };

  const nextStatuses = allowedStatuses(order, effectiveMeta);
  const nextPayments = allowedPaymentStatuses(order, effectiveMeta);
  const orderIsFinal = isFinal(order, effectiveMeta);

  const statusChanged = selectedStatus !== order.status;
  const paymentChanged = selectedPayment !== order.paymentStatus;
  const noteChanged = staffNote.trim() !== (order.staffNote || '');
  const isDirty = statusChanged || paymentChanged || noteChanged;

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDirty || updating || isViewer) return;

    if (selectedStatus === 'cancelled' && order.status !== 'cancelled') {
      const ok = await confirm({
        title: 'Cancel this order?',
        body: "Its items go back into stock. This can't be undone.",
        confirmLabel: 'Cancel order',
        tone: 'danger',
      });
      if (!ok) return;
    }

    setUpdating(true);

    const patch: {
      status?: string;
      paymentStatus?: string;
      staffNote?: string | null;
    } = {};

    if (statusChanged) patch.status = selectedStatus;
    if (paymentChanged) patch.paymentStatus = selectedPayment;
    if (noteChanged) patch.staffNote = staffNote.trim() || null;

    try {
      const updated = await adminApi.orders.update(order.number, patch, order.updatedAt);
      setOrder(updated);
      setSelectedStatus(updated.status);
      setSelectedPayment(updated.paymentStatus);
      setStaffNote(updated.staffNote || '');
      toast.success('Order updated');
    } catch (err: unknown) {
      if (isApiError(err)) {
        if (err.code === 'INVALID_TRANSITION') {
          toast.error("This change isn't allowed from the current status.");
          fetchOrder();
          return;
        }
        if (err.code === 'STALE_WRITE') {
          setStaleError(true);
          return;
        }
      }
      toast.error(toAdminMessage(err));
    } finally {
      setUpdating(false);
    }
  };

  const currentStatusLabel = `${statusPill('order', order.status).label} (current)`;
  const currentPaymentLabel = `${statusPill('payment', order.paymentStatus).label} (current)`;

  const metadataItems = [
    { label: 'Order ID', value: order.id, copyable: true },
    { label: 'Number', value: order.number, copyable: true },
    { label: 'Customer ID', value: order.customerId || 'Guest', copyable: !!order.customerId },
    { label: 'Placed', value: formatDateTime(order.placedAt) },
    { label: 'Updated', value: formatDateTime(order.updatedAt) },
  ];

  const sortedHistory = [...order.history].reverse();

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Order ${order.number}`}
        description={`Placed on ${formatDateTime(order.placedAt)}`}
        actions={
          <div className="flex items-center gap-2">
            <StatusPill kind="order" value={order.status} />
            <StatusPill kind="payment" value={order.paymentStatus} />
          </div>
        }
      />

      {staleError && (
        <Banner
          tone="warning"
          title="Stale version"
          action={
            <Button size="sm" onClick={fetchOrder}>
              Load latest
            </Button>
          }
        >
          Someone else changed this while you were editing. Review the latest version.
        </Banner>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left 2 cols: items, update card, timeline */}
        <div className="space-y-6 lg:col-span-2">
          {/* Update order card */}
          {!isViewer && (
            <SectionCard title="Update order">
              {orderIsFinal ? (
                <p className="text-body text-fg-muted">
                  This order is complete. No further changes.
                </p>
              ) : (
                <form onSubmit={handleUpdate} className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {/* Status select */}
                    <div className="space-y-1.5">
                      <label
                        htmlFor="order-status-select"
                        className="text-caption font-medium text-fg"
                      >
                        Order Status
                      </label>
                      <Select
                        id="order-status-select"
                        aria-label="Order Status"
                        value={selectedStatus}
                        onChange={(e) => setSelectedStatus(e.target.value)}
                        disabled={updating}
                      >
                        <option value={order.status} disabled>
                          {currentStatusLabel}
                        </option>
                        {nextStatuses.map((st) => (
                          <option key={st} value={st}>
                            {statusPill('order', st).label}
                          </option>
                        ))}
                      </Select>
                    </div>

                    {/* Payment select */}
                    <div className="space-y-1.5">
                      <label
                        htmlFor="order-payment-select"
                        className="text-caption font-medium text-fg"
                      >
                        Payment Status
                      </label>
                      <Select
                        id="order-payment-select"
                        aria-label="Payment Status"
                        value={selectedPayment}
                        onChange={(e) => setSelectedPayment(e.target.value)}
                        disabled={updating}
                      >
                        <option value={order.paymentStatus} disabled>
                          {currentPaymentLabel}
                        </option>
                        {nextPayments.map((p) => (
                          <option key={p} value={p}>
                            {statusPill('payment', p).label}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>

                  {/* Staff note */}
                  <div className="space-y-1.5">
                    <label htmlFor="staff-note" className="text-caption font-medium text-fg">
                      Note for staff
                    </label>
                    <Textarea
                      id="staff-note"
                      value={staffNote}
                      onChange={(e) => setStaffNote(e.target.value)}
                      placeholder="Add an internal note..."
                      rows={3}
                      maxLength={1000}
                      disabled={updating}
                    />
                  </div>

                  <div className="flex justify-end">
                    <Button type="submit" disabled={!isDirty || updating}>
                      {updating ? 'Updating...' : 'Update order'}
                    </Button>
                  </div>
                </form>
              )}
            </SectionCard>
          )}

          {/* Items card */}
          <SectionCard title="Items">
            <div className="divide-y divide-border">
              {order.lines.map((line) => (
                <div key={line.id} className="flex items-center justify-between py-3">
                  <div className="min-w-0 pr-4">
                    <p className="font-medium text-body text-fg truncate">{line.productName}</p>
                    <p className="text-caption text-fg-muted truncate">
                      {line.variantTitle} {line.sku ? `• SKU: ${line.sku}` : ''}
                    </p>
                    <p className="text-caption text-fg-muted">
                      Qty: {line.quantity} × {formatMoney(line.unitPrice)}
                    </p>
                  </div>
                  <span className="font-mono font-medium text-body text-fg shrink-0">
                    {formatMoney(line.lineTotal)}
                  </span>
                </div>
              ))}
            </div>

            <div className="pt-4 border-t border-border space-y-1.5 text-body-sm">
              <div className="flex justify-between text-fg-muted">
                <span>Subtotal</span>
                <span className="font-mono">{formatMoney(order.subtotal)}</span>
              </div>
              <div className="flex justify-between text-fg-muted">
                <span>Shipping ({order.shippingMethod.label})</span>
                <span className="font-mono">{formatMoney(order.shipping)}</span>
              </div>
              <div className="flex justify-between text-fg-muted">
                <span>Tax</span>
                <span className="font-mono">{formatMoney(order.tax)}</span>
              </div>
              <div className="flex justify-between font-medium text-body text-fg pt-2 border-t border-border">
                <span>Total</span>
                <span className="font-mono">{formatMoney(order.total)}</span>
              </div>
            </div>
          </SectionCard>

          {/* Timeline card */}
          <SectionCard title="Timeline">
            <ol className="relative border-l border-border ml-3 space-y-6">
              {sortedHistory.map((event, idx) => (
                <li key={idx} className="ml-6">
                  <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border border-surface bg-border" />
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-body-sm font-medium text-fg">{describeEvent(event)}</p>
                    <time className="text-caption text-fg-muted">{formatDateTime(event.at)}</time>
                  </div>
                  {event.note && (
                    <div className="mt-2 rounded bg-surface-2 p-3 text-body-sm text-fg">
                      {event.note}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </SectionCard>
        </div>

        {/* Right col: customer & metadata */}
        <div className="space-y-6">
          {/* Customer card */}
          <SectionCard
            title="Customer"
            actions={
              order.customerId ? (
                <Link
                  href={`/admin/customers/${order.customerId}`}
                  className="text-caption font-medium text-accent hover:underline"
                >
                  View customer
                </Link>
              ) : undefined
            }
          >
            <div className="space-y-4 text-body-sm">
              <div>
                <p className="font-medium text-fg">
                  {order.shippingAddress.firstName} {order.shippingAddress.lastName}
                </p>
                <p className="text-fg-muted">{order.email}</p>
                <p className="text-fg-muted">{order.phone}</p>
                {!order.customerId && (
                  <span className="inline-block mt-2 rounded bg-surface-2 px-2 py-0.5 text-caption font-medium text-fg-muted">
                    Guest checkout
                  </span>
                )}
              </div>

              <div className="border-t border-border pt-3">
                <p className="font-medium text-caption text-fg-muted uppercase tracking-wider mb-1">
                  Delivery Address
                </p>
                <p className="text-fg">{order.shippingAddress.line1}</p>
                {order.shippingAddress.line2 && (
                  <p className="text-fg">{order.shippingAddress.line2}</p>
                )}
                <p className="text-fg">
                  {order.shippingAddress.city}, {order.shippingAddress.postalCode}
                </p>
                <p className="text-fg">{order.shippingAddress.countryCode}</p>
              </div>

              <div className="border-t border-border pt-3">
                <p className="font-medium text-caption text-fg-muted uppercase tracking-wider mb-1">
                  Payment Method
                </p>
                <p className="text-fg">{order.paymentMethod.label}</p>
              </div>
            </div>
          </SectionCard>

          {/* MetadataPanel */}
          <MetadataPanel
            items={metadataItems}
            raw={order}
            storefrontUrl={`/account/orders/${order.number}`}
          />
        </div>
      </div>
    </div>
  );
}
