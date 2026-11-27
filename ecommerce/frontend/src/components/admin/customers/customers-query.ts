import type { QuerySpec } from '@/lib/admin/query';
import type { AdminCustomerListQuery } from '@/lib/admin/types';
import { readListQuery } from '@/lib/admin/query';

export const customersQuerySpec: QuerySpec = [
  { key: 'q', type: 'string', default: '' },
  {
    key: 'sort',
    type: 'enum',
    allowed: ['created-desc', 'spent-desc', 'name-asc'] as const,
    default: 'created-desc',
  },
  { key: 'page', type: 'int', default: 1 },
  { key: 'pageSize', type: 'intEnum', allowed: [25, 50, 100] as const, default: 25 },
];

export type CustomerFilterQuery = AdminCustomerListQuery & Record<string, unknown>;

export function parseCustomersQuery(params: URLSearchParams): CustomerFilterQuery {
  return readListQuery<CustomerFilterQuery>(params, customersQuerySpec);
}
