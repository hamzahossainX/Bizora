import * as React from 'react';
import type { Metadata } from 'next';
import { CustomerDetailView } from '@/components/admin/customers/CustomerDetailView';

export const metadata: Metadata = {
  title: 'Customer',
};

export default async function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  return (
    <React.Suspense
      fallback={<div className="p-8 text-center text-fg-muted">Loading customer...</div>}
    >
      <CustomerDetailView id={id} />
    </React.Suspense>
  );
}
