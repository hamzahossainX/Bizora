'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/admin/ui/PageHeader';
import { Toolbar } from '@/components/admin/ui/Toolbar';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/admin/ui/DataTable';
import { Pager } from '@/components/admin/ui/Pager';
import { StatusPill } from '@/components/admin/ui/StatusPill';
import { EmptyState } from '@/components/admin/ui/EmptyState';
import { Banner } from '@/components/admin/ui/Banner';
import { adminApi } from '@/lib/admin/browser';
import { toAdminMessage } from '@/lib/admin/errors';
import { formatDateTime } from '@/lib/admin/format';
import { formatMoney } from '@/lib/format/money';
import { writeListQuery, withFilter } from '@/lib/admin/query';
import {
  customersQuerySpec,
  parseCustomersQuery,
  type CustomerFilterQuery,
} from './customers-query';
import type { AdminCustomerListItem, AdminCustomerList } from '@/lib/admin/types';

export function CustomersView() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const query = React.useMemo<CustomerFilterQuery>(() => {
    return parseCustomersQuery(new URLSearchParams(searchParams.toString()));
  }, [searchParams]);

  const [data, setData] = React.useState<AdminCustomerList | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const updateQuery = React.useCallback(
    (patch: Partial<CustomerFilterQuery>) => {
      const next = withFilter(query, patch);
      const searchStr = writeListQuery(next, customersQuerySpec);
      router.replace(`/admin/customers${searchStr ? `?${searchStr}` : ''}`, { scroll: false });
    },
    [query, router],
  );

  React.useEffect(() => {
    let active = true;

    adminApi.customers
      .list({
        q: query.q || undefined,
        sort: query.sort || 'created-desc',
        page: query.page || 1,
        pageSize: query.pageSize || 25,
      })
      .then((res) => {
        if (!active) return;
        setData(res);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(toAdminMessage(err));
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [query.q, query.sort, query.page, query.pageSize]);

  const hasFilters = Boolean(query.q);

  const columns: Column<AdminCustomerListItem>[] = [
    {
      id: 'name',
      header: 'Customer',
      cell: (row) => (
        <Link
          href={`/admin/customers/${row.id}`}
          className="font-medium text-fg hover:text-accent hover:underline"
        >
          {row.firstName} {row.lastName}
        </Link>
      ),
    },
    {
      id: 'email',
      header: 'Email',
      cell: (row) => <span className="text-body-sm text-fg-muted">{row.email}</span>,
    },
    {
      id: 'orderCount',
      header: 'Orders',
      cell: (row) => <span className="tabular-nums text-body-sm">{row.orderCount}</span>,
    },
    {
      id: 'totalSpent',
      header: 'Total spent',
      cell: (row) => (
        <span className="font-mono text-body-sm">{formatMoney(row.totalSpent)}</span>
      ),
    },
    {
      id: 'lastOrderAt',
      header: 'Last order',
      cell: (row) => (
        <span className="text-body-sm text-fg-muted">
          {row.lastOrderAt ? formatDateTime(row.lastOrderAt) : '—'}
        </span>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      cell: (row) => <StatusPill kind="account" value={row.isActive} />,
    },
  ];

  const handlePageChange = (newPage: number) => {
    const next = { ...query, page: newPage };
    const searchStr = writeListQuery(next, customersQuerySpec);
    router.replace(`/admin/customers${searchStr ? `?${searchStr}` : ''}`, { scroll: false });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers"
        description="View registered customers and their purchase history."
      />

      {/* Toolbar filters */}
      <Toolbar
        search={{
          value: query.q || '',
          onChange: (val) => updateQuery({ q: val || undefined }),
          placeholder: 'Search by name or email',
        }}
      >
        <div className="w-40 sm:w-44">
          <Select
            aria-label="Sort customers"
            value={query.sort || 'created-desc'}
            onChange={(e) =>
              updateQuery({ sort: e.target.value as CustomerFilterQuery['sort'] })
            }
            className="h-10 text-body"
          >
            <option value="created-desc">Newest</option>
            <option value="spent-desc">Highest spend</option>
            <option value="name-asc">Name (A–Z)</option>
          </Select>
        </div>
      </Toolbar>

      {error ? (
        <Banner tone="danger" title="Could not load customers">
          {error}
        </Banner>
      ) : null}

      {/* Main Table / Empty State */}
      {!loading && data && data.items.length === 0 ? (
        hasFilters ? (
          <div className="rounded-lg border border-border bg-surface p-12 text-center space-y-4">
            <p className="text-body text-fg-muted">Nothing matches these filters.</p>
            <Button variant="secondary" onClick={() => router.replace('/admin/customers')}>
              Clear filters
            </Button>
          </div>
        ) : (
          <EmptyState
            title="No customers yet."
            description="When customers create accounts, they will appear here."
          />
        )
      ) : (
        <div className="space-y-4">
          <DataTable
            columns={columns}
            rows={data?.items || []}
            rowKey={(r) => r.id}
            caption="Customers"
            loading={loading}
          />

          {data && data.totalItems > data.pageSize && (
            <Pager
              page={data.page}
              pageSize={data.pageSize}
              totalItems={data.totalItems}
              onPageChange={handlePageChange}
            />
          )}
        </div>
      )}
    </div>
  );
}
