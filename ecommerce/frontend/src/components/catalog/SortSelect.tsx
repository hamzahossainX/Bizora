import * as React from 'react';
import { Select } from '@/components/ui/Select';
import { SORT_OPTIONS, type CatalogQuery } from '@/lib/catalog/query';

export interface SortSelectProps {
  query: CatalogQuery;
  onChange: (next: CatalogQuery) => void;
}

export default function SortSelect({ query, onChange }: SortSelectProps) {
  const value = query.sort ?? 'featured';

  return (
    <div className="flex items-center gap-2">
      <label htmlFor="sort-select" className="text-small text-fg-muted whitespace-nowrap">
        Sort by
      </label>
      <div className="w-48">
        <Select
          id="sort-select"
          value={value}
          onChange={(e) => {
            const v = e.target.value;
            onChange({
              ...query,
              sort: v === 'featured' ? undefined : (v as CatalogQuery['sort']),
              page: undefined,
            });
          }}
          className="h-10 text-small py-1"
        >
          {SORT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </Select>
      </div>
    </div>
  );
}
