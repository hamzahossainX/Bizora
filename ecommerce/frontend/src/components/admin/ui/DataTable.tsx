'use client';

import * as React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useAdminUiStore } from '@/stores/admin/ui-store';
import { Checkbox } from '@/components/ui/Checkbox';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';

export interface ColumnDef<T> {
  key?: string;
  id?: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  align?: 'left' | 'right';
  sortKey?: string;
  className?: string;
}

export type Column<T> = ColumnDef<T>;

export interface DataTableProps<T> {
  columns: ColumnDef<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  empty?: React.ReactNode;
  sort?: string;
  onSortChange?: (sortKey: string) => void;
  selectable?: boolean;
  selected?: string[];
  onSelectedChange?: (ids: string[]) => void;
  caption: string;
  rowLabel?: (row: T) => string;
  onRowClick?: (row: T) => void;
  className?: string;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  empty,
  sort,
  onSortChange,
  selectable = false,
  selected = [],
  onSelectedChange,
  caption,
  rowLabel,
  onRowClick,
  className,
}: DataTableProps<T>) {
  const density = useAdminUiStore((s) => s.density);
  const rowHeightClass = density === 'comfortable' ? 'h-14' : 'h-11';

  const allIds = React.useMemo(() => rows.map(rowKey), [rows, rowKey]);
  const allSelected = allIds.length > 0 && allIds.every((id) => selected.includes(id));

  const handleSelectAll = (checked: boolean) => {
    if (!onSelectedChange) return;
    if (checked) {
      const set = new Set([...selected, ...allIds]);
      onSelectedChange(Array.from(set));
    } else {
      onSelectedChange(selected.filter((id) => !allIds.includes(id)));
    }
  };

  const handleSelectRow = (id: string, checked: boolean) => {
    if (!onSelectedChange) return;
    if (checked) {
      onSelectedChange([...selected, id]);
    } else {
      onSelectedChange(selected.filter((i) => i !== id));
    }
  };

  const totalCols = columns.length + (selectable ? 1 : 0);

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label={caption || 'Data table'}
      className={cn(
        'w-full overflow-x-auto rounded-xl border border-border/70 bg-surface/90 backdrop-blur-md shadow-xs focus-visible:outline-2 focus-visible:outline-focus',
        className,
      )}
    >
      <table className="w-full text-left border-collapse">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border/70 bg-surface-2/50 text-label-caps text-fg-muted font-medium tracking-wider">
            {selectable && (
              <th scope="col" className="w-12 px-4 py-3">
                <Checkbox
                  id="select-all-checkbox"
                  label={<span className="sr-only">Select all on this page</span>}
                  checked={allSelected}
                  onCheckedChange={(checked) => handleSelectAll(checked)}
                />
              </th>
            )}
            {columns.map((col) => {
              const isAsc = sort?.endsWith('-asc');
              const ariaSort = !col.sortKey
                ? undefined
                : sort === col.sortKey
                  ? isAsc
                    ? 'ascending'
                    : 'descending'
                  : 'none';

              return (
                <th
                  key={col.key || col.id || col.header}
                  scope="col"
                  aria-sort={ariaSort}
                  className={cn(
                    'px-4 py-3',
                    col.align === 'right' ? 'text-right' : 'text-left',
                    col.className,
                  )}
                >
                  {col.sortKey && onSortChange ? (
                    <button
                      type="button"
                      onClick={() => {
                        const base = col.sortKey!.split('-')[0];
                        const nextSort = sort === `${base}-desc` ? `${base}-asc` : `${base}-desc`;
                        onSortChange(col.sortKey || nextSort);
                      }}
                      className="inline-flex items-center gap-1.5 hover:text-fg transition-colors focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                    >
                      <span>{col.header}</span>
                      {sort === `${col.sortKey?.split('-')[0]}-asc` ? (
                        <ArrowUp size={14} aria-hidden="true" />
                      ) : sort === `${col.sortKey?.split('-')[0]}-desc` ? (
                        <ArrowDown size={14} aria-hidden="true" />
                      ) : (
                        <ArrowUpDown size={14} className="opacity-40" aria-hidden="true" />
                      )}
                    </button>
                  ) : (
                    <span>{col.header}</span>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60 text-body text-fg">
          {loading ? (
            Array.from({ length: 8 }, (_, i) => (
              <tr key={i} className={cn('animate-pulse', rowHeightClass)} aria-hidden="true">
                {selectable && (
                  <td className="px-4 py-3">
                    <Skeleton className="h-4 w-4 rounded-sm" />
                  </td>
                )}
                {columns.map((col) => (
                  <td
                    key={col.key || col.id || col.header}
                    className={cn('px-4 py-3', col.className)}
                  >
                    <Skeleton className="h-4 w-3/4 rounded-sm" />
                  </td>
                ))}
              </tr>
            ))
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={totalCols} className="px-4 py-12 text-center text-fg-muted">
                {empty || 'No records found.'}
              </td>
            </tr>
          ) : (
            rows.map((row) => {
              const id = rowKey(row);
              const isSelected = selected.includes(id);
              const label = rowLabel ? rowLabel(row) : id;

              return (
                <tr
                  key={id}
                  onClick={() => onRowClick?.(row)}
                  className={cn(
                    'transition-colors duration-150 hover:bg-surface-2/70 hover:bg-accent/5',
                    isSelected && 'bg-accent/10 hover:bg-accent/15',
                    onRowClick && 'cursor-pointer',
                    rowHeightClass,
                  )}
                >
                  {selectable && (
                    <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        id={`select-row-${id}`}
                        label={<span className="sr-only">{`Select ${label}`}</span>}
                        checked={isSelected}
                        onCheckedChange={(checked) => handleSelectRow(id, checked)}
                      />
                    </td>
                  )}
                  {columns.map((col) => (
                    <td
                      key={col.key || col.id || col.header}
                      className={cn(
                        'px-4 py-3',
                        col.align === 'right' && 'text-right tabular-nums',
                        col.className,
                      )}
                    >
                      {col.cell(row)}
                    </td>
                  ))}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
