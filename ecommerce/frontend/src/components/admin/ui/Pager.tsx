'use client';

import * as React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { cn } from '@/lib/cn';

export interface PagerProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  className?: string;
}

export function Pager({
  page,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange,
  className,
}: PagerProps) {
  if (totalItems === 0) {
    return <span className="sr-only">No items</span>;
  }

  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, totalItems);
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-4 py-4 text-body text-fg',
        className,
      )}
    >
      <div className="text-body text-fg-muted">
        Showing <span className="font-medium text-fg tabular-nums">{from}</span>–
        <span className="font-medium text-fg tabular-nums">{to}</span> of{' '}
        <span className="font-medium text-fg tabular-nums">{totalItems}</span>
      </div>

      <div className="flex items-center gap-4">
        {onPageSizeChange && (
          <div className="flex items-center gap-2">
            <span className="text-caption text-fg-muted hidden sm:inline">Rows per page:</span>
            <div className="w-20">
              <Select
                aria-label="Rows per page"
                value={String(pageSize)}
                onChange={(e) => onPageSizeChange(parseInt(e.target.value, 10))}
                className="h-9 py-1 px-2 text-caption"
              >
                <option value="25">25</option>
                <option value="50">50</option>
                <option value="100">100</option>
              </Select>
            </div>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onPageChange(page - 1)}
            disabled={!hasPrev}
            aria-label="Previous page"
            className="h-9 px-3 gap-1"
          >
            <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden sm:inline">Previous</span>
          </Button>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => onPageChange(page + 1)}
            disabled={!hasNext}
            aria-label="Next page"
            className="h-9 px-3 gap-1"
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}
