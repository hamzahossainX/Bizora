'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Download, Mail } from 'lucide-react';
import { PageHeader } from '@/components/admin/ui/PageHeader';
import { Toolbar } from '@/components/admin/ui/Toolbar';
import { DataTable, type Column } from '@/components/admin/ui/DataTable';
import { Pager } from '@/components/admin/ui/Pager';
import { EmptyState } from '@/components/admin/ui/EmptyState';
import { Banner } from '@/components/admin/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { adminApi } from '@/lib/admin/browser';
import { toAdminMessage } from '@/lib/admin/errors';
import { formatDateTime } from '@/lib/admin/format';
import { toCsv, downloadText } from '@/lib/admin/csv';
import { toast } from '@/stores/admin/toast-store';
import {
  readListQuery,
  writeListQuery,
  withFilter,
  type QuerySpec,
} from '@/lib/admin/query';
import type { NewsletterSubscriber, NewsletterList } from '@/lib/admin/types';

export const newsletterQuerySpec: QuerySpec = [
  { key: 'q', type: 'string', default: '' },
  { key: 'page', type: 'int', default: 1 },
];

export interface NewsletterFilterQuery extends Record<string, unknown> {
  q?: string;
  page?: number;
}

export function NewsletterView() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const query = React.useMemo<NewsletterFilterQuery>(() => {
    return readListQuery<NewsletterFilterQuery>(searchParams, newsletterQuerySpec);
  }, [searchParams]);

  const [data, setData] = React.useState<NewsletterList | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [exporting, setExporting] = React.useState(false);

  const updateQuery = React.useCallback(
    (patch: Partial<NewsletterFilterQuery>) => {
      const next = withFilter(query, patch);
      const searchStr = writeListQuery(next, newsletterQuerySpec);
      router.replace(`/admin/newsletter${searchStr ? `?${searchStr}` : ''}`, { scroll: false });
    },
    [query, router],
  );

  React.useEffect(() => {
    let active = true;
    adminApi.newsletter
      .list(query)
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
  }, [query]);

  const handleExport = async () => {
    setExporting(true);
    try {
      let currentPage = 1;
      let allItems: NewsletterSubscriber[] = [];
      let totalPages = 1;

      while (currentPage <= totalPages) {
        const res = await adminApi.newsletter.list({
          page: currentPage,
          pageSize: 100,
        });
        allItems = allItems.concat(res.items);
        totalPages = res.totalPages;
        currentPage += 1;
      }

      const csvData = allItems.map((sub) => ({
        email: sub.email,
        subscribed_at: sub.createdAt,
      }));
      const csvText = toCsv(csvData, ['email', 'subscribed_at']);
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadText(`aurelo-newsletter-${dateStr}.csv`, csvText);
      toast(`Exported ${allItems.length} subscribers`, { variant: 'success' });
    } catch (err) {
      toast(toAdminMessage(err), { variant: 'danger' });
    } finally {
      setExporting(false);
    }
  };

  const columns: Column<NewsletterSubscriber>[] = [
    {
      key: 'email',
      header: 'Email',
      cell: (row) => <span className="font-medium text-fg">{row.email}</span>,
    },
    {
      key: 'createdAt',
      header: 'Subscribed on',
      cell: (row) => (
        <span className="text-body-sm text-fg-muted">{formatDateTime(row.createdAt)}</span>
      ),
    },
  ];

  return (
    <div className="space-y-6 pb-24">
      <PageHeader
        title="Newsletter"
        description="Subscribers to shop updates and launches."
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={handleExport}
            disabled={exporting}
          >
            <Download size={14} className="mr-1.5" />
            <span>{exporting ? 'Exporting...' : 'Export CSV'}</span>
          </Button>
        }
      />

      <Toolbar
        search={{
          value: query.q || '',
          onChange: (val) => updateQuery({ q: val }),
          placeholder: 'Search by email',
        }}
      />

      {error && (
        <Banner tone="danger">
          <div className="flex items-center justify-between">
            <span>{error}</span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setLoading(true);
                adminApi.newsletter
                  .list(query)
                  .then((res) => {
                    setData(res);
                    setError(null);
                    setLoading(false);
                  })
                  .catch((err) => {
                    setError(toAdminMessage(err));
                    setLoading(false);
                  });
              }}
            >
              Retry
            </Button>
          </div>
        </Banner>
      )}

      {loading ? (
        <div className="flex h-64 items-center justify-center">
          <Spinner className="size-8" />
        </div>
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          icon={Mail}
          title="No subscribers yet."
          description="Subscribers from the shop will appear here."
        />
      ) : (
        <div className="space-y-4">
          <DataTable
            rows={data.items}
            columns={columns}
            rowKey={(row) => row.email}
            caption="Newsletter subscribers"
          />

          <Pager
            page={data.page}
            totalItems={data.totalItems}
            pageSize={data.pageSize}
            onPageChange={(p) => updateQuery({ page: p })}
          />
        </div>
      )}
    </div>
  );
}
