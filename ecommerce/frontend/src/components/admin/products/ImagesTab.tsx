'use client';

import * as React from 'react';
import Image from 'next/image';
import { ArrowLeft, ArrowRight, Star, Trash2, Plus, Image as ImageIcon } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { SectionCard } from '@/components/admin/ui/SectionCard';
import { MediaPicker } from '@/components/admin/media/MediaPicker';
import { ImageUploader } from '@/components/admin/media/ImageUploader';
import type { ImageRef, Media } from '@/lib/admin/types';

export interface ImagesTabProps {
  images: ImageRef[];
  max: number;
  disabled: boolean;
  onChange: (images: ImageRef[]) => void;
}

export function ImagesTab({ images, max, disabled, onChange }: ImagesTabProps) {
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [draggedIdx, setDraggedIdx] = React.useState<number | null>(null);

  const handleMove = (from: number, to: number) => {
    if (disabled || to < 0 || to >= images.length) return;
    const next = [...images];
    const [moved] = next.splice(from, 1);
    if (!moved) return;
    next.splice(to, 0, moved);
    onChange(next);
  };

  const handleMakeMain = (idx: number) => {
    if (disabled || idx === 0) return;
    const next = [...images];
    const [moved] = next.splice(idx, 1);
    if (!moved) return;
    next.unshift(moved);
    onChange(next);
  };

  const handleRemove = (idx: number) => {
    if (disabled) return;
    const next = images.filter((_, i) => i !== idx);
    onChange(next);
  };

  const handleAltChange = (idx: number, alt: string) => {
    if (disabled) return;
    const next = images.map((img, i) => (i === idx ? { ...img, alt } : img));
    onChange(next);
  };

  const handleAddMedia = (picked: Media[]) => {
    const remaining = max - images.length;
    const toAdd = picked.slice(0, remaining).map(
      (m): ImageRef => ({
        mediaId: m.id,
        url: m.url,
        alt: m.alt || '',
        width: m.width,
        height: m.height,
      }),
    );
    onChange([...images, ...toAdd]);
  };

  const handleUploadDirect = (m: Media) => {
    if (images.length >= max) return;
    const newRef: ImageRef = {
      mediaId: m.id,
      url: m.url,
      alt: m.alt || '',
      width: m.width,
      height: m.height,
    };
    onChange([...images, newRef]);
  };

  return (
    <div className="space-y-6">
      <SectionCard
        title="Product Images"
        description={`${images.length} of ${max} images`}
        actions={
          !disabled && images.length < max ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setPickerOpen(true)}
            >
              <Plus size={14} className="mr-1.5" />
              Add images
            </Button>
          ) : undefined
        }
      >
        {images.length === 0 ? (
          <div className="py-12 text-center text-body text-fg-muted space-y-2">
            <ImageIcon className="mx-auto size-8 text-fg-muted/60" aria-hidden="true" />
            <p>
              No images yet. Add at least one so the product shows a photo in the shop.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {images.map((img, idx) => (
              <div
                key={`${img.mediaId}-${idx}`}
                draggable={!disabled}
                onDragStart={() => setDraggedIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (draggedIdx !== null && draggedIdx !== idx) {
                    handleMove(draggedIdx, idx);
                  }
                  setDraggedIdx(null);
                }}
                className="group relative rounded-lg border border-border bg-surface p-3 space-y-3 transition-shadow"
              >
                {/* Image Preview */}
                <div
                  className="relative rounded-md overflow-hidden bg-surface-2"
                  style={{ aspectRatio: '4 / 5' }}
                >
                  <Image
                    src={img.url}
                    alt={img.alt || `Product image ${idx + 1}`}
                    unoptimized
                    fill
                    className="object-cover"
                  />
                  {idx === 0 && (
                    <div className="absolute top-2 left-2 z-10">
                      <Badge variant="accent">Main image</Badge>
                    </div>
                  )}
                </div>

                {/* Alt Text Input */}
                <div>
                  <label
                    htmlFor={`alt-image-${idx}`}
                    className="block text-caption font-medium text-fg mb-1"
                  >
                    Alt text
                  </label>
                  <Input
                    id={`alt-image-${idx}`}
                    aria-label={`Alt text for image ${idx + 1}`}
                    value={img.alt}
                    disabled={disabled}
                    onChange={(e) => handleAltChange(idx, e.target.value)}
                    placeholder="Describe the image..."
                    className="text-caption"
                  />
                  <p className="text-caption text-fg-muted mt-1">
                    Describe the image for people who can&apos;t see it.
                  </p>
                </div>

                {/* Actions */}
                <div className="flex items-center justify-between pt-1 border-t border-border gap-1 text-fg-muted">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Move image ${idx + 1} left`}
                      disabled={disabled || idx === 0}
                      onClick={() => handleMove(idx, idx - 1)}
                      className="p-1.5 rounded hover:bg-surface-2 hover:text-fg disabled:opacity-30 disabled:pointer-events-none"
                    >
                      <ArrowLeft size={16} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move image ${idx + 1} right`}
                      disabled={disabled || idx === images.length - 1}
                      onClick={() => handleMove(idx, idx + 1)}
                      className="p-1.5 rounded hover:bg-surface-2 hover:text-fg disabled:opacity-30 disabled:pointer-events-none"
                    >
                      <ArrowRight size={16} />
                    </button>
                    {idx > 0 && (
                      <button
                        type="button"
                        aria-label={`Make image ${idx + 1} main`}
                        disabled={disabled}
                        onClick={() => handleMakeMain(idx)}
                        className="px-2 py-1 text-caption rounded hover:bg-surface-2 hover:text-fg flex items-center gap-1"
                      >
                        <Star size={13} />
                        Make main
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove image ${idx + 1}`}
                    disabled={disabled}
                    onClick={() => handleRemove(idx)}
                    className="p-1.5 rounded hover:bg-danger/10 hover:text-danger text-fg-muted disabled:opacity-30 disabled:pointer-events-none"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      {/* Upload Zone */}
      {!disabled && images.length < max && (
        <SectionCard title="Upload Directly">
          <ImageUploader multiple onUploaded={handleUploadDirect} />
        </SectionCard>
      )}

      {/* Media Picker Dialog */}
      <MediaPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        max={max - images.length}
        onChoose={handleAddMedia}
      />
    </div>
  );
}
