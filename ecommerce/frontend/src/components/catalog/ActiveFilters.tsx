import * as React from 'react';
import { Button } from '@/components/ui/Button';
import type { CatalogQuery } from '@/lib/catalog/query';

export interface ActiveFiltersProps {
  chips: { key: string; label: string; next: CatalogQuery }[];
  onRemove: (next: CatalogQuery) => void;
  onClearAll: () => void;
}

export default function ActiveFilters({ chips, onRemove, onClearAll }: ActiveFiltersProps) {
  if (chips.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 pt-4">
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          onClick={() => onRemove(chip.next)}
          aria-label={`Remove filter ${chip.label}`}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-pill bg-surface-2 border border-border text-small text-fg hover:border-border-strong transition-colors cursor-pointer"
        >
          <span>{chip.label}</span>
          <span aria-hidden="true" className="text-fg-muted font-bold text-caption">
            ✕
          </span>
        </button>
      ))}
      <Button
        variant="link"
        onClick={onClearAll}
        className="text-small text-fg-muted hover:text-fg px-1 h-auto"
      >
        Clear all
      </Button>
    </div>
  );
}
