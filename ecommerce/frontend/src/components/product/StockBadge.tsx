import * as React from 'react';
import { Badge } from '@/components/ui/Badge';
import type { StockStatus } from '@/lib/api/types';

export default function StockBadge({ status }: { status: StockStatus }) {
  const config = {
    in_stock: { variant: 'success' as const, label: 'In stock' },
    low_stock: { variant: 'warning' as const, label: 'Low stock — order soon' },
    out_of_stock: { variant: 'danger' as const, label: 'Sold out' },
  }[status];

  return (
    <div data-testid="stock-badge">
      <Badge variant={config.variant}>{config.label}</Badge>
    </div>
  );
}
