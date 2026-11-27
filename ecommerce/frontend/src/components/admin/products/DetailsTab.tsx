'use client';

import * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { AdminCategory, ProductInput } from '@/lib/admin/types';
import { SectionCard, Switch, Textarea } from '@/components/admin/ui';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Checkbox } from '@/components/ui/Checkbox';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { slugify } from '@/lib/admin/validation/product';

export interface DetailsTabProps {
  input: ProductInput;
  setInput: React.Dispatch<React.SetStateAction<ProductInput>>;
  categories: AdminCategory[];
  isViewer: boolean;
  errors: Record<string, string>;
  slugEditedManually: boolean;
  setSlugEditedManually: (edited: boolean) => void;
}

export function DetailsTab({
  input,
  setInput,
  categories,
  isViewer,
  errors,
  slugEditedManually,
  setSlugEditedManually,
}: DetailsTabProps) {
  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInput((prev) => {
      const next = { ...prev, name: val };
      if (!slugEditedManually) {
        next.slug = slugify(val);
      }
      return next;
    });
  };

  const handleSlugChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSlugEditedManually(true);
    setInput((prev) => ({ ...prev, slug: e.target.value }));
  };

  const handleAddParagraph = () => {
    if (input.description.length >= 10) return;
    setInput((prev) => ({
      ...prev,
      description: [...prev.description, ''],
    }));
  };

  const handleUpdateParagraph = (idx: number, val: string) => {
    setInput((prev) => {
      const nextDesc = [...prev.description];
      nextDesc[idx] = val;
      return { ...prev, description: nextDesc };
    });
  };

  const handleRemoveParagraph = (idx: number) => {
    setInput((prev) => ({
      ...prev,
      description: prev.description.filter((_, i) => i !== idx),
    }));
  };

  const handleAddDetail = () => {
    if (input.details.length >= 20) return;
    setInput((prev) => ({
      ...prev,
      details: [...prev.details, { label: '', value: '' }],
    }));
  };

  const handleUpdateDetail = (idx: number, field: 'label' | 'value', val: string) => {
    setInput((prev) => {
      const nextDetails = [...prev.details];
      nextDetails[idx] = { ...nextDetails[idx], [field]: val };
      return { ...prev, details: nextDetails };
    });
  };

  const handleRemoveDetail = (idx: number) => {
    setInput((prev) => ({
      ...prev,
      details: prev.details.filter((_, i) => i !== idx),
    }));
  };

  const handleBadgeToggle = (badge: 'new' | 'sale' | 'bestseller', checked: boolean) => {
    setInput((prev) => {
      if (checked) {
        return { ...prev, badges: [...prev.badges, badge] };
      }
      return { ...prev, badges: prev.badges.filter((b) => b !== badge) };
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
      {/* Main column: Basics, Description, Details */}
      <div className="lg:col-span-8 space-y-6">
        {/* Basics */}
        <SectionCard title="Basics">
          <div className="space-y-4">
            <div>
              <label
                htmlFor="field-name"
                className="block text-caption font-medium text-fg mb-1.5"
              >
                Name
              </label>
              <Input
                id="field-name"
                value={input.name}
                onChange={handleNameChange}
                disabled={isViewer}
                aria-invalid={Boolean(errors['name'])}
                placeholder="Product name"
              />
              {errors['name'] && (
                <p className="text-caption text-danger mt-1">{errors['name']}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="field-slug"
                className="block text-caption font-medium text-fg mb-1.5"
              >
                URL slug
              </label>
              <Input
                id="field-slug"
                value={input.slug}
                onChange={handleSlugChange}
                disabled={isViewer}
                aria-invalid={Boolean(errors['slug'])}
                placeholder="product-url-slug"
              />
              <p className="text-caption text-fg-muted mt-1 font-mono">
                /products/{input.slug || '...'}
              </p>
              {errors['slug'] && (
                <p className="text-caption text-danger mt-1">{errors['slug']}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="field-subtitle"
                className="block text-caption font-medium text-fg mb-1.5"
              >
                Subtitle
              </label>
              <Input
                id="field-subtitle"
                value={input.subtitle}
                onChange={(e) => setInput((p) => ({ ...p, subtitle: e.target.value }))}
                disabled={isViewer}
                placeholder="A short subtitle"
              />
            </div>
          </div>
        </SectionCard>

        {/* Description */}
        <SectionCard
          title="Description"
          actions={
            !isViewer && input.description.length < 10 ? (
              <Button variant="ghost" size="sm" onClick={handleAddParagraph}>
                <Plus size={14} className="mr-1" />
                Add paragraph
              </Button>
            ) : undefined
          }
        >
          {input.description.length === 0 ? (
            <div className="py-4 text-center text-caption text-fg-muted">
              No description paragraphs. Click "Add paragraph" to write about this product.
            </div>
          ) : (
            <div className="space-y-4">
              {input.description.map((para, idx) => (
                <div key={idx} className="flex items-start gap-3">
                  <div className="flex-1">
                    <Textarea
                      id={`field-description-${idx}`}
                      value={para}
                      onChange={(e) => handleUpdateParagraph(idx, e.target.value)}
                      disabled={isViewer}
                      placeholder={`Paragraph ${idx + 1}`}
                      minRows={3}
                      maxRows={10}
                      aria-invalid={Boolean(errors[`description.${idx}`])}
                    />
                    {errors[`description.${idx}`] && (
                      <p className="text-caption text-danger mt-1">
                        {errors[`description.${idx}`]}
                      </p>
                    )}
                  </div>
                  {!isViewer && (
                    <IconButton
                      aria-label={`Remove paragraph ${idx + 1}`}
                      onClick={() => handleRemoveParagraph(idx)}
                      className="text-fg-muted hover:text-danger shrink-0 mt-1"
                    >
                      <Trash2 size={16} />
                    </IconButton>
                  )}
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        {/* Details */}
        <SectionCard
          title="Details"
          actions={
            !isViewer && input.details.length < 20 ? (
              <Button variant="ghost" size="sm" onClick={handleAddDetail}>
                <Plus size={14} className="mr-1" />
                Add detail
              </Button>
            ) : undefined
          }
        >
          {input.details.length === 0 ? (
            <div className="py-4 text-center text-caption text-fg-muted">
              No extra details. Click "Add detail" to add specifications, materials, or dimensions.
            </div>
          ) : (
            <div className="space-y-3">
              {input.details.map((detail, idx) => (
                <div key={idx} className="flex items-start gap-3">
                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <Input
                        id={`field-details-${idx}-label`}
                        placeholder="Label (e.g. Material)"
                        value={detail.label}
                        onChange={(e) => handleUpdateDetail(idx, 'label', e.target.value)}
                        disabled={isViewer}
                        aria-invalid={Boolean(errors[`details.${idx}`])}
                      />
                    </div>
                    <div>
                      <Input
                        id={`field-details-${idx}-value`}
                        placeholder="Value (e.g. 100% Linen)"
                        value={detail.value}
                        onChange={(e) => handleUpdateDetail(idx, 'value', e.target.value)}
                        disabled={isViewer}
                        aria-invalid={Boolean(errors[`details.${idx}`])}
                      />
                    </div>
                  </div>
                  {!isViewer && (
                    <IconButton
                      aria-label={`Remove detail ${idx + 1}`}
                      onClick={() => handleRemoveDetail(idx)}
                      className="text-fg-muted hover:text-danger shrink-0 mt-1"
                    >
                      <Trash2 size={16} />
                    </IconButton>
                  )}
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      {/* Side column: Status, Organisation */}
      <div className="lg:col-span-4 space-y-6">
        {/* Status */}
        <SectionCard title="Status">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <label
                htmlFor="field-isActive"
                className="text-body font-medium text-fg cursor-pointer"
              >
                Active in the shop
              </label>
              <Switch
                id="field-isActive"
                checked={input.isActive}
                onCheckedChange={(checked) => setInput((p) => ({ ...p, isActive: checked }))}
                disabled={isViewer}
              />
            </div>
            <p className="text-caption text-fg-muted">
              Archived products are hidden from the shop but kept for past orders.
            </p>
          </div>
        </SectionCard>

        {/* Organisation */}
        <SectionCard title="Organisation">
          <div className="space-y-4">
            <div>
              <label
                htmlFor="field-categoryId"
                className="block text-caption font-medium text-fg mb-1.5"
              >
                Category
              </label>
              <Select
                id="field-categoryId"
                aria-label="Category"
                value={input.categoryId}
                onChange={(e) => setInput((p) => ({ ...p, categoryId: e.target.value }))}
                disabled={isViewer}
                aria-invalid={Boolean(errors['categoryId'])}
              >
                <option value="">Choose a category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
              {errors['categoryId'] && (
                <p className="text-caption text-danger mt-1">{errors['categoryId']}</p>
              )}
            </div>

            <div className="space-y-2">
              <span className="block text-caption font-medium text-fg">Badges</span>
              <div className="space-y-2">
                <Checkbox
                  id="badge-new"
                  label="New"
                  checked={input.badges.includes('new')}
                  onCheckedChange={(c) => handleBadgeToggle('new', Boolean(c))}
                  disabled={isViewer}
                />
                <Checkbox
                  id="badge-sale"
                  label="Sale"
                  checked={input.badges.includes('sale')}
                  onCheckedChange={(c) => handleBadgeToggle('sale', Boolean(c))}
                  disabled={isViewer}
                />
                <Checkbox
                  id="badge-bestseller"
                  label="Bestseller"
                  checked={input.badges.includes('bestseller')}
                  onCheckedChange={(c) => handleBadgeToggle('bestseller', Boolean(c))}
                  disabled={isViewer}
                />
              </div>
            </div>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
