import * as React from 'react';
import type { Metadata } from 'next';
import { OrdersView } from '@/components/admin/orders/OrdersView';

export const metadata: Metadata = {
  title: 'Orders',
};

export default function OrdersPage() {
  return (
    <React.Suspense
      fallback={<div className="p-8 text-center text-fg-muted">Loading orders...</div>}
    >
      <OrdersView />
    </React.Suspense>
  );
}
