import type { QuerySpec } from '@/lib/admin/query';
import type { AdminProductListQuery } from '@/lib/admin/types';

export const productsQuerySpec: QuerySpec = [
  { key: 'q', type: 'string', default: '' },
  { key: 'category', type: 'string', default: '' },
  {
    key: 'status',
    type: 'enum',
    allowed: ['all', 'active', 'archived'] as const,
    default: 'all',
  },
  {
    key: 'stock',
    type: 'enum',
    allowed: ['in_stock', 'low_stock', 'out_of_stock'] as const,
  },
  {
    key: 'sort',
    type: 'enum',
    allowed: ['updated-desc', 'name-asc', 'price-asc', 'price-desc', 'stock-asc'] as const,
    default: 'updated-desc',
  },
  { key: 'page', type: 'int', default: 1 },
  { key: 'pageSize', type: 'intEnum', allowed: [25, 50, 100] as const, default: 25 },
];

export type ProductFilterQuery = AdminProductListQuery & Record<string, unknown>;
