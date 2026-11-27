import type { QuerySpec } from '@/lib/admin/query';
import type { AdminOrderListQuery } from '@/lib/admin/types';
import { readListQuery } from '@/lib/admin/query';

export const ordersQuerySpec: QuerySpec = [
  { key: 'q', type: 'string', default: '' },
  {
    key: 'status',
    type: 'enum',
    allowed: ['all', 'placed', 'processing', 'shipped', 'delivered', 'cancelled'] as const,
    default: 'all',
  },
  {
    key: 'paymentStatus',
    type: 'enum',
    allowed: ['all', 'pending', 'paid', 'refunded'] as const,
    default: 'all',
  },
  { key: 'from', type: 'string', default: '' },
  { key: 'to', type: 'string', default: '' },
  {
    key: 'sort',
    type: 'enum',
    allowed: ['placed-desc', 'placed-asc', 'total-desc'] as const,
    default: 'placed-desc',
  },
  { key: 'page', type: 'int', default: 1 },
  { key: 'pageSize', type: 'intEnum', allowed: [25, 50, 100] as const, default: 25 },
];

export type OrderFilterQuery = AdminOrderListQuery & Record<string, unknown>;

export function parseOrdersQuery(params: URLSearchParams): OrderFilterQuery {
  const q = readListQuery<OrderFilterQuery>(params, ordersQuerySpec);
  if (q.from && !/^\d{4}-\d{2}-\d{2}$/.test(q.from)) {
    delete q.from;
  }
  if (q.to && !/^\d{4}-\d{2}-\d{2}$/.test(q.to)) {
    delete q.to;
  }
  return q;
}
