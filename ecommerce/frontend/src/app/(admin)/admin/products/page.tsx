import * as React from 'react';
import type { Metadata } from 'next';
import { ProductsView } from '@/components/admin/products/ProductsView';

export const metadata: Metadata = {
  title: 'Products',
};

export default function AdminProductsPage() {
  return (
    <React.Suspense fallback={<div className="p-8 text-fg-muted">Loading products…</div>}>
      <ProductsView />
    </React.Suspense>
  );
}
