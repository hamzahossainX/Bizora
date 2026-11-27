'use client';

import * as React from 'react';
import { UploadCloud, CheckCircle2, AlertCircle } from 'lucide-react';
import { adminApi } from '@/lib/admin/browser';
import { toAdminMessage } from '@/lib/admin/errors';
import { checkFile } from '@/lib/admin/upload-checks';
import { useMetaStore } from '@/stores/admin/meta-store';
import { useStaffStore } from '@/stores/admin/staff-store';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import type { Media } from '@/lib/admin/types';

export interface ImageUploaderProps {
  multiple?: boolean;
  onUploaded: (media: Media) => void;
  className?: string;
}

interface FileUploadState {
  id: string;
  file: File;
  status: 'uploading' | 'success' | 'error';
  progress: number;
  error?: string;
  media?: Media;
}

const DEFAULT_META = {
  maxUploadBytes: 5 * 1024 * 1024,
  allowedImageTypes: ['image/jpeg', 'image/png', 'image/webp'],
};

export function ImageUploader({ multiple = false, onUploaded, className }: ImageUploaderProps) {
  const staff = useStaffStore((s) => s.staff);
  const meta = useMetaStore((s) => s.meta);
  const loadMeta = useMetaStore((s) => s.load);

  React.useEffect(() => {
    if (!meta) {
      loadMeta();
    }
  }, [meta, loadMeta]);

  const [isDragging, setIsDragging] = React.useState(false);
  const [items, setItems] = React.useState<FileUploadState[]>([]);
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  if (staff?.role === 'viewer') {
    return null;
  }

  const activeMeta = meta || DEFAULT_META;

  const handleFiles = (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const newEntries: FileUploadState[] = files.map((file, i) => {
      const id = `${Date.now()}-${i}-${file.name}`;
      const clientErr = checkFile(file, activeMeta);
      if (clientErr) {
        return {
          id,
          file,
          status: 'error',
          progress: 0,
          error: clientErr,
        };
      }
      return {
        id,
        file,
        status: 'uploading',
        progress: 0,
      };
    });

    setItems((prev) => [...newEntries, ...prev]);

    for (const entry of newEntries) {
      if (entry.status === 'error') continue;

      adminApi.media
        .upload(entry.file, '', (fraction) => {
          const pct = Math.round(fraction * 100);
          setItems((current) =>
            current.map((item) => (item.id === entry.id ? { ...item, progress: pct } : item)),
          );
        })
        .then((m) => {
          setItems((current) =>
            current.map((item) =>
              item.id === entry.id ? { ...item, status: 'success', media: m, progress: 100 } : item,
            ),
          );
          onUploaded(m);
        })
        .catch((err) => {
          setItems((current) =>
            current.map((item) =>
              item.id === entry.id
                ? { ...item, status: 'error', error: toAdminMessage(err) }
                : item,
            ),
          );
        });
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files) {
      handleFiles(e.dataTransfer.files);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      handleFiles(e.target.files);
      e.target.value = '';
    }
  };

  return (
    <div className={cn('space-y-4', className)}>
      <div
        data-dragging={isDragging ? 'true' : undefined}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'border-2 border-dashed border-border-strong rounded-lg p-8 text-center transition-colors',
          isDragging && 'border-accent bg-surface-2',
        )}
      >
        <UploadCloud className="mx-auto size-8 text-fg-muted mb-3" aria-hidden="true" />
        <div className="flex flex-wrap items-center justify-center gap-2 text-body text-fg">
          <span>Drag images here or</span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => inputRef.current?.click()}
          >
            Choose files
          </Button>
        </div>
        <p className="text-caption text-fg-muted mt-2">
          JPG, PNG or WebP up to 5 MB
        </p>
        <input
          ref={inputRef}
          type="file"
          accept={activeMeta.allowedImageTypes.join(',')}
          multiple={multiple}
          onChange={handleInputChange}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
        />
      </div>

      {/* Upload Rows */}
      {items.length > 0 && (
        <div className="space-y-2">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-4 p-3 rounded-md border border-border bg-surface text-body"
            >
              <div className="flex-1 min-w-0">
                <p className="truncate font-medium text-fg text-caption">{item.file.name}</p>
                {item.status === 'uploading' && (
                  <div className="mt-1.5 space-y-1">
                    <div
                      role="progressbar"
                      aria-label={`Uploading ${item.file.name}`}
                      aria-valuenow={item.progress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="w-full h-1.5 rounded-full bg-surface-2 overflow-hidden"
                    >
                      <div
                        className="h-full bg-accent transition-all duration-150"
                        style={{ width: `${item.progress}%` }}
                      />
                    </div>
                  </div>
                )}
                {item.status === 'error' && (
                  <p className="text-caption text-danger mt-1 flex items-center gap-1.5">
                    <AlertCircle size={14} className="shrink-0" />
                    <span>{item.error}</span>
                  </p>
                )}
              </div>

              <div className="shrink-0 text-caption font-medium">
                {item.status === 'uploading' && (
                  <span className="text-fg-muted font-mono">{item.progress}%</span>
                )}
                {item.status === 'success' && (
                  <span className="text-success flex items-center gap-1">
                    <CheckCircle2 size={16} />
                    Uploaded
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
