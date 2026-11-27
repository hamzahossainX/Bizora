'use client';

import * as React from 'react';
import { CopyButton } from './CopyButton';
import { cn } from '@/lib/cn';

export interface KeyValueItem {
  label: React.ReactNode;
  value: React.ReactNode;
  mono?: boolean;
  copy?: string;
}

export interface KeyValueListProps {
  items: KeyValueItem[];
  className?: string;
}

export function KeyValueList({ items, className }: KeyValueListProps) {
  return (
    <dl className={cn('divide-y divide-border text-body', className)}>
      {items.map((item, idx) => (
        <div
          key={idx}
          className="flex flex-col sm:grid sm:grid-cols-3 sm:gap-4 py-2.5 first:pt-0 last:pb-0"
        >
          <dt className="text-body font-medium text-fg-muted">{item.label}</dt>
          <dd className="sm:col-span-2 flex items-center gap-2 justify-between sm:justify-start mt-0.5 sm:mt-0 text-fg">
            <span className={cn(item.mono && 'font-mono text-small')}>{item.value}</span>
            {item.copy && <CopyButton value={item.copy} />}
          </dd>
        </div>
      ))}
    </dl>
  );
}
