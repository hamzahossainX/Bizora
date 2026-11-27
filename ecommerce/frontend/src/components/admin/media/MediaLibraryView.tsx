'use client';

import * as React from 'react';
import Image from 'next/image';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { Search, UploadCloud, Images } from 'lucide-react';
import { adminApi } from '@/lib/admin/browser';
import { toAdminMessage } from '@/lib/admin/errors';
import { formatBytes } from '@/lib/admin/format';
import { PageHeader } from '@/components/admin/ui/PageHeader';
import { Toolbar } from '@/components/admin/ui/Toolbar';
import { Pager } from '@/components/admin/ui/Pager';
import { EmptyState } from '@/components/admin/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { ImageUploader } from './ImageUploader';
import { MediaDrawer } from './MediaDrawer';
import { useStaffStore, handleAdminAuthError } from '@/stores/admin/staff-store';
import { toast } from '@/stores/admin/toast-store';
import type { Media, MediaList } from '@/lib/admin/types';

export function MediaLibraryView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const staff = useStaffStore((s) => s.staff);
  const isViewer = staff?.role === 'viewer';

  const qParam = searchParams.get('q') || '';
  const pageParam = parseInt(searchParams.get('page') || '1', 10);
  const pageSizeParam = parseInt(searchParams.get('pageSize') || '24', 10);
  const uploadParam = searchParams.get('upload') === '1';

  const [search, setSearch] = React.useState(qParam);
  const [prevQ, setPrevQ] = React.useState(qParam);
  if (prevQ !== qParam) {
    setPrevQ(qParam);
    setSearch(qParam);
  }

  const [data, setData] = React.useState<MediaList | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [uploadOpenState, setUploadOpenState] = React.useState(false);
  const uploadOpen = uploadParam || uploadOpenState;
  const [selectedMedia, setSelectedMedia] = React.useState<Media | null>(null);

  React.useEffect(() => {
    let active = true;
    adminApi.media
      .list({
        q: qParam || undefined,
        page: pageParam,
        pageSize: pageSizeParam,
      })
      .then((res) => {
        if (!active) return;
        setData(res);
        if (res.items.length === 0 && !qParam) {
          setUploadOpenState(true);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        if (!handleAdminAuthError(err)) {
          toast(toAdminMessage(err), { variant: 'danger' });
        }
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [qParam, pageParam, pageSizeParam]);

  const updateQuery = (updates: Record<string, string | number | undefined>) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (v === undefined || v === '') {
        next.delete(k);
      } else {
        next.set(k, String(v));
      }
    }
    router.replace(`${pathname}?${next.toString()}`);
  };

  const handleSearchSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    updateQuery({ q: search.trim() || undefined, page: 1 });
  };

  const handlePageChange = (newPage: number) => {
    updateQuery({ page: newPage });
  };

  const handleUploaded = (newMedia: Media) => {
    setData((prev) => {
      if (!prev) {
        return {
          items: [newMedia],
          totalItems: 1,
          page: 1,
          pageSize: 24,
          totalPages: 1,
        };
      }
      return {
        ...prev,
        items: [newMedia, ...prev.items],
        totalItems: prev.totalItems + 1,
      };
    });
  };

  const handleMediaUpdated = (updated: Media) => {
    setSelectedMedia(updated);
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.map((m) => (m.id === updated.id ? updated : m)),
      };
    });
  };

  const handleMediaDeleted = (id: string) => {
    setSelectedMedia(null);
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.filter((m) => m.id !== id),
        totalItems: Math.max(0, prev.totalItems - 1),
      };
    });
  };

  const isEmpty = !loading && data?.items.length === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Media"
        description="Every image used in the shop."
        actions={
          !isViewer ? (
            <Button
              type="button"
              variant={uploadOpen ? 'secondary' : 'primary'}
              aria-expanded={uploadOpen}
              onClick={() => setUploadOpenState(!uploadOpen)}
            >
              <UploadCloud size={16} className="mr-1.5" />
              Upload
            </Button>
          ) : undefined
        }
      />

      {/* Upload Drop Zone (Collapsible) */}
      {!isViewer && uploadOpen && (
        <div className="rounded-lg border border-border bg-surface p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-body font-semibold text-fg">Upload Images</h2>
            <button
              type="button"
              onClick={() => setUploadOpenState(false)}
              className="text-caption text-fg-muted hover:text-fg"
            >
              Close
            </button>
          </div>
          <ImageUploader multiple onUploaded={handleUploaded} />
        </div>
      )}

      {/* Toolbar */}
      <Toolbar>
        <form onSubmit={handleSearchSubmit} className="flex-1 max-w-sm relative">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-fg-muted pointer-events-none"
          />
          <Input
            type="search"
            aria-label="Search by name or alt text"
            placeholder="Search by name or alt text..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-10 text-body"
          />
        </form>
      </Toolbar>

      {/* Grid or Empty */}
      {loading && !data ? (
        <div className="py-16 text-center text-caption text-fg-muted">Loading media...</div>
      ) : isEmpty ? (
        <EmptyState
          icon={Images}
          title="No images yet."
          description="Upload product photos here and reuse them anywhere."
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
            {data?.items.map((item) => {
              const usageCount = item.usage.length;
              const usageText =
                usageCount === 1
                  ? 'Used in 1 place'
                  : usageCount > 1
                    ? `Used in ${usageCount} places`
                    : 'Not used';

              return (
                <div
                  key={item.id}
                  className="group relative flex flex-col rounded-lg border border-border bg-surface overflow-hidden text-left hover:border-border-strong hover:shadow-card transition-all"
                >
                  {/* Thumbnail button */}
                  <button
                    type="button"
                    aria-label={`Open ${item.filename}`}
                    onClick={() => setSelectedMedia(item)}
                    className="relative w-full bg-surface-2 overflow-hidden text-left focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                    style={{ aspectRatio: '1 / 1' }}
                  >
                    <Image
                      src={item.url}
                      alt=""
                      unoptimized
                      fill
                      className="object-cover group-hover:scale-102 transition-transform duration-200"
                    />
                  </button>

                  {/* Info */}
                  <div className="p-3 space-y-1 w-full">
                    <button
                      type="button"
                      onClick={() => setSelectedMedia(item)}
                      className="truncate font-medium text-body text-fg hover:underline text-left block w-full focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-1 rounded-xs"
                    >
                      {item.filename}
                    </button>
                    <div className="flex items-center justify-between text-caption text-fg-muted">
                      <span>
                        {item.width} × {item.height}
                      </span>
                      <span>{formatBytes(item.sizeBytes)}</span>
                    </div>
                    <p className="text-caption text-fg-muted pt-0.5">{usageText}</p>
                  </div>
                </div>
              );
            })}
          </div>

          {data && data.totalPages > 1 && (
            <Pager
              page={data.page}
              pageSize={data.pageSize}
              totalItems={data.totalItems}
              onPageChange={handlePageChange}
            />
          )}
        </div>
      )}

      {/* Detail Drawer */}
      <MediaDrawer
        media={selectedMedia}
        open={Boolean(selectedMedia)}
        onOpenChange={(open) => {
          if (!open) setSelectedMedia(null);
        }}
        onUpdated={handleMediaUpdated}
        onDeleted={handleMediaDeleted}
      />
    </div>
  );
}
