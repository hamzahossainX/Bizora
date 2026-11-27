import * as React from 'react';
import type { Metadata } from 'next';
import { CustomersView } from '@/components/admin/customers/CustomersView';

export const metadata: Metadata = {
  title: 'Customers',
};

export default function CustomersPage() {
  return (
    <React.Suspense
      fallback={<div className="p-8 text-center text-fg-muted">Loading customers...</div>}
    >
      <CustomersView />
    </React.Suspense>
  );
}
