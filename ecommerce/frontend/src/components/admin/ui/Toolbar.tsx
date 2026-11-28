'use client';

import * as React from 'react';
import { Search, X } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';
import { cn } from '@/lib/cn';

export interface ToolbarSearchProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
}

export interface ToolbarProps {
  search?: ToolbarSearchProps;
  children?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export function Toolbar({ search, children, actions, className }: ToolbarProps) {
  const [prevSearchValue, setPrevSearchValue] = React.useState(search?.value ?? '');
  const [query, setQuery] = React.useState(search?.value ?? '');
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  if (search?.value !== undefined && search.value !== prevSearchValue) {
    setPrevSearchValue(search.value);
    setQuery(search.value);
  }

  React.useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;
    setQuery(next);

    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    timerRef.current = setTimeout(() => {
      search?.onChange(next);
    }, 300);
  };

  const handleClear = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    setQuery('');
    search?.onChange('');
  };

  return (
    <div
      className={cn(
        'flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3',
        className,
      )}
    >
      <div className="flex flex-1 flex-wrap items-center gap-3">
        {search && (
          <div className="relative min-w-64 max-w-sm flex-1">
            <Search
              size={18}
              strokeWidth={1.5}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-fg-muted pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={handleInputChange}
              placeholder={search.placeholder || 'Search...'}
              className="h-10 w-full rounded-lg border border-border/70 bg-surface/85 backdrop-blur-xs pl-10 pr-9 text-body text-fg placeholder:text-fg-muted transition-all duration-150 focus-visible:border-accent/60 focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
            />
            {query && (
              <IconButton
                aria-label="Clear search"
                onClick={handleClear}
                className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7 min-h-0 min-w-0"
              >
                <X size={14} strokeWidth={1.5} aria-hidden="true" />
              </IconButton>
            )}
          </div>
        )}
        {children}
      </div>

      {actions && <div className="flex items-center gap-3 shrink-0">{actions}</div>}
    </div>
  );
}
