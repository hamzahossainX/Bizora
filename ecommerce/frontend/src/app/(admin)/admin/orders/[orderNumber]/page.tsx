import * as React from 'react';
import type { Metadata } from 'next';
import { OrderDetailView } from '@/components/admin/orders/OrderDetailView';

export const metadata: Metadata = {
  title: 'Order',
};

export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ orderNumber: string }>;
}) {
  const { orderNumber } = await params;

  return (
    <React.Suspense fallback={<div className="p-8 text-fg-muted">Loading order...</div>}>
      <OrderDetailView number={orderNumber} />
    </React.Suspense>
  );
}
