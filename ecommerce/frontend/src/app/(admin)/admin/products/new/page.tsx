import * as React from 'react';
import type { Metadata } from 'next';
import { ProductEditor } from '@/components/admin/products/ProductEditor';

export const metadata: Metadata = {
  title: 'New product',
};

export default function AdminNewProductPage() {
  return (
    <React.Suspense fallback={<div className="p-8 text-fg-muted">Loading product editor…</div>}>
      <ProductEditor mode="create" />
    </React.Suspense>
  );
}
