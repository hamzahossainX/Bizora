import * as React from 'react';
import type { Metadata } from 'next';
import { ProductEditor } from '@/components/admin/products/ProductEditor';

export const metadata: Metadata = {
  title: 'Edit product',
};

export default async function AdminEditProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <React.Suspense fallback={<div className="p-8 text-fg-muted">Loading product…</div>}>
      <ProductEditor mode="edit" id={id} />
    </React.Suspense>
  );
}
