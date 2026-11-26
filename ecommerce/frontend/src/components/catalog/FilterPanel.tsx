'use client';

import * as React from 'react';
import { Slider } from 'radix-ui';
import { Checkbox } from '@/components/ui/Checkbox';
import { formatMoney } from '@/lib/format/money';
import { toggleValue, withFilter, type CatalogQuery } from '@/lib/catalog/query';
import type { Category, Facets } from '@/lib/api/types';
import { cn } from '@/lib/cn';

export default function FilterPanel({
  query,
  facets,
  categories,
  onChange,
  className,
}: {
  query: CatalogQuery;
  facets: Facets;
  categories: Category[];
  onChange: (next: CatalogQuery) => void;
  className?: string;
}) {
  const catCountMap = new Map(facets.categories.map((c) => [c.slug, c.count]));
  const minPrice = facets.price?.min.amount ?? 0;
  const maxPrice = facets.price?.max.amount ?? 100000;
  const targetMin = query.minPrice ?? minPrice;
  const targetMax = query.maxPrice ?? maxPrice;

  const [prevBounds, setPrevBounds] = React.useState([
    query.minPrice,
    query.maxPrice,
    minPrice,
    maxPrice,
  ]);
  const [sliderVal, setSliderVal] = React.useState<number[]>([targetMin, targetMax]);

  if (
    prevBounds[0] !== query.minPrice ||
    prevBounds[1] !== query.maxPrice ||
    prevBounds[2] !== minPrice ||
    prevBounds[3] !== maxPrice
  ) {
    setPrevBounds([query.minPrice, query.maxPrice, minPrice, maxPrice]);
    setSliderVal([targetMin, targetMax]);
  }

  return (
    <div className={cn('space-y-8 divide-y divide-border text-fg', className)}>
      <fieldset className="space-y-3 pt-0">
        <legend className="text-label-caps text-fg-muted mb-3">Category</legend>
        <div className="space-y-2">
          <label className="flex items-center gap-2.5 text-body-sm cursor-pointer">
            <input
              type="radio"
              name="catalog-category"
              checked={!query.category}
              onChange={() => onChange(withFilter(query, { category: undefined }))}
              className="accent-fg size-4"
            />
            <span>All</span>
          </label>
          {categories.map((cat) => {
            const count = catCountMap.get(cat.slug) ?? 0;
            const isSelected = query.category === cat.slug;
            const isDisabled = count === 0 && !isSelected;
            return (
              <label
                key={cat.id}
                className={cn(
                  'flex items-center gap-2.5 text-body-sm cursor-pointer',
                  isDisabled && 'opacity-40 cursor-not-allowed',
                )}
              >
                <input
                  type="radio"
                  name="catalog-category"
                  value={cat.slug}
                  checked={isSelected}
                  disabled={isDisabled}
                  onChange={() => onChange(withFilter(query, { category: cat.slug }))}
                  className="accent-fg size-4"
                />
                <span>
                  {cat.name} <span className="text-fg-muted">({count})</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {facets.price && (
        <fieldset className="space-y-4 pt-6">
          <legend className="text-label-caps text-fg-muted mb-3">Price</legend>
          <div className="px-1">
            <Slider.Root
              min={minPrice}
              max={maxPrice}
              step={10000}
              value={sliderVal}
              onValueChange={setSliderVal}
              onValueCommit={(v) =>
                onChange(
                  withFilter(query, {
                    minPrice: v[0] === minPrice ? undefined : v[0],
                    maxPrice: v[1] === maxPrice ? undefined : v[1],
                  }),
                )
              }
              className="relative flex items-center select-none touch-none w-full h-5"
            >
              <Slider.Track className="bg-border relative grow rounded-pill h-1.5">
                <Slider.Range className="absolute bg-fg rounded-pill h-full" />
              </Slider.Track>
              <Slider.Thumb
                aria-label="Minimum price"
                className="block size-4.5 bg-surface border-2 border-fg rounded-pill shadow-xs focus:outline-none focus:ring-2 focus:ring-fg"
              />
              <Slider.Thumb
                aria-label="Maximum price"
                className="block size-4.5 bg-surface border-2 border-fg rounded-pill shadow-xs focus:outline-none focus:ring-2 focus:ring-fg"
              />
            </Slider.Root>
          </div>
          <div className="flex justify-between text-caption text-fg-muted">
            <span>{formatMoney({ amount: sliderVal[0], currency: 'BDT' })}</span>
            <span>{formatMoney({ amount: sliderVal[1], currency: 'BDT' })}</span>
          </div>
        </fieldset>
      )}

      {facets.colors.length > 0 && (
        <fieldset className="space-y-3 pt-6">
          <legend className="text-label-caps text-fg-muted mb-3">Color</legend>
          <div className="flex flex-wrap gap-2">
            {facets.colors.map((c) => {
              const isChecked = query.color?.includes(c.label) ?? false;
              const isDisabled = c.count === 0 && !isChecked;
              return (
                <label
                  key={c.label}
                  aria-label={`${c.label} (${c.count})`}
                  className={cn(
                    'relative inline-flex items-center justify-center cursor-pointer',
                    isDisabled && 'opacity-30 cursor-not-allowed',
                  )}
                >
                  <input
                    type="checkbox"
                    aria-label={`${c.label} (${c.count})`}
                    checked={isChecked}
                    disabled={isDisabled}
                    onChange={() =>
                      onChange(withFilter(query, { color: toggleValue(query.color, c.label) }))
                    }
                    className="sr-only peer"
                  />
                  <span
                    className={cn(
                      'size-11 rounded-pill border border-border inline-block transition-transform peer-focus-visible:ring-2 peer-focus-visible:ring-fg peer-focus-visible:ring-offset-2',
                      isChecked && 'ring-2 ring-fg ring-offset-2',
                    )}
                    style={{ backgroundColor: c.swatch ?? undefined }}
                    title={`${c.label} (${c.count})`}
                  />
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      {facets.sizes.length > 0 && (
        <fieldset className="space-y-3 pt-6">
          <legend className="text-label-caps text-fg-muted mb-3">Size</legend>
          <div className="flex flex-wrap gap-2">
            {facets.sizes.map((s) => {
              const isChecked = query.size?.includes(s.label) ?? false;
              const isDisabled = s.count === 0 && !isChecked;
              return (
                <button
                  key={s.label}
                  type="button"
                  disabled={isDisabled}
                  onClick={() =>
                    onChange(withFilter(query, { size: toggleValue(query.size, s.label) }))
                  }
                  className={cn(
                    'min-h-10 px-3.5 rounded-pill border text-body-sm font-medium transition-colors cursor-pointer',
                    isChecked
                      ? 'bg-fg text-bg border-fg'
                      : 'bg-surface border-border text-fg hover:border-border-strong',
                    isDisabled && 'opacity-30 cursor-not-allowed line-through',
                  )}
                >
                  {s.label} ({s.count})
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      <fieldset className="space-y-3 pt-6">
        <legend className="text-label-caps text-fg-muted mb-3">Availability</legend>
        <Checkbox
          id="in-stock-filter"
          label="In stock only"
          checked={query.inStock ?? false}
          onCheckedChange={(checked) =>
            onChange(withFilter(query, { inStock: checked ? true : undefined }))
          }
        />
      </fieldset>
    </div>
  );
}
