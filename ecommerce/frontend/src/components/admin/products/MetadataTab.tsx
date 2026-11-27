'use client';

import * as React from 'react';
import { MetadataPanel } from '@/components/admin/ui/MetadataPanel';
import { JsonViewer } from '@/components/admin/ui/JsonViewer';
import { SectionCard } from '@/components/admin/ui/SectionCard';
import { formatDateTime } from '@/lib/admin/format';
import type { AdminProduct } from '@/lib/admin/types';
import type { KeyValueItem } from '@/components/admin/ui/KeyValueList';

export interface MetadataTabProps {
  product: AdminProduct;
}

export function MetadataTab({ product }: MetadataTabProps) {
  const totalStock = React.useMemo(() => {
    return product.variants.reduce((sum, v) => sum + v.availableQuantity, 0);
  }, [product.variants]);

  const items: KeyValueItem[] = [
    {
      label: 'Product ID',
      value: product.id,
      mono: true,
      copy: product.id,
    },
    {
      label: 'Slug',
      value: product.slug,
      mono: true,
      copy: product.slug,
    },
    {
      label: 'Default variant ID',
      value: product.defaultVariantId || '—',
      mono: true,
      copy: product.defaultVariantId || undefined,
    },
    {
      label: 'Variants',
      value: String(product.variants.length),
      mono: true,
    },
    {
      label: 'Total stock',
      value: String(totalStock),
      mono: true,
    },
    {
      label: 'Images',
      value: String(product.images.length),
      mono: true,
    },
    {
      label: 'Position',
      value: String(product.position ?? 0),
      mono: true,
    },
    {
      label: 'Created',
      value: formatDateTime(product.createdAt),
    },
    {
      label: 'Updated',
      value: formatDateTime(product.updatedAt),
    },
  ];

  const storefrontUrl = `/products/${product.slug}`;

  return (
    <div className="space-y-6">
      <MetadataPanel
        items={items}
        raw={product}
        storefrontUrl={storefrontUrl}
      />

      <SectionCard title="Variants Data">
        <JsonViewer
          title="Variants JSON"
          value={product.variants}
          defaultOpen={false}
        />
      </SectionCard>
    </div>
  );
}
