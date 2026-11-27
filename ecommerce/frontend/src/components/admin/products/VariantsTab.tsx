'use client';

import * as React from 'react';
import { Plus, X, Trash2 } from 'lucide-react';
import { SectionCard } from '@/components/admin/ui/SectionCard';
import { Banner } from '@/components/admin/ui/Banner';
import { StatusPill } from '@/components/admin/ui/StatusPill';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { regenerateVariants, variantTitle } from '@/lib/admin/variants';
import type { OptionInput, VariantInput } from '@/lib/admin/types';
import type { StockStatus } from '@/lib/api/types';

export interface VariantsTabProps {
  options: OptionInput[];
  variants: VariantInput[];
  productNumber?: string;
  errors?: Record<string, string>;
  disabled?: boolean;
  onChange: (options: OptionInput[], variants: VariantInput[]) => void;
}

function computeStockStatus(qty: number): StockStatus {
  if (qty <= 0) return 'out_of_stock';
  if (qty <= 5) return 'low_stock';
  return 'in_stock';
}

export function VariantsTab({
  options,
  variants,
  productNumber = 'NEW',
  errors = {},
  disabled = false,
  onChange,
}: VariantsTabProps) {
  const [removedVariants, setRemovedVariants] = React.useState<VariantInput[]>([]);
  const [newValueInputs, setNewValueInputs] = React.useState<Record<number, string>>({});

  // "Apply to all" inputs
  const [applyPrice, setApplyPrice] = React.useState('');
  const [applyCompareAt, setApplyCompareAt] = React.useState('');
  const [applyStock, setApplyStock] = React.useState('');

  const handleOptionsChange = (nextOptions: OptionInput[]) => {
    const { variants: nextVariants, removed } = regenerateVariants(
      nextOptions,
      variants,
      productNumber,
    );
    if (removed.length > 0) {
      setRemovedVariants((prev) => [...prev, ...removed]);
    }
    onChange(nextOptions, nextVariants);
  };

  const handleAddOption = () => {
    if (disabled || options.length >= 3) return;
    const nextOptions: OptionInput[] = [...options, { name: '', values: [] }];
    handleOptionsChange(nextOptions);
  };

  const handleRemoveOption = (optIdx: number) => {
    if (disabled) return;
    const nextOptions = options.filter((_, i) => i !== optIdx);
    handleOptionsChange(nextOptions);
  };

  const handleOptionNameChange = (optIdx: number, name: string) => {
    if (disabled) return;
    const nextOptions = options.map((opt, i) => (i === optIdx ? { ...opt, name } : opt));
    handleOptionsChange(nextOptions);
  };

  const handleAddValue = (optIdx: number) => {
    const valText = (newValueInputs[optIdx] || '').trim();
    if (!valText || disabled) return;

    const opt = options[optIdx];
    if (!opt || opt.values.some((v) => v.label.toLowerCase() === valText.toLowerCase())) {
      return;
    }

    const nextValues = [...opt.values, { label: valText, swatch: null }];
    const nextOptions = options.map((o, i) => (i === optIdx ? { ...o, values: nextValues } : o));
    setNewValueInputs((prev) => ({ ...prev, [optIdx]: '' }));
    handleOptionsChange(nextOptions);
  };

  const handleRemoveValue = (optIdx: number, valIdx: number) => {
    if (disabled) return;
    const opt = options[optIdx];
    if (!opt) return;

    const nextValues = opt.values.filter((_, i) => i !== valIdx);
    const nextOptions = options.map((o, i) => (i === optIdx ? { ...o, values: nextValues } : o));
    handleOptionsChange(nextOptions);
  };

  const handleSwatchChange = (optIdx: number, valIdx: number, swatch: string) => {
    if (disabled) return;
    const nextOptions = options.map((opt, i) => {
      if (i !== optIdx) return opt;
      return {
        ...opt,
        values: opt.values.map((v, j) => (j === valIdx ? { ...v, swatch } : v)),
      };
    });
    onChange(nextOptions, variants);
  };

  const handleVariantChange = (idx: number, updates: Partial<VariantInput>) => {
    if (disabled) return;
    const nextVariants = variants.map((v, i) => {
      if (i !== idx) return v;
      return { ...v, ...updates };
    });
    onChange(options, nextVariants);
  };

  const handleApplyAll = () => {
    if (disabled) return;
    const nextVariants = variants.map((v) => {
      const updated = { ...v };

      if (applyPrice.trim() !== '') {
        const val = parseFloat(applyPrice);
        if (!isNaN(val)) {
          updated.price = {
            amount: Math.round(val * 100),
            currency: v.price.currency || 'BDT',
          };
        }
      }

      if (applyCompareAt.trim() !== '') {
        const val = parseFloat(applyCompareAt);
        if (!isNaN(val)) {
          updated.compareAtPrice = {
            amount: Math.round(val * 100),
            currency: v.price.currency || 'BDT',
          };
        }
      }

      if (applyStock.trim() !== '') {
        const val = parseInt(applyStock, 10);
        if (!isNaN(val) && val >= 0) {
          updated.availableQuantity = val;
        }
      }

      return updated;
    });

    onChange(options, nextVariants);
  };

  return (
    <div className="space-y-6">
      <datalist id="option-suggestions">
        <option value="Color" />
        <option value="Size" />
        <option value="Scent" />
      </datalist>

      {/* Options Card */}
      <SectionCard
        title="Options"
        description="Add up to 3 options (like size or color) to create variants."
        actions={
          !disabled && options.length < 3 ? (
            <Button type="button" variant="ghost" size="sm" onClick={handleAddOption}>
              <Plus size={14} className="mr-1" />
              Add option
            </Button>
          ) : undefined
        }
      >
        {options.length === 0 ? (
          <div className="py-6 text-center text-body text-fg-muted">
            This product has no options. It sells as a single default variant.
          </div>
        ) : (
          <div className="space-y-6">
            {options.map((opt, optIdx) => {
              const isColor = opt.name.trim().toLowerCase() === 'color';
              return (
                <div
                  key={optIdx}
                  className="rounded-lg border border-border bg-surface p-4 space-y-4"
                >
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex-1 max-w-xs">
                      <label
                        htmlFor={`opt-name-${optIdx}`}
                        className="block text-caption font-medium text-fg mb-1"
                      >
                        Option name
                      </label>
                      <Input
                        id={`opt-name-${optIdx}`}
                        list="option-suggestions"
                        placeholder="e.g. Color, Size"
                        value={opt.name}
                        disabled={disabled}
                        onChange={(e) => handleOptionNameChange(optIdx, e.target.value)}
                        className="text-body"
                      />
                    </div>
                    {!disabled && (
                      <IconButton
                        aria-label="Remove option"
                        onClick={() => handleRemoveOption(optIdx)}
                        className="text-fg-muted hover:text-danger mt-5"
                      >
                        <Trash2 size={16} />
                      </IconButton>
                    )}
                  </div>

                  {/* Values */}
                  <div>
                    <label className="block text-caption font-medium text-fg mb-1.5">
                      Option values
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {opt.values.map((v, valIdx) => (
                        <div
                          key={valIdx}
                          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2 px-3 py-1 text-caption text-fg"
                        >
                          {isColor && (
                            <input
                              type="color"
                              aria-label={`Swatch for ${v.label}`}
                              defaultValue={v.swatch || undefined}
                              onChange={(e) => handleSwatchChange(optIdx, valIdx, e.target.value)}
                              className="size-4 rounded-full border-0 p-0 cursor-pointer bg-transparent"
                            />
                          )}
                          <span className="font-medium">{v.label}</span>
                          {!disabled && (
                            <button
                              type="button"
                              aria-label={`Remove value ${v.label}`}
                              onClick={() => handleRemoveValue(optIdx, valIdx)}
                              className="rounded-full p-0.5 text-fg-muted hover:text-danger"
                            >
                              <X size={12} />
                            </button>
                          )}
                        </div>
                      ))}

                      {!disabled && (
                        <div className="inline-flex items-center">
                          <Input
                            placeholder="Add value"
                            value={newValueInputs[optIdx] || ''}
                            onChange={(e) =>
                              setNewValueInputs((prev) => ({
                                ...prev,
                                [optIdx]: e.target.value,
                              }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddValue(optIdx);
                              }
                            }}
                            className="h-8 w-28 text-caption px-2"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      {/* Deleted Variants Warning Banner */}
      {removedVariants.length > 0 && (
        <Banner tone="warning">
          These variants will be deleted when you save:{' '}
          {removedVariants.map((r) => variantTitle(r.options, options)).join(', ')}.
        </Banner>
      )}

      {/* Variants Table Card */}
      <SectionCard
        title="Variants"
        description="Set price, compare-at price, and stock for each variant."
      >
        <div className="overflow-x-auto border border-border rounded-lg">
          <table className="w-full text-left text-body border-collapse">
            <thead>
              <tr className="border-b border-border bg-surface-2 text-caption font-medium text-fg-muted">
                <th className="py-2.5 px-3">Variant</th>
                <th className="py-2.5 px-3">SKU</th>
                <th className="py-2.5 px-3">Price (৳)</th>
                <th className="py-2.5 px-3">Compare-at (৳)</th>
                <th className="py-2.5 px-3">Stock</th>
                <th className="py-2.5 px-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {/* Apply To All Row */}
              {!disabled && variants.length > 1 && (
                <tr className="border-b border-border bg-surface-2/50 text-caption font-medium">
                  <td className="py-2.5 px-3 text-fg font-semibold">Apply to all</td>
                  <td className="py-2.5 px-3 text-fg-muted">—</td>
                  <td className="py-2.5 px-3">
                    <Input
                      placeholder="Price"
                      aria-label="Apply price to all"
                      value={applyPrice}
                      onChange={(e) => setApplyPrice(e.target.value)}
                      className="h-8 text-caption w-24"
                    />
                  </td>
                  <td className="py-2.5 px-3">
                    <Input
                      placeholder="Compare-at"
                      aria-label="Apply compare-at to all"
                      value={applyCompareAt}
                      onChange={(e) => setApplyCompareAt(e.target.value)}
                      className="h-8 text-caption w-24"
                    />
                  </td>
                  <td className="py-2.5 px-3">
                    <Input
                      type="number"
                      placeholder="Stock"
                      aria-label="Apply stock to all"
                      value={applyStock}
                      onChange={(e) => setApplyStock(e.target.value)}
                      className="h-8 text-caption w-20"
                    />
                  </td>
                  <td className="py-2.5 px-3">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={handleApplyAll}
                      className="h-8 px-3"
                    >
                      Apply
                    </Button>
                  </td>
                </tr>
              )}

              {/* Variant Rows */}
              {variants.map((v, i) => {
                const title = variantTitle(v.options, options);
                const priceInTaka = v.price ? (v.price.amount / 100).toString() : '';
                const compareInTaka = v.compareAtPrice
                  ? (v.compareAtPrice.amount / 100).toString()
                  : '';
                const stockStatus = computeStockStatus(v.availableQuantity);

                return (
                  <tr
                    key={i}
                    className="border-b border-border last:border-b-0 hover:bg-surface-2/30"
                  >
                    <td className="py-2.5 px-3 font-medium text-fg">{title}</td>
                    <td className="py-2.5 px-3">
                      <div>
                        <Input
                          aria-label={`SKU for ${title}`}
                          value={v.sku}
                          disabled={disabled}
                          onChange={(e) => handleVariantChange(i, { sku: e.target.value })}
                          className="h-8 text-caption font-mono w-40"
                        />
                        {errors[`variants.${i}.sku`] && (
                          <p className="text-caption text-danger mt-1">
                            {errors[`variants.${i}.sku`]}
                          </p>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div>
                        <Input
                          type="number"
                          step="any"
                          aria-label={`Price for ${title}`}
                          value={priceInTaka}
                          disabled={disabled}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            handleVariantChange(i, {
                              price: {
                                amount: isNaN(val) ? 0 : Math.round(val * 100),
                                currency: v.price?.currency || 'BDT',
                              },
                            });
                          }}
                          className="h-8 text-caption font-mono w-28"
                        />
                        {errors[`variants.${i}.price`] && (
                          <p className="text-caption text-danger mt-1">
                            {errors[`variants.${i}.price`]}
                          </p>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div>
                        <Input
                          type="number"
                          step="any"
                          aria-label={`Compare-at price for ${title}`}
                          value={compareInTaka}
                          disabled={disabled}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            handleVariantChange(i, {
                              compareAtPrice: isNaN(val)
                                ? null
                                : {
                                    amount: Math.round(val * 100),
                                    currency: v.price?.currency || 'BDT',
                                  },
                            });
                          }}
                          className="h-8 text-caption font-mono w-28"
                        />
                        {errors[`variants.${i}.compareAtPrice`] && (
                          <p className="text-caption text-danger mt-1">
                            {errors[`variants.${i}.compareAtPrice`]}
                          </p>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div>
                        <Input
                          type="number"
                          aria-label={`Stock for ${title}`}
                          value={v.availableQuantity}
                          disabled={disabled}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            handleVariantChange(i, {
                              availableQuantity: isNaN(val) ? 0 : Math.max(0, val),
                            });
                          }}
                          className="h-8 text-caption font-mono w-20"
                        />
                        {errors[`variants.${i}.availableQuantity`] && (
                          <p className="text-caption text-danger mt-1">
                            {errors[`variants.${i}.availableQuantity`]}
                          </p>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusPill kind="stock" value={stockStatus} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}
