'use client';

import * as React from 'react';
import RollingNumber from '@/components/motion/RollingNumber';
import { Sparkline } from './Sparkline';
import { cn } from '@/lib/cn';

export interface StatCardProps {
  label: string;
  value: string;
  hint?: React.ReactNode;
  series?: number[];
  className?: string;
}

export function StatCard({ label, value, hint, series, className }: StatCardProps) {
  return (
    <div
      className={cn(
        'rounded-lg border border-border bg-surface p-6 shadow-xs flex flex-col justify-between',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <span className="text-label-caps text-fg-muted font-medium">{label}</span>
          <div className="font-display text-display-sm font-semibold text-fg mt-2">
            <RollingNumber value={value} />
          </div>
        </div>
        {series && series.length > 0 && (
          <div className="pt-2">
            <Sparkline values={series} label={`${label} trend`} />
          </div>
        )}
      </div>

      {hint && <div className="text-caption text-fg-muted mt-3">{hint}</div>}
    </div>
  );
}
