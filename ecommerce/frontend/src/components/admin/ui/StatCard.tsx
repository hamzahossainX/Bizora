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
        'group relative overflow-hidden rounded-xl border border-border/70 bg-surface/85 backdrop-blur-md p-6 shadow-xs hover:border-accent/40 hover:shadow-xs transition-all duration-200 flex flex-col justify-between',
        className,
      )}
    >
      {/* Subtle top accent gradient reveal on hover */}
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />

      <div className="flex items-start justify-between gap-4">
        <div>
          <span className="text-label-caps text-fg-muted font-medium tracking-wider">{label}</span>
          <div className="font-display text-display-sm font-semibold text-fg mt-2 tracking-tight">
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
