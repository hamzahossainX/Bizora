'use client';

import * as React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { Search, Plus, Minus, Package } from 'lucide-react';
import { adminApi } from '@/lib/admin/browser';
import { toAdminMessage } from '@/lib/admin/errors';
import { formatRelative } from '@/lib/admin/format';
import { PageHeader } from '@/components/admin/ui/PageHeader';
import { Toolbar } from '@/components/admin/ui/Toolbar';
import { StatusPill } from '@/components/admin/ui/StatusPill';
import { Pager } from '@/components/admin/ui/Pager';
import { EmptyState } from '@/components/admin/ui/EmptyState';
import { useConfirm } from '@/components/admin/ui/ConfirmDialog';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { useStaffStore, handleAdminAuthError } from '@/stores/admin/staff-store';
import { toast } from '@/stores/admin/toast-store';
import { cn } from '@/lib/cn';
import type { InventoryList, InventoryRow } from '@/lib/admin/types';
import type { StockStatus } from '@/lib/api/types';

function computeStockStatus(qty: number): StockStatus {
  if (qty <= 0) return 'out_of_stock';
  if (qty <= 5) return 'low_stock';
  return 'in_stock';
}

export function InventoryView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { confirm } = useConfirm();

  const staff = useStaffStore((s) => s.staff);
  const isViewer = staff?.role === 'viewer';

  // Read query params
  const qParam = searchParams.get('q') || '';
  const stockParam = searchParams.get('stock') || 'all';
  const pageParam = parseInt(searchParams.get('page') || '1', 10);
  const pageSizeParam = parseInt(searchParams.get('pageSize') || '25', 10);

  const [search, setSearch] = React.useState(qParam);
  const [data, setData] = React.useState<InventoryList | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);

  // Local changes: Map<variantId, newQuantity>
  const [changes, setChanges] = React.useState<Record<string, number>>({});

  // Sync search input if query param changes externally
  React.useEffect(() => {
    setSearch(qParam);
  }, [qParam]);

  const fetchInventory = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.inventory.list({
        q: qParam || undefined,
        stock: stockParam === 'all' ? undefined : (stockParam as 'in_stock' | 'low_stock' | 'out_of_stock'),
        page: pageParam,
        pageSize: pageSizeParam,
      });
      setData(res);
    } catch (err) {
      if (!handleAdminAuthError(err)) {
        toast(toAdminMessage(err), { variant: 'danger' });
      }
    } finally {
      setLoading(false);
    }
  }, [qParam, stockParam, pageParam, pageSizeParam]);

  React.useEffect(() => {
    fetchInventory();
  }, [fetchInventory]);

  // Guard navigation/filter changes when unsaved changes exist
  const safelyNavigate = async (updates: Record<string, string | number | undefined>) => {
    if (Object.keys(changes).length > 0) {
      const ok = await confirm({
        title: 'Discard stock changes?',
        body: 'You have unsaved stock changes.',
        confirmLabel: 'Discard',
      });
      if (!ok) return;
      setChanges({});
    }

    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (v === undefined || v === '' || v === 'all') {
        next.delete(k);
      } else {
        next.set(k, String(v));
      }
    }
    router.replace(`${pathname}?${next.toString()}`);
  };

  const handleSearchSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    safelyNavigate({ q: search.trim() || undefined, page: 1 });
  };

  const handleStockFilterChange = (val: string) => {
    safelyNavigate({ stock: val === 'all' ? undefined : val, page: 1 });
  };

  const handlePageChange = (newPage: number) => {
    safelyNavigate({ page: newPage });
  };

  const handlePageSizeChange = (newPageSize: number) => {
    safelyNavigate({ pageSize: newPageSize, page: 1 });
  };

  // Quantity updates
  const handleQuantityDelta = (row: InventoryRow, delta: number) => {
    if (isViewer) return;
    const current = changes[row.variantId] !== undefined ? changes[row.variantId]! : row.availableQuantity;
    const next = Math.max(0, current + delta);
    if (next === row.availableQuantity) {
      setChanges((prev) => {
        const copy = { ...prev };
        delete copy[row.variantId];
        return copy;
      });
    } else {
      setChanges((prev) => ({ ...prev, [row.variantId]: next }));
    }
  };

  const handleQuantityInput = (row: InventoryRow, rawStr: string) => {
    if (isViewer) return;
    if (rawStr === '') {
      setChanges((prev) => ({ ...prev, [row.variantId]: 0 }));
      return;
    }
    // Reject decimals
    if (rawStr.includes('.')) {
      return;
    }
    const parsed = parseInt(rawStr, 10);
    if (isNaN(parsed)) return;
    const clamped = Math.max(0, parsed);

    if (clamped === row.availableQuantity) {
      setChanges((prev) => {
        const copy = { ...prev };
        delete copy[row.variantId];
        return copy;
      });
    } else {
      setChanges((prev) => ({ ...prev, [row.variantId]: clamped }));
    }
  };

  const handleDiscard = () => {
    setChanges({});
  };

  const handleSave = async () => {
    if (isViewer || saving || Object.keys(changes).length === 0) return;
    setSaving(true);

    const changeList = Object.entries(changes).map(([variantId, availableQuantity]) => ({
      variantId,
      availableQuantity,
    }));

    try {
      const updatedRows = await adminApi.inventory.adjust(changeList);
      toast('Stock updated', { variant: 'success' });
      setChanges({});

      // Update in-memory data with returned rows
      if (data) {
        const updatedMap = new Map(updatedRows.map((r) => [r.variantId, r]));
        setData({
          ...data,
          items: data.items.map((item) => updatedMap.get(item.variantId) || item),
        });
      }
    } catch (err) {
      if (!handleAdminAuthError(err)) {
        toast(toAdminMessage(err), { variant: 'danger' });
      }
    } finally {
      setSaving(false);
    }
  };

  const changeCount = Object.keys(changes).length;

  return (
    <div className="space-y-6 pb-20">
      <PageHeader
        title="Inventory"
        description="Stock for every variant."
      />

      <Toolbar>
        <form onSubmit={handleSearchSubmit} className="flex-1 max-w-sm relative">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-fg-muted pointer-events-none"
          />
          <Input
            type="search"
            aria-label="Search inventory"
            placeholder="Search by product, variant or SKU..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-10 text-body"
          />
        </form>

        <div className="w-40">
          <Select
            aria-label="Stock"
            value={stockParam}
            onChange={(e) => handleStockFilterChange(e.target.value)}
            className="h-10 text-body"
          >
            <option value="all">All</option>
            <option value="low_stock">Low stock</option>
            <option value="out_of_stock">Out of stock</option>
            <option value="in_stock">In stock</option>
          </Select>
        </div>
      </Toolbar>

      {/* Table view */}
      {loading && !data ? (
        <div className="py-16 text-center text-caption text-fg-muted">
          Loading inventory...
        </div>
      ) : data && data.items.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No variants match."
          description="Try clearing your search or filter."
        />
      ) : (
        <div className="rounded-lg border border-border bg-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-body border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface-2 text-caption font-medium text-fg-muted">
                  <th className="py-3 px-4 w-16">Image</th>
                  <th className="py-3 px-4">Product &amp; Variant</th>
                  <th className="py-3 px-4">SKU</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Quantity</th>
                  <th className="py-3 px-4">Updated</th>
                </tr>
              </thead>
              <tbody>
                {data?.items.map((row) => {
                  const currentQty =
                    changes[row.variantId] !== undefined
                      ? changes[row.variantId]!
                      : row.availableQuantity;
                  const isChanged = changes[row.variantId] !== undefined;
                  const currentStockStatus = computeStockStatus(currentQty);

                  return (
                    <tr
                      key={row.variantId}
                      data-changed={isChanged ? 'true' : undefined}
                      className={cn(
                        'border-b border-border last:border-b-0 hover:bg-surface-2/40 transition-colors',
                        isChanged && 'border-l-4 border-l-accent bg-accent/5',
                      )}
                    >
                      {/* Image */}
                      <td className="py-3 px-4">
                        <div
                          className="relative rounded overflow-hidden bg-surface-2 border border-border shrink-0"
                          style={{ width: 44, height: 55 }}
                        >
                          {row.image ? (
                            <Image
                              src={row.image.url}
                              alt={row.image.alt || row.productName}
                              unoptimized
                              fill
                              className="object-cover"
                            />
                          ) : (
                            <div className="size-full flex items-center justify-center text-fg-muted">
                              <Package size={18} />
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Product & Variant */}
                      <td className="py-3 px-4">
                        <div className="space-y-0.5">
                          <Link
                            href={`/admin/products/${row.productId}`}
                            className="font-medium text-fg hover:text-accent hover:underline"
                          >
                            {row.productName}
                          </Link>
                          <div className="text-caption text-fg-muted">
                            {row.variantTitle}
                          </div>
                        </div>
                      </td>

                      {/* SKU */}
                      <td className="py-3 px-4 font-mono text-small text-fg">
                        {row.sku}
                      </td>

                      {/* Stock Pill */}
                      <td className="py-3 px-4">
                        <StatusPill kind="stock" value={currentStockStatus} />
                      </td>

                      {/* Quantity */}
                      <td className="py-3 px-4">
                        {isViewer ? (
                          <span className="font-mono font-medium text-fg">
                            {currentQty}
                          </span>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Decrease stock for ${row.productName} ${row.variantTitle}`}
                              disabled={currentQty <= 0}
                              onClick={() => handleQuantityDelta(row, -1)}
                              className="size-8 inline-flex items-center justify-center rounded border border-border bg-surface hover:bg-surface-2 text-fg disabled:opacity-40 disabled:pointer-events-none"
                            >
                              <Minus size={14} />
                            </button>
                            <Input
                              type="number"
                              min={0}
                              step={1}
                              aria-label={`Stock for ${row.productName} ${row.variantTitle}`}
                              value={currentQty}
                              onChange={(e) => handleQuantityInput(row, e.target.value)}
                              className="h-8 w-16 text-center font-mono text-small"
                            />
                            <button
                              type="button"
                              aria-label={`Increase stock for ${row.productName} ${row.variantTitle}`}
                              onClick={() => handleQuantityDelta(row, 1)}
                              className="size-8 inline-flex items-center justify-center rounded border border-border bg-surface hover:bg-surface-2 text-fg"
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                        )}
                      </td>

                      {/* Updated */}
                      <td className="py-3 px-4 text-caption text-fg-muted whitespace-nowrap">
                        {formatRelative(row.updatedAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {data && data.totalPages > 1 && (
            <div className="border-t border-border px-4">
              <Pager
                page={data.page}
                pageSize={data.pageSize}
                totalItems={data.totalItems}
                onPageChange={handlePageChange}
                onPageSizeChange={handlePageSizeChange}
              />
            </div>
          )}
        </div>
      )}

      {/* Sticky Save Bar */}
      {!isViewer && changeCount > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-(--aur-z-toast) flex items-center gap-6 rounded-lg border border-border bg-surface px-6 py-3 shadow-modal">
          <span className="text-body font-medium text-fg">
            {changeCount === 1 ? '1 change' : `${changeCount} changes`}
          </span>
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={saving}
              onClick={handleDiscard}
            >
              Discard
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={saving}
              onClick={handleSave}
            >
              {saving ? 'Saving...' : 'Save changes'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
