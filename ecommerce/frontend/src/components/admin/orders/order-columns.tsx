import * as React from 'react';
import Link from 'next/link';
import type { Column } from '@/components/admin/ui/DataTable';
import { StatusPill } from '@/components/admin/ui/StatusPill';
import { formatDateTime } from '@/lib/admin/format';
import { formatMoney } from '@/lib/format/money';
import type { AdminOrderListItem } from '@/lib/admin/types';

export const orderColumns: Column<AdminOrderListItem>[] = [
  {
    id: 'number',
    header: 'Order',
    cell: (row) => (
      <Link
        href={`/admin/orders/${row.number}`}
        className="font-mono font-medium text-accent hover:underline"
      >
        {row.number}
      </Link>
    ),
  },
  {
    id: 'placedAt',
    header: 'Date',
    cell: (row) => (
      <span className="text-body-sm text-fg-muted">{formatDateTime(row.placedAt)}</span>
    ),
  },
  {
    id: 'customer',
    header: 'Customer',
    cell: (row) => (
      <div className="min-w-0">
        <p className="font-medium text-body-sm text-fg truncate">{row.customer.name}</p>
        <p className="text-caption text-fg-muted truncate">{row.customer.email}</p>
      </div>
    ),
  },
  {
    id: 'total',
    header: 'Total',
    cell: (row) => <span className="font-mono text-body-sm">{formatMoney(row.total)}</span>,
  },
  {
    id: 'status',
    header: 'Status',
    cell: (row) => <StatusPill kind="order" value={row.status} />,
  },
  {
    id: 'paymentStatus',
    header: 'Payment',
    cell: (row) => <StatusPill kind="payment" value={row.paymentStatus} />,
  },
  {
    id: 'itemCount',
    header: 'Items',
    cell: (row) => (
      <span className="text-body-sm text-fg-muted">
        {row.itemCount} {row.itemCount === 1 ? 'item' : 'items'}
      </span>
    ),
  },
];
