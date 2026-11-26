'use client';

import * as React from 'react';
import { RadioGroup } from 'radix-ui';
import {
  isValueAvailable,
  selectValue,
  type Selection,
} from '@/lib/product/variants';
import type { Product } from '@/lib/api/types';
import { cn } from '@/lib/cn';

export interface VariantPickerProps {
  product: Product;
  selection: Selection;
  onChange: (s: Selection) => void;
}

export default function VariantPicker({ product, selection, onChange }: VariantPickerProps) {
  if (!product.options || product.options.length === 0) {
    return null;
  }

  return (
    <div className="space-y-6">
      {product.options.map((opt) => {
        const isColor = opt.name.toLowerCase() === 'color';
        const selectedValue = selection[opt.name] ?? '';

        return (
          <div key={opt.name} className="space-y-2">
            <p className="text-small">
              <span className="text-fg-muted">{opt.name}:</span> {selectedValue}
            </p>
            <RadioGroup.Root
              aria-label={opt.name}
              value={selectedValue}
              onValueChange={(v) => onChange(selectValue(product, selection, opt.name, v))}
              className="flex flex-wrap gap-2.5"
            >
              {opt.values.map((val) => {
                const isAvailable = isValueAvailable(product, selection, opt.name, val.label);
                const ariaLabel = isAvailable ? val.label : `${val.label}, sold out`;

                if (isColor) {
                  return (
                    <RadioGroup.Item
                      key={val.label}
                      value={val.label}
                      aria-label={ariaLabel}
                      className={cn(
                        'relative size-11 rounded-pill border border-border transition-all cursor-pointer',
                        'data-[state=checked]:ring-2 data-[state=checked]:ring-fg ring-offset-2 ring-offset-bg',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg focus-visible:ring-offset-2',
                        !isAvailable &&
                          'after:absolute after:inset-x-0 after:top-1/2 after:h-px after:-translate-y-1/2 after:rotate-45 after:bg-fg-muted',
                      )}
                      style={{ backgroundColor: val.swatch ?? undefined }}
                      title={ariaLabel}
                    />
                  );
                }

                return (
                  <RadioGroup.Item
                    key={val.label}
                    value={val.label}
                    aria-label={ariaLabel}
                    className={cn(
                      'min-h-11 rounded-pill border border-border-strong px-4 text-small font-medium transition-colors cursor-pointer inline-flex items-center justify-center',
                      'data-[state=checked]:bg-fg data-[state=checked]:text-bg',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg focus-visible:ring-offset-2',
                      !isAvailable && 'line-through text-fg-muted',
                    )}
                  >
                    {val.label}
                  </RadioGroup.Item>
                );
              })}
            </RadioGroup.Root>
          </div>
        );
      })}
    </div>
  );
}
