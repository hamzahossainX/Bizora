'use client';

import * as React from 'react';
import Image from 'next/image';
import { Search } from 'lucide-react';
import { adminApi } from '@/lib/admin/browser';
import { Dialog } from '@/components/admin/ui/Dialog';
import { Tabs, TabsContent } from '@/components/admin/ui/Tabs';
import { Pager } from '@/components/admin/ui/Pager';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { ImageUploader } from './ImageUploader';
import { cn } from '@/lib/cn';
import type { Media, MediaList } from '@/lib/admin/types';

export interface MediaPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  multiple?: boolean;
  max?: number;
  onChoose: (media: Media[]) => void;
}

export function MediaPicker({
  open,
  onOpenChange,
  multiple = true,
  max,
  onChoose,
}: MediaPickerProps) {
  const [activeTab, setActiveTab] = React.useState('library');
  const [search, setSearch] = React.useState('');
  const [debouncedSearch, setDebouncedSearch] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState<MediaList | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [selected, setSelected] = React.useState<Media[]>([]);
  const [reloadKey, setReloadKey] = React.useState(0);

  // Reset selection on open transition
  const [prevOpen, setPrevOpen] = React.useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setSelected([]);
      setSearch('');
      setDebouncedSearch('');
      setPage(1);
      setActiveTab('library');
    }
  }

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  // Load media list
  React.useEffect(() => {
    if (!open) return;
    let active = true;
    adminApi.media
      .list({
        q: debouncedSearch.trim() || undefined,
        page,
        pageSize: 24,
      })
      .then((res) => {
        if (!active) return;
        setData(res);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, debouncedSearch, page, reloadKey]);

  const handleToggle = (item: Media) => {
    setSelected((prev) => {
      const exists = prev.some((s) => s.id === item.id);
      if (!multiple) {
        return exists ? [] : [item];
      }
      return exists ? prev.filter((s) => s.id !== item.id) : [...prev, item];
    });
  };

  const handleUploaded = (m: Media) => {
    setSelected((prev) => {
      if (prev.some((s) => s.id === m.id)) return prev;
      return [...prev, m];
    });
    setReloadKey((k) => k + 1);
  };

  const isOverMax = max !== undefined && selected.length > max;
  const isSubmitDisabled = selected.length === 0 || isOverMax;

  const handleConfirm = () => {
    if (isSubmitDisabled) return;
    onChoose(selected);
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Choose images"
      className="max-w-3xl"
      footer={
        <div className="flex w-full items-center justify-between gap-4">
          <div>
            {isOverMax && <p className="text-caption text-danger">You can add {max} more.</p>}
          </div>
          <div className="flex items-center gap-3">
            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={isSubmitDisabled}
              onClick={handleConfirm}
            >
              Add {selected.length} images
            </Button>
          </div>
        </div>
      }
    >
      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        tabs={[
          { value: 'library', label: 'Library' },
          { value: 'upload', label: 'Upload' },
        ]}
      >
        <TabsContent value="library" className="pt-4 space-y-4">
          <div className="relative">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-fg-muted pointer-events-none"
            />
            <Input
              type="search"
              aria-label="Search images"
              placeholder="Search by filename or alt text..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>

          {loading && !data ? (
            <div className="py-12 text-center text-caption text-fg-muted">Loading library...</div>
          ) : data && data.items.length === 0 ? (
            <div className="py-12 text-center text-caption text-fg-muted">No images found.</div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-3 max-h-80 overflow-y-auto p-1">
              {data?.items.map((item) => {
                const isSelected = selected.some((s) => s.id === item.id);
                return (
                  <div
                    key={item.id}
                    onClick={() => handleToggle(item)}
                    className={cn(
                      'group relative rounded-md border overflow-hidden cursor-pointer bg-surface transition-all',
                      isSelected
                        ? 'border-accent ring-2 ring-accent'
                        : 'border-border hover:border-border-strong',
                    )}
                    style={{ aspectRatio: '1 / 1' }}
                  >
                    <Image
                      src={item.url}
                      alt={item.alt || item.filename}
                      unoptimized
                      fill
                      className="object-cover"
                    />
                    <div className="absolute top-1.5 right-1.5 z-10 pointer-events-none">
                      <input
                        type="checkbox"
                        aria-label={`Select ${item.filename}`}
                        checked={isSelected}
                        onChange={() => {}}
                        className="size-4 rounded border-border-strong text-accent focus:ring-accent"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {data && data.totalPages > 1 && (
            <Pager
              page={data.page}
              pageSize={data.pageSize}
              totalItems={data.totalItems}
              onPageChange={setPage}
            />
          )}
        </TabsContent>

        <TabsContent value="upload" className="pt-4">
          <ImageUploader multiple onUploaded={handleUploaded} />
        </TabsContent>
      </Tabs>
    </Dialog>
  );
}
