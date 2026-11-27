'use client';

import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { adminApi } from '@/lib/admin/browser';
import { toAdminMessage } from '@/lib/admin/errors';
import { formatBytes, formatDateTime } from '@/lib/admin/format';
import { Drawer } from '@/components/admin/ui/Drawer';
import { KeyValueList, type KeyValueItem } from '@/components/admin/ui/KeyValueList';
import { useConfirm } from '@/components/admin/ui/ConfirmDialog';
import { Textarea } from '@/components/admin/ui/Textarea';
import { Button } from '@/components/ui/Button';
import { useStaffStore, handleAdminAuthError } from '@/stores/admin/staff-store';
import { toast } from '@/stores/admin/toast-store';
import type { Media } from '@/lib/admin/types';

export interface MediaDrawerProps {
  media: Media | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated: (media: Media) => void;
  onDeleted: (id: string) => void;
}

export function MediaDrawer({ media, open, onOpenChange, onUpdated, onDeleted }: MediaDrawerProps) {
  const staff = useStaffStore((s) => s.staff);
  const isViewer = staff?.role === 'viewer';
  const { confirm } = useConfirm();

  const [alt, setAlt] = React.useState(media?.alt || '');
  const [prevMediaId, setPrevMediaId] = React.useState<string | null>(media?.id || null);
  if (media && media.id !== prevMediaId) {
    setPrevMediaId(media.id);
    setAlt(media.alt || '');
  }
  const [savingAlt, setSavingAlt] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  if (!media) return null;

  const handleSaveAlt = async () => {
    if (isViewer || savingAlt) return;
    setSavingAlt(true);
    try {
      const res = await adminApi.media.update(media.id, alt);
      toast('Alt text saved', { variant: 'success' });
      onUpdated(res);
    } catch (err) {
      if (!handleAdminAuthError(err)) {
        toast(toAdminMessage(err), { variant: 'danger' });
      }
    } finally {
      setSavingAlt(false);
    }
  };

  const handleDelete = async () => {
    if (isViewer || deleting || media.usage.length > 0) return;

    const ok = await confirm({
      title: 'Delete this image?',
      body: "This can't be undone.",
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;

    setDeleting(true);
    try {
      await adminApi.media.remove(media.id);
      toast('Image deleted', { variant: 'success' });
      onDeleted(media.id);
      onOpenChange(false);
    } catch (err) {
      if (!handleAdminAuthError(err)) {
        toast(toAdminMessage(err), { variant: 'danger' });
      }
    } finally {
      setDeleting(false);
    }
  };

  const items: KeyValueItem[] = [
    {
      label: 'ID',
      value: media.id,
      mono: true,
      copy: media.id,
    },
    {
      label: 'URL',
      value: media.url,
      mono: true,
      copy: media.url,
    },
    {
      label: 'Type',
      value: media.contentType,
      mono: true,
    },
    {
      label: 'Size',
      value: formatBytes(media.sizeBytes),
      mono: true,
    },
    {
      label: 'Dimensions',
      value: `${media.width} × ${media.height}`,
      mono: true,
    },
    {
      label: 'Uploaded',
      value: formatDateTime(media.createdAt),
    },
  ];

  const isUsed = media.usage.length > 0;

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={media.filename}
      footer={
        !isViewer ? (
          <div className="w-full space-y-2">
            <Button
              type="button"
              variant="secondary"
              disabled={isUsed || deleting}
              onClick={handleDelete}
              className="w-full text-danger border-danger/30 hover:bg-danger/10"
            >
              Delete
            </Button>
            {isUsed && (
              <p className="text-caption text-fg-muted text-center">
                Remove it from everything that uses it first.
              </p>
            )}
          </div>
        ) : undefined
      }
    >
      <div className="space-y-6">
        {/* Preview */}
        <div
          className="relative rounded-lg overflow-hidden border border-border bg-surface-2"
          style={{ aspectRatio: '4 / 3' }}
        >
          <Image
            src={media.url}
            alt={media.alt || media.filename}
            unoptimized
            fill
            className="object-contain"
          />
        </div>

        {/* Alt Text */}
        <div className="space-y-2">
          <label htmlFor="media-alt" className="block text-caption font-medium text-fg">
            Alt text
          </label>
          <Textarea
            id="media-alt"
            value={alt}
            disabled={isViewer}
            onChange={(e) => setAlt(e.target.value)}
            placeholder="Describe the image for accessibility..."
            minRows={2}
          />
          {!isViewer && (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={savingAlt || alt === (media.alt || '')}
                onClick={handleSaveAlt}
              >
                {savingAlt ? 'Saving...' : 'Save alt text'}
              </Button>
            </div>
          )}
        </div>

        {/* Used By */}
        <div className="space-y-2">
          <h3 className="text-caption font-semibold uppercase tracking-wider text-fg-muted">
            Used by
          </h3>
          {media.usage.length === 0 ? (
            <p className="text-caption text-fg-muted">Not used anywhere.</p>
          ) : (
            <ul className="space-y-1.5 text-caption">
              {media.usage.map((u, i) => {
                let href = '/admin';
                if (u.kind === 'product') {
                  href = `/admin/products/${u.id}?tab=images`;
                } else if (u.kind === 'category') {
                  href = '/admin/categories';
                } else if (u.kind === 'home') {
                  href = '/admin/content/home';
                }

                return (
                  <li key={i}>
                    <Link href={href} className="font-medium text-accent hover:underline">
                      {u.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Key Values */}
        <div className="space-y-2 border-t border-border pt-4">
          <h3 className="text-caption font-semibold uppercase tracking-wider text-fg-muted">
            File details
          </h3>
          <KeyValueList items={items} />
        </div>
      </div>
    </Drawer>
  );
}
