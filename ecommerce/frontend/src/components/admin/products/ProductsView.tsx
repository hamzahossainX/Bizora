'use client';

import * as React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { adminApi } from '@/lib/admin/browser';
import { useStaffStore, handleAdminAuthError } from '@/stores/admin/staff-store';
import { toast } from '@/stores/admin/toast-store';
import { toAdminMessage } from '@/lib/admin/errors';
import { formatMoney } from '@/lib/format/money';
import { formatRelative } from '@/lib/admin/format';
import { readListQuery, writeListQuery, withFilter } from '@/lib/admin/query';
import { productsQuerySpec, type ProductFilterQuery } from './products-query';
import type { AdminCategory, AdminProductList, AdminProductListItem } from '@/lib/admin/types';
import {
  PageHeader,
  Toolbar,
  DataTable,
  type Column,
  Pager,
  StatusPill,
  EmptyState,
  Menu,
  type MenuItem,
  Banner,
} from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Price } from '@/components/ui/Price';

export function ProductsView() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const staff = useStaffStore((s) => s.staff);
  const isViewer = staff?.role === 'viewer';

  const [categories, setCategories] = React.useState<AdminCategory[]>([]);
  const [data, setData] = React.useState<AdminProductList | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown | null>(null);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = React.useState(false);

  // Load categories once
  React.useEffect(() => {
    adminApi.categories
      .list()
      .then((res) => setCategories(res))
      .catch((err) => handleAdminAuthError(err));
  }, []);

  const categoriesMap = React.useMemo(() => {
    const map: Record<string, AdminCategory> = {};
    for (const cat of categories) {
      map[cat.id] = cat;
    }
    return map;
  }, [categories]);

  // Read current query from URL
  const query = React.useMemo<ProductFilterQuery>(() => {
    const raw = readListQuery<ProductFilterQuery>(searchParams, productsQuerySpec);
    return {
      page: raw.page ?? 1,
      pageSize: raw.pageSize ?? 25,
      sort: raw.sort ?? 'updated-desc',
      status: raw.status ?? 'all',
      q: raw.q,
      category: raw.category,
      stock: raw.stock,
    };
  }, [searchParams]);

  const updateQuery = React.useCallback(
    (patch: Partial<ProductFilterQuery>) => {
      const next = withFilter(query, patch);
      const searchStr = writeListQuery(next, productsQuerySpec);
      router.replace(`/admin/products${searchStr ? `?${searchStr}` : ''}`, { scroll: false });
    },
    [query, router],
  );

  const fetchProducts = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.products.list(query);
      setData(res);
    } catch (err) {
      if (!handleAdminAuthError(err)) {
        setError(err);
      }
    } finally {
      setLoading(false);
    }
  }, [query]);

  React.useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await adminApi.products.list(query);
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

    load();

    return () => {
      active = false;
    };
  }, [query]);

  const handleSetStatus = React.useCallback(
    async (id: string, nextActive: boolean, expectedUpdatedAt: string) => {
      try {
        await adminApi.products.setStatus(id, nextActive, expectedUpdatedAt);
        toast(nextActive ? 'Product restored' : 'Product archived', { variant: 'success' });
        fetchProducts();
      } catch (err) {
        toast(toAdminMessage(err), { variant: 'danger' });
        fetchProducts();
      }
    },
    [fetchProducts],
  );

  const handleBulkAction = async (action: 'archive' | 'restore') => {
    if (!data || selected.length === 0 || bulkBusy) return;
    setBulkBusy(true);

    const makeActive = action === 'restore';
    let count = 0;
    let firstError: unknown | null = null;

    for (const id of selected) {
      const item = data.items.find((p) => p.id === id);
      if (!item) continue;
      try {
        await adminApi.products.setStatus(id, makeActive, item.updatedAt);
        count++;
      } catch (err) {
        if (!firstError) firstError = err;
      }
    }

    setBulkBusy(false);
    setSelected([]);
    fetchProducts();

    if (firstError) {
      toast(toAdminMessage(firstError), { variant: 'danger' });
    } else {
      const verb = makeActive ? 'Restored' : 'Archived';
      toast(`${verb} ${count} ${count === 1 ? 'product' : 'products'}`, {
        variant: 'success',
      });
    }
  };

  const hasFilters = Boolean(
    query.q ||
    (query.status && query.status !== 'all') ||
    (query.category && query.category !== '') ||
    (query.stock && query.stock !== undefined),
  );

  const columns = React.useMemo<Column<AdminProductListItem>[]>(() => {
    const cols: Column<AdminProductListItem>[] = [
      {
        id: 'name',
        header: 'Product',
        sortKey: 'name-asc',
        cell: (row) => (
          <div className="flex items-center gap-3">
            {row.image ? (
              <Image
                src={row.image.url}
                alt=""
                width={48}
                height={60}
                style={{ width: 48, height: 60 }}
                unoptimized={row.image.url.startsWith('/api/store/media/')}
                className="rounded-xs object-cover border border-border shrink-0"
              />
            ) : (
              <div
                style={{ width: 48, height: 60 }}
                className="rounded-xs bg-surface-2 border border-border shrink-0"
              />
            )}
            <div className="min-w-0">
              <Link
                href={`/admin/products/${row.id}`}
                className="font-medium text-fg hover:text-accent truncate block"
              >
                {row.name}
              </Link>
              {row.subtitle && (
                <div className="text-caption text-fg-muted truncate">{row.subtitle}</div>
              )}
            </div>
          </div>
        ),
      },
      {
        id: 'category',
        header: 'Category',
        cell: (row) => <span className="text-fg-muted">{row.category?.name || '—'}</span>,
      },
      {
        id: 'price',
        header: 'Price',
        sortKey: 'price-asc',
        align: 'right',
        cell: (row) => (
          <Price
            formatted={formatMoney(row.price)}
            compareAtFormatted={row.compareAtPrice ? formatMoney(row.compareAtPrice) : null}
          />
        ),
      },
      {
        id: 'stock',
        header: 'Stock',
        sortKey: 'stock-asc',
        cell: (row) => (
          <div className="flex items-center gap-2">
            <span className="font-mono">{row.totalStock}</span>
            <StatusPill kind="stock" value={row.stockStatus} />
          </div>
        ),
      },
      {
        id: 'variants',
        header: 'Variants',
        cell: (row) => <span className="font-mono">{row.variantCount}</span>,
      },
      {
        id: 'status',
        header: 'Status',
        cell: (row) => <StatusPill kind="active" value={row.isActive} />,
      },
      {
        id: 'updated',
        header: 'Updated',
        sortKey: 'updated-desc',
        cell: (row) => (
          <span className="text-fg-muted whitespace-nowrap">{formatRelative(row.updatedAt)}</span>
        ),
      },
      {
        id: 'actions',
        header: '',
        cell: (row) => {
          const menuItems: MenuItem[] = [
            {
              label: 'Edit',
              onSelect: () => router.push(`/admin/products/${row.id}`),
            },
            {
              label: 'View in store',
              onSelect: () => window.open(`/products/${row.slug}`, '_blank', 'noopener'),
            },
          ];

          if (!isViewer) {
            if (row.isActive) {
              menuItems.push({
                label: 'Archive',
                onSelect: () => handleSetStatus(row.id, false, row.updatedAt),
                tone: 'danger',
              });
            } else {
              menuItems.push({
                label: 'Restore',
                onSelect: () => handleSetStatus(row.id, true, row.updatedAt),
              });
            }
          }

          return <Menu items={menuItems} />;
        },
      },
    ];

    return cols;
  }, [isViewer, router, handleSetStatus]);

  const handleSortChange = (colKey: string) => {
    let nextSort: ProductFilterQuery['sort'] = 'updated-desc';
    if (colKey.startsWith('name')) {
      nextSort = 'name-asc';
    } else if (colKey.startsWith('price')) {
      nextSort = query.sort === 'price-asc' ? 'price-desc' : 'price-asc';
    } else if (colKey.startsWith('stock')) {
      nextSort = 'stock-asc';
    } else if (colKey.startsWith('updated')) {
      nextSort = 'updated-desc';
    }
    updateQuery({ sort: nextSort });
  };

  const handlePageChange = (newPage: number) => {
    const next = { ...query, page: newPage };
    const searchStr = writeListQuery(next, productsQuerySpec);
    router.replace(`/admin/products${searchStr ? `?${searchStr}` : ''}`, { scroll: false });
  };

  const handlePageSizeChange = (newPageSize: number) => {
    const next = { ...query, page: 1, pageSize: newPageSize };
    const searchStr = writeListQuery(next, productsQuerySpec);
    router.replace(`/admin/products${searchStr ? `?${searchStr}` : ''}`, { scroll: false });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Products"
        description="Everything in the shop."
        actions={
          !isViewer ? (
            <Button asChild>
              <Link href="/admin/products/new">Add product</Link>
            </Button>
          ) : undefined
        }
      />

      {error ? (
        <Banner
          tone="danger"
          action={
            <Button variant="secondary" onClick={fetchProducts}>
              Try again
            </Button>
          }
        >
          {toAdminMessage(error)}
        </Banner>
      ) : null}

      {/* Toolbar filters */}
      <Toolbar
        search={{
          value: query.q || '',
          onChange: (val) => updateQuery({ q: val || undefined }),
          placeholder: 'Search products',
        }}
        actions={
          !isViewer && selected.length > 0 ? (
            <div className="flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-1.5 shadow-xs">
              <span className="text-body font-medium">{selected.length} selected</span>
              <Button
                variant="secondary"
                size="sm"
                disabled={bulkBusy}
                onClick={() => handleBulkAction('archive')}
              >
                Archive
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={bulkBusy}
                onClick={() => handleBulkAction('restore')}
              >
                Restore
              </Button>
              <Button variant="ghost" size="sm" disabled={bulkBusy} onClick={() => setSelected([])}>
                Clear selection
              </Button>
            </div>
          ) : undefined
        }
      >
        <div className="w-40 sm:w-48">
          <Select
            aria-label="Category"
            value={query.category || ''}
            onChange={(e) => updateQuery({ category: e.target.value || undefined })}
            className="h-10 text-body"
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>

        <div className="w-32">
          <Select
            aria-label="Status"
            value={query.status || 'all'}
            onChange={(e) =>
              updateQuery({
                status: e.target.value as 'all' | 'active' | 'archived',
              })
            }
            className="h-10 text-body"
          >
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </Select>
        </div>

        <div className="w-36">
          <Select
            aria-label="Stock"
            value={query.stock || ''}
            onChange={(e) =>
              updateQuery({
                stock: (e.target.value as ProductFilterQuery['stock']) || undefined,
              })
            }
            className="h-10 text-body"
          >
            <option value="">Any stock</option>
            <option value="in_stock">In stock</option>
            <option value="low_stock">Low stock</option>
            <option value="out_of_stock">Out of stock</option>
          </Select>
        </div>

        <div className="w-44">
          <Select
            aria-label="Sort by"
            value={query.sort || 'updated-desc'}
            onChange={(e) =>
              updateQuery({
                sort: (e.target.value as ProductFilterQuery['sort']) || undefined,
              })
            }
            className="h-10 text-body"
          >
            <option value="updated-desc">Recently updated</option>
            <option value="name-asc">Name A–Z</option>
            <option value="price-asc">Price low–high</option>
            <option value="price-desc">Price high–low</option>
            <option value="stock-asc">Lowest stock</option>
          </Select>
        </div>
      </Toolbar>

      {/* Main Table / Empty State */}
      {!loading && data && data.items.length === 0 ? (
        hasFilters ? (
          <div className="rounded-lg border border-border bg-surface p-12 text-center space-y-4">
            <p className="text-body text-fg-muted">Nothing matches these filters.</p>
            <Button variant="secondary" onClick={() => router.replace('/admin/products')}>
              Clear filters
            </Button>
          </div>
        ) : (
          <EmptyState
            title="No products yet."
            description="Add your first product to start selling."
            action={
              !isViewer ? (
                <Button asChild>
                  <Link href="/admin/products/new">Add product</Link>
                </Button>
              ) : undefined
            }
          />
        )
      ) : (
        <div className="space-y-4">
          <DataTable
            caption="Products"
            columns={columns}
            rows={data?.items || []}
            rowKey={(r) => r.id}
            rowLabel={(r) => r.name}
            loading={loading}
            selectable={!isViewer}
            selected={selected}
            onSelectedChange={setSelected}
            sort={query.sort}
            onSortChange={handleSortChange}
          />

          {data && (
            <Pager
              page={data.page}
              pageSize={data.pageSize}
              totalItems={data.totalItems}
              onPageChange={handlePageChange}
              onPageSizeChange={handlePageSizeChange}
            />
          )}
        </div>
      )}
    </div>
  );
}
