'use client';

import * as React from 'react';
import { cn } from '@/lib/cn';

export interface BarChartItem {
  label: string;
  value: number;
  display: string;
}

export interface BarChartProps {
  data: BarChartItem[];
  label: string;
  className?: string;
}

export function BarChart({ data, label, className }: BarChartProps) {
  const maxValue = React.useMemo(() => {
    if (!data || data.length === 0) return 1;
    const max = Math.max(...data.map((d) => d.value));
    return max > 0 ? max : 1;
  }, [data]);

  return (
    <div className={cn('w-full space-y-2', className)} role="region" aria-label={label}>
      {/* Accessible table */}
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Label</th>
            <th scope="col">Value</th>
          </tr>
        </thead>
        <tbody>
          {data.map((item, idx) => (
            <tr key={idx}>
              <td>{item.label}</td>
              <td>{item.display}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Visual Chart */}
      <div className="flex h-44 items-end gap-1.5 pt-6 px-1 border-b border-border/80">
        {data.map((item, idx) => {
          const heightPct = Math.max(4, Math.round((item.value / maxValue) * 100));
          return (
            <div
              key={idx}
              className="group relative flex-1 flex flex-col items-center h-full justify-end"
            >
              <div
                style={{ height: `${heightPct}%` }}
                className="w-full rounded-t-xs bg-gradient-to-t from-accent/50 via-accent/75 to-accent transition-all duration-200 group-hover:from-accent group-hover:via-accent group-hover:to-accent shadow-xs"
                title={`${item.label}: ${item.display}`}
              />
              {/* Tooltip hint on hover */}
              <div className="pointer-events-none absolute -top-8 hidden rounded-md bg-surface/95 backdrop-blur-md border border-border/80 px-2.5 py-1 text-caption font-medium text-fg shadow-float group-hover:block z-10 whitespace-nowrap">
                {item.label}: {item.display}
              </div>
            </div>
          );
        })}
      </div>

      {/* X-axis labels every 7th or last */}
      <div className="flex justify-between text-caption text-fg-muted px-1">
        {data.map((item, idx) => {
          const shouldShow = idx % 7 === 0 || idx === data.length - 1;
          return (
            <span
              key={idx}
              className={cn(
                'text-caption truncate',
                shouldShow ? 'opacity-100' : 'opacity-0 select-none pointer-events-none',
              )}
            >
              {item.label}
            </span>
          );
        })}
      </div>
    </div>
  );
}
