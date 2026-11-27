'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/admin/ui/PageHeader';
import { Tabs } from '@/components/admin/ui/Tabs';
import { Toolbar } from '@/components/admin/ui/Toolbar';
import { Select } from '@/components/ui/Select';
import { Input } from '@/components/ui/Input';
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
import { ordersQuerySpec, parseOrdersQuery, type OrderFilterQuery } from './orders-query';
import type { AdminOrderListItem, AdminOrderList } from '@/lib/admin/types';

export function OrdersView() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const query = React.useMemo<OrderFilterQuery>(() => {
    return parseOrdersQuery(new URLSearchParams(searchParams.toString()));
  }, [searchParams]);

  const [data, setData] = React.useState<AdminOrderList | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [dateError, setDateError] = React.useState<string | null>(null);

  const updateQuery = React.useCallback(
    (patch: Partial<OrderFilterQuery>) => {
      const next = withFilter(query, patch);
      const searchStr = writeListQuery(next, ordersQuerySpec);
      router.replace(`/admin/orders${searchStr ? `?${searchStr}` : ''}`, { scroll: false });
    },
    [query, router],
  );

  const isInvalidDateRange = Boolean(query.from && query.to && query.from > query.to);

  React.useEffect(() => {
    if (isInvalidDateRange) {
      setDateError('The start date must be before the end date.');
      setLoading(false);
      return;
    }

    setDateError(null);
    let active = true;

    adminApi.orders
      .list({
        q: query.q || undefined,
        status: query.status && query.status !== 'all' ? query.status : undefined,
        paymentStatus:
          query.paymentStatus && query.paymentStatus !== 'all' ? query.paymentStatus : undefined,
        from: query.from || undefined,
        to: query.to || undefined,
        sort: query.sort || 'placed-desc',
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
  }, [
    query.q,
    query.status,
    query.paymentStatus,
    query.from,
    query.to,
    query.sort,
    query.page,
    query.pageSize,
    isInvalidDateRange,
  ]);

  const hasFilters = Boolean(
    query.q ||
      (query.status && query.status !== 'all') ||
      (query.paymentStatus && query.paymentStatus !== 'all') ||
      query.from ||
      query.to,
  );

  const columns = React.useMemo<Column<AdminOrderListItem>[]>(() => {
    return [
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
  }, []);

  const handlePageChange = (newPage: number) => {
    const next = { ...query, page: newPage };
    const searchStr = writeListQuery(next, ordersQuerySpec);
    router.replace(`/admin/orders${searchStr ? `?${searchStr}` : ''}`, { scroll: false });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Orders"
        description="View and manage store orders, fulfillment and payments."
      />

      {/* Status quick tabs */}
      <Tabs
        value={query.status || 'all'}
        onValueChange={(val) => updateQuery({ status: val as OrderFilterQuery['status'] })}
        tabs={[
          { value: 'all', label: 'All' },
          { value: 'placed', label: 'Placed' },
          { value: 'processing', label: 'Processing' },
          { value: 'shipped', label: 'Shipped' },
          { value: 'delivered', label: 'Delivered' },
          { value: 'cancelled', label: 'Cancelled' },
        ]}
      />

      {/* Toolbar filters */}
      <div className="space-y-2">
        <Toolbar
          search={{
            value: query.q || '',
            onChange: (val) => updateQuery({ q: val || undefined }),
            placeholder: 'Search by order number, email or name',
          }}
        >
          {/* Payment filter */}
          <div className="w-40 sm:w-44">
            <Select
              aria-label="Payment status"
              value={query.paymentStatus || 'all'}
              onChange={(e) =>
                updateQuery({
                  paymentStatus: (e.target.value as OrderFilterQuery['paymentStatus']) || undefined,
                })
              }
              className="h-10 text-body"
            >
              <option value="all">Any payment</option>
              <option value="pending">Payment pending</option>
              <option value="paid">Paid</option>
              <option value="refunded">Refunded</option>
            </Select>
          </div>

          {/* Date from */}
          <div className="flex items-center gap-1.5">
            <label htmlFor="filter-from" className="text-caption text-fg-muted shrink-0">
              From
            </label>
            <Input
              id="filter-from"
              type="date"
              value={query.from || ''}
              onChange={(e) => updateQuery({ from: e.target.value || undefined })}
              className="h-10 text-body-sm w-36"
            />
          </div>

          {/* Date to */}
          <div className="flex items-center gap-1.5">
            <label htmlFor="filter-to" className="text-caption text-fg-muted shrink-0">
              To
            </label>
            <Input
              id="filter-to"
              type="date"
              value={query.to || ''}
              onChange={(e) => updateQuery({ to: e.target.value || undefined })}
              className="h-10 text-body-sm w-36"
            />
          </div>

          {/* Sort filter */}
          <div className="w-36 sm:w-40">
            <Select
              aria-label="Sort orders"
              value={query.sort || 'placed-desc'}
              onChange={(e) =>
                updateQuery({ sort: e.target.value as OrderFilterQuery['sort'] })
              }
              className="h-10 text-body"
            >
              <option value="placed-desc">Newest</option>
              <option value="placed-asc">Oldest</option>
              <option value="total-desc">Highest total</option>
            </Select>
          </div>
        </Toolbar>

        {dateError && (
          <p className="text-caption text-danger" role="alert">
            {dateError}
          </p>
        )}
      </div>

      {error ? (
        <Banner tone="danger" title="Could not load orders">
          {error}
        </Banner>
      ) : null}

      {/* Main Table / Empty State */}
      {!loading && data && data.items.length === 0 ? (
        hasFilters ? (
          <div className="rounded-lg border border-border bg-surface p-12 text-center space-y-4">
            <p className="text-body text-fg-muted">Nothing matches these filters.</p>
            <Button variant="secondary" onClick={() => router.replace('/admin/orders')}>
              Clear filters
            </Button>
          </div>
        ) : (
          <EmptyState
            title="No orders yet."
            description="When customers place orders, they will appear here."
          />
        )
      ) : (
        <div className="space-y-4">
          <DataTable
            columns={columns}
            rows={data?.items || []}
            rowKey={(r) => r.number}
            caption="Orders"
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
