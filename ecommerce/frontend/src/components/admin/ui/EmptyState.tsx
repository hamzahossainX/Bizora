'use client';

import * as React from 'react';
import { Package, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  text?: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  icon: Icon = Package,
  title,
  text,
  description,
  action,
  className,
}: EmptyStateProps) {
  const subtitle = text || description;
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border border-dashed border-border p-12 text-center',
        className,
      )}
    >
      {Icon && (
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-fg-muted">
          <Icon size={24} strokeWidth={1.5} aria-hidden="true" />
        </div>
      )}

      <h3 className="font-display text-title font-medium text-fg mt-4">{title}</h3>
      {subtitle && <p className="text-body text-fg-muted mt-1 max-w-sm">{subtitle}</p>}

      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
