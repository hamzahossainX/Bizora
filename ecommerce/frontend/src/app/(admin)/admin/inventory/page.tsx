import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { InventoryView } from '@/components/admin/inventory/InventoryView';

export const metadata: Metadata = {
  title: 'Inventory',
};

export default function AdminInventoryPage() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-caption text-fg-muted">Loading inventory...</div>
      }
    >
      <InventoryView />
    </Suspense>
  );
}
