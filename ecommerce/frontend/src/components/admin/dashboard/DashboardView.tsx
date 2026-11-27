'use client';

import * as React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { adminApi } from '@/lib/admin/browser';
import { handleAdminAuthError } from '@/stores/admin/staff-store';
import { toUserMessage } from '@/lib/admin/errors';
import { formatMoney } from '@/lib/format/money';
import { formatRelative } from '@/lib/admin/format';
import type { Dashboard, AdminOrderListItem, InventoryRow } from '@/lib/admin/types';
import {
  PageHeader,
  StatCard,
  SectionCard,
  BarChart,
  Banner,
  DataTable,
  type Column,
  StatusPill,
} from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';

const RANGES: Array<{ value: '7d' | '30d' | '90d'; label: string }> = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
];

export function DashboardView() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const rangeParam = searchParams.get('range');
  const range: '7d' | '30d' | '90d' =
    rangeParam === '7d' || rangeParam === '90d' ? rangeParam : '30d';

  const [data, setData] = React.useState<Dashboard | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown | null>(null);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.dashboard.get(range);
      setData(res);
    } catch (err) {
      if (!handleAdminAuthError(err)) {
        setError(err);
      }
    } finally {
      setLoading(false);
    }
  }, [range]);

  React.useEffect(() => {
    let active = true;

    async function fetchDashboard() {
      setLoading(true);
      setError(null);
      try {
        const res = await adminApi.dashboard.get(range);
        if (active) {
          setData(res);
        }
      } catch (err) {
        if (active) {
          if (!handleAdminAuthError(err)) {
            setError(err);
          }
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    fetchDashboard();

    return () => {
      active = false;
    };
  }, [range]);

  const handleRangeChange = (nextRange: '7d' | '30d' | '90d') => {
    router.replace(`/admin?range=${nextRange}`, { scroll: false });
  };

  const rangeControl = (
    <div
      role="radiogroup"
      aria-label="Date range"
      className="inline-flex rounded-lg border border-border bg-surface p-1"
    >
      {RANGES.map((opt) => {
        const isChecked = range === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={isChecked}
            onClick={() => handleRangeChange(opt.value)}
            className={cn(
              'rounded-md px-3 py-1.5 text-caption font-medium transition-colors focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2',
              isChecked
                ? 'bg-bg text-fg shadow-xs font-semibold'
                : 'text-fg-muted hover:text-fg hover:bg-surface-2',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );

  const totalStockAlert = data ? data.lowStockCount + data.outOfStockCount : 0;

  const barChartData = React.useMemo(() => {
    if (!data) return [];
    const formatter = new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      timeZone: 'Asia/Dhaka',
    });
    return data.series.map((s) => ({
      label: formatter.format(new Date(s.date)),
      value: s.revenue.amount,
      display: formatMoney(s.revenue),
    }));
  }, [data]);

  const orderColumns = React.useMemo<Column<AdminOrderListItem>[]>(
    () => [
      {
        id: 'order',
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
        id: 'customer',
        header: 'Customer',
        cell: (row) => <span className="truncate">{row.customer.name}</span>,
      },
      {
        id: 'status',
        header: 'Status',
        cell: (row) => <StatusPill kind="order" value={row.status} />,
      },
      {
        id: 'total',
        header: 'Total',
        cell: (row) => <span className="font-mono">{formatMoney(row.total)}</span>,
      },
      {
        id: 'placed',
        header: 'Placed',
        cell: (row) => <span className="text-fg-muted">{formatRelative(row.placedAt)}</span>,
      },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="How the shop is doing."
        actions={rangeControl}
      />

      {error ? (
        <Banner
          tone="danger"
          action={
            <Button variant="secondary" onClick={loadData}>
              Try again
            </Button>
          }
        >
          {toUserMessage(error)}
        </Banner>
      ) : null}

      {totalStockAlert > 0 ? (
        <Banner
          tone="warning"
          action={
            <Link
              href="/admin/inventory"
              className="text-caption font-medium text-fg hover:underline"
            >
              Review inventory
            </Link>
          }
        >
          {`${totalStockAlert} ${totalStockAlert === 1 ? 'variant is' : 'variants are'} low or out of stock.`}
        </Banner>
      ) : null}

      {/* Key Figures */}
      <div
        role="group"
        aria-label="Key figures"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        {loading && !data ? (
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-lg border border-border bg-surface p-6 space-y-3">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-8 w-32" />
            </div>
          ))
        ) : data ? (
          <>
            <StatCard
              label="Revenue"
              value={formatMoney(data.revenue)}
              series={data.series.map((s) => s.revenue.amount)}
            />
            <StatCard
              label="Orders"
              value={String(data.orderCount)}
              series={data.series.map((s) => s.orders)}
            />
            <StatCard label="Average order" value={formatMoney(data.averageOrderValue)} />
            <StatCard label="New customers" value={String(data.newCustomers)} />
          </>
        ) : null}
      </div>

      {/* Revenue BarChart */}
      <SectionCard title="Revenue">
        {loading && !data ? (
          <div className="h-44 w-full flex items-end gap-2 pt-6">
            <Skeleton className="h-full w-full" />
          </div>
        ) : (
          <BarChart data={barChartData} label="Daily revenue" />
        )}
      </SectionCard>

      {/* Two columns: Recent orders and Low stock */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionCard
          title="Recent orders"
          actions={
            <Link
              href="/admin/orders"
              className="text-caption font-medium text-accent hover:underline"
            >
              View all orders
            </Link>
          }
        >
          {loading && !data ? (
            <div className="space-y-3 py-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : data && data.recentOrders.length > 0 ? (
            <DataTable
              caption="Recent orders"
              columns={orderColumns}
              rows={data.recentOrders.slice(0, 5)}
              rowKey={(r) => r.number}
              selectable={false}
            />
          ) : (
            <div className="py-8 text-center text-body text-fg-muted">No orders yet.</div>
          )}
        </SectionCard>

        <SectionCard
          title="Low stock"
          actions={
            <Link
              href="/admin/inventory"
              className="text-caption font-medium text-accent hover:underline"
            >
              Open inventory
            </Link>
          }
        >
          {loading && !data ? (
            <div className="space-y-3 py-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : data && data.lowStock.length > 0 ? (
            <div className="divide-y divide-border -my-2">
              {data.lowStock.map((row: InventoryRow) => (
                <Link
                  key={row.variantId}
                  href={`/admin/products/${row.productId}?tab=variants`}
                  className="flex items-center justify-between gap-3 py-3 px-2 rounded-md hover:bg-surface-2 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {row.image ? (
                      <Image
                        src={row.image.url}
                        alt=""
                        width={40}
                        height={40}
                        className="h-10 w-10 rounded-xs object-cover border border-border shrink-0"
                      />
                    ) : (
                      <div className="h-10 w-10 rounded-xs bg-surface-2 border border-border shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="font-medium text-fg truncate">
                        {row.productName} · {row.variantTitle}
                      </div>
                      <div className="font-mono text-caption text-fg-muted">{row.sku}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-body font-medium">
                      {row.availableQuantity}
                    </span>
                    <StatusPill kind="stock" value={row.stockStatus} />
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="py-8 text-center text-body text-fg-muted">
              Everything is well stocked.
            </div>
          )}
        </SectionCard>
      </div>

      {/* Top products */}
      <SectionCard title="Top products">
        {loading && !data ? (
          <div className="space-y-3 py-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : data && data.topProducts.length > 0 ? (
          <div className="divide-y divide-border -my-2">
            {data.topProducts.slice(0, 5).map((prod) => (
              <div
                key={prod.productId}
                className="flex items-center justify-between gap-3 py-3 px-2"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {prod.image ? (
                    <Image
                      src={prod.image.url}
                      alt=""
                      width={40}
                      height={40}
                      className="h-10 w-10 rounded-xs object-cover border border-border shrink-0"
                    />
                  ) : (
                    <div className="h-10 w-10 rounded-xs bg-surface-2 border border-border shrink-0" />
                  )}
                  <Link
                    href={`/admin/products/${prod.productId}`}
                    className="font-medium text-fg hover:text-accent truncate"
                  >
                    {prod.name}
                  </Link>
                </div>
                <div className="flex items-center gap-6 shrink-0 text-right">
                  <span className="text-body text-fg-muted">{prod.unitsSold} sold</span>
                  <span className="font-mono font-medium text-fg">
                    {formatMoney(prod.revenue)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-8 text-center text-body text-fg-muted">
            No sales in this period.
          </div>
        )}
      </SectionCard>
    </div>
  );
}
