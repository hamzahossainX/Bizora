'use client';

import * as React from 'react';
import Image from 'next/image';
import { Drawer } from '@/components/admin/ui/Drawer';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/admin/ui/Textarea';
import { Button } from '@/components/ui/Button';
import { MetadataPanel } from '@/components/admin/ui/MetadataPanel';
import { MediaPicker } from '@/components/admin/media/MediaPicker';
import { slugify } from '@/lib/admin/validation/product';
import { validateCategory } from '@/lib/admin/validation/category';
import { adminApi } from '@/lib/admin/browser';
import { toAdminMessage } from '@/lib/admin/errors';
import { isApiError } from '@/lib/api/errors';
import { toast } from '@/stores/admin/toast-store';
import { formatDateTime } from '@/lib/admin/format';
import type { AdminCategory, CategoryInput, Media } from '@/lib/admin/types';

export interface CategoryDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  category: AdminCategory | null;
  onSaved: () => void;
  readOnly?: boolean;
}

export function CategoryDrawer({
  open,
  onOpenChange,
  category,
  onSaved,
  readOnly = false,
}: CategoryDrawerProps) {
  const isEditing = !!category;

  const [name, setName] = React.useState('');
  const [slug, setSlug] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [imageMediaId, setImageMediaId] = React.useState<string | null>(null);
  const [previewImage, setPreviewImage] = React.useState<{
    url: string;
    alt: string;
    width: number;
    height: number;
  } | null>(null);

  const [slugManuallyEdited, setSlugManuallyEdited] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [mediaPickerOpen, setMediaPickerOpen] = React.useState(false);

  // Sync state when category or open changes
  const [prevCatId, setPrevCatId] = React.useState<string | null>(null);
  const [prevOpen, setPrevOpen] = React.useState(open);

  if (open !== prevOpen || (category?.id || null) !== prevCatId) {
    setPrevOpen(open);
    setPrevCatId(category?.id || null);
    if (open) {
      if (category) {
        setName(category.name);
        setSlug(category.slug);
        setDescription(category.description || '');
        setImageMediaId(category.image?.mediaId || null);
        setPreviewImage(category.image || null);
        setSlugManuallyEdited(true);
      } else {
        setName('');
        setSlug('');
        setDescription('');
        setImageMediaId(null);
        setPreviewImage(null);
        setSlugManuallyEdited(false);
      }
      setErrors({});
      setSaving(false);
    }
  }

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setName(val);
    if (!slugManuallyEdited && !isEditing) {
      setSlug(slugify(val));
    }
  };

  const handleSlugChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSlug(e.target.value);
    setSlugManuallyEdited(true);
  };

  const handleChooseImage = (chosen: Media[]) => {
    if (chosen.length > 0) {
      const m = chosen[0];
      setImageMediaId(m.id);
      setPreviewImage({
        url: m.url,
        alt: m.alt,
        width: m.width,
        height: m.height,
      });
    }
  };

  const handleRemoveImage = () => {
    setImageMediaId(null);
    setPreviewImage(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || saving) return;

    const input: CategoryInput = {
      name: name.trim(),
      slug: slug.trim(),
      description: description.trim(),
      imageMediaId,
    };

    const validation = validateCategory(input);
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }
    setErrors({});
    setSaving(true);

    try {
      if (isEditing && category) {
        await adminApi.categories.update(category.id, input, category.updatedAt);
      } else {
        await adminApi.categories.create(input);
      }
      toast.success('Category saved');
      onSaved();
      onOpenChange(false);
    } catch (err: unknown) {
      if (isApiError(err)) {
        if (err.code === 'STALE_WRITE') {
          toast.error(
            'Someone else changed this while you were editing. Review the latest version.',
          );
          onSaved();
          onOpenChange(false);
          return;
        }
        if (err.fields) {
          const fieldErrors: Record<string, string> = {};
          for (const [k, v] of Object.entries(err.fields)) {
            fieldErrors[k] = Array.isArray(v) ? v[0] : String(v);
          }
          setErrors(fieldErrors);
          return;
        }
      }
      toast.error(toAdminMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const metadataItems = category
    ? [
        { label: 'Category ID', value: category.id, copyable: true },
        { label: 'Slug', value: category.slug, copyable: true },
        { label: 'Products', value: String(category.productCount) },
        { label: 'Position', value: String(category.position) },
        { label: 'Created', value: formatDateTime(category.createdAt) },
        { label: 'Updated', value: formatDateTime(category.updatedAt) },
      ]
    : [];

  return (
    <>
      <Drawer
        open={open}
        onOpenChange={onOpenChange}
        title={isEditing ? (readOnly ? 'Category details' : 'Edit category') : 'Add category'}
        description={
          isEditing
            ? `Update properties for ${category.name}.`
            : 'Create a new collection for customer-facing navigation.'
        }
        footer={
          !readOnly ? (
            <div className="flex w-full items-center justify-end gap-3">
              <Button
                variant="ghost"
                type="button"
                onClick={() => onOpenChange(false)}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button type="button" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving...' : 'Save'}
              </Button>
            </div>
          ) : (
            <div className="flex w-full items-center justify-end">
              <Button variant="ghost" type="button" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </div>
          )
        }
      >
        <form onSubmit={handleSave} className="space-y-6">
          {/* Name */}
          <div className="space-y-1.5">
            <label htmlFor="cat-name" className="text-caption font-medium text-fg">
              Name <span className="text-danger">*</span>
            </label>
            <Input
              id="cat-name"
              value={name}
              onChange={handleNameChange}
              placeholder="e.g. Garden Tools"
              disabled={readOnly || saving}
              aria-invalid={!!errors['name']}
            />
            {errors['name'] && <p className="text-caption text-danger">{errors['name']}</p>}
          </div>

          {/* Slug */}
          <div className="space-y-1.5">
            <label htmlFor="cat-slug" className="text-caption font-medium text-fg">
              Slug <span className="text-danger">*</span>
            </label>
            <Input
              id="cat-slug"
              value={slug}
              onChange={handleSlugChange}
              placeholder="e.g. garden-tools"
              disabled={readOnly || saving}
              className="font-mono text-body-sm"
              aria-invalid={!!errors['slug']}
            />
            {errors['slug'] && <p className="text-caption text-danger">{errors['slug']}</p>}
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <label htmlFor="cat-desc" className="text-caption font-medium text-fg">
              Description
            </label>
            <Textarea
              id="cat-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief description for search and category header..."
              rows={4}
              maxLength={500}
              disabled={readOnly || saving}
              aria-invalid={!!errors['description']}
            />
            <div className="flex items-center justify-between text-caption text-fg-muted">
              <span>
                {errors['description'] && (
                  <span className="text-danger">{errors['description']}</span>
                )}
              </span>
              <span>{description.length}/500</span>
            </div>
          </div>

          {/* Image */}
          <div className="space-y-2">
            <label className="text-caption font-medium text-fg">Cover Image</label>
            <div className="flex items-center gap-4">
              {previewImage ? (
                <div
                  style={{ width: 72, height: 90 }}
                  className="relative overflow-hidden rounded border border-border bg-surface-2"
                >
                  <Image
                    src={previewImage.url}
                    alt={previewImage.alt || name}
                    fill
                    className="object-cover"
                    sizes="72px"
                  />
                </div>
              ) : (
                <div
                  style={{ width: 72, height: 90 }}
                  className="flex items-center justify-center rounded border border-dashed border-border bg-surface-2 text-caption text-fg-muted"
                >
                  No image
                </div>
              )}

              {!readOnly && (
                <div className="flex flex-col gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setMediaPickerOpen(true)}
                  >
                    {previewImage ? 'Change image' : 'Choose image'}
                  </Button>
                  {previewImage && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleRemoveImage}
                      className="text-danger hover:text-danger"
                    >
                      Remove image
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* MetadataPanel in edit mode */}
          {category && (
            <div className="pt-4 border-t border-border">
              <MetadataPanel
                items={metadataItems}
                raw={category}
                storefrontUrl={`/shop?category=${category.slug}`}
              />
            </div>
          )}
        </form>
      </Drawer>

      <MediaPicker
        open={mediaPickerOpen}
        onOpenChange={setMediaPickerOpen}
        multiple={false}
        onChoose={handleChooseImage}
      />
    </>
  );
}
