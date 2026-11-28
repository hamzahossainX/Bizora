'use client';

import * as React from 'react';
import { cn } from '@/lib/cn';

export interface SectionCardProps {
  id?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function SectionCard({
  id: explicitId,
  title,
  description,
  actions,
  children,
  className,
}: SectionCardProps) {
  const generatedId = React.useId();
  const headingId = explicitId || generatedId;

  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        'rounded-xl border border-border/70 bg-surface/85 backdrop-blur-md p-6 shadow-xs space-y-4 transition-all duration-200',
        className,
      )}
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-border/70 pb-4">
        <div className="space-y-0.5">
          <h2
            id={headingId}
            className="font-display text-title font-semibold text-fg tracking-tight"
          >
            {title}
          </h2>
          {description && <p className="text-body text-fg-muted">{description}</p>}
        </div>
        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
      </div>

      <div>{children}</div>
    </section>
  );
}
