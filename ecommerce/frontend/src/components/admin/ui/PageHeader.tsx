'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface PageHeaderProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  back?: {
    href: string;
    label: string;
  };
  badges?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  description,
  back,
  badges,
  actions,
  children,
  className,
}: PageHeaderProps) {
  return (
    <div className={cn('space-y-4 pb-6', className)}>
      {back && (
        <div>
          <Link
            href={back.href}
            className="inline-flex items-center gap-1.5 text-caption font-medium text-fg-muted hover:text-fg transition-colors focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
          >
            <ArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>{back.label}</span>
          </Link>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-display-md font-semibold text-fg tracking-tight">
              {title}
            </h1>
            {badges && <div className="flex items-center gap-2">{badges}</div>}
          </div>
          {description && (
            <p className="text-body text-fg-muted max-w-2xl">{description}</p>
          )}
        </div>

        {actions && <div className="flex items-center gap-3 shrink-0">{actions}</div>}
      </div>

      {children && <div className="pt-2">{children}</div>}
    </div>
  );
}
