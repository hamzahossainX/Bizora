'use client';

import * as React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { cn } from '@/lib/cn';

export type BannerTone = 'info' | 'success' | 'warning' | 'danger';

export interface BannerProps {
  tone?: BannerTone;
  title?: React.ReactNode;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

function BannerIcon({ tone }: { tone: BannerTone }) {
  if (tone === 'success') {
    return <CheckCircle2 size={18} strokeWidth={1.5} className="text-success shrink-0" />;
  }
  if (tone === 'warning') {
    return <AlertTriangle size={18} strokeWidth={1.5} className="text-warning shrink-0" />;
  }
  if (tone === 'danger') {
    return <AlertCircle size={18} strokeWidth={1.5} className="text-danger shrink-0" />;
  }
  return <Info size={18} strokeWidth={1.5} className="text-accent shrink-0" />;
}

export function Banner({ tone = 'info', title, children, action, className }: BannerProps) {
  const role = tone === 'danger' ? 'alert' : 'status';

  return (
    <div
      role={role}
      className={cn(
        'flex items-start gap-3 rounded-xl border p-4 text-body backdrop-blur-xs',
        tone === 'info' && 'border-accent/25 bg-accent/5 text-fg',
        tone === 'success' && 'border-success/25 bg-success/5 text-fg',
        tone === 'warning' && 'border-warning/35 bg-warning/10 text-fg',
        tone === 'danger' && 'border-danger/35 bg-danger/10 text-fg',
        className,
      )}
    >
      <div className="pt-0.5">
        <BannerIcon tone={tone} />
      </div>

      <div className="flex-1 space-y-1">
        {title && <div className="font-medium text-fg">{title}</div>}
        <div className="text-body text-fg">{children}</div>
      </div>

      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
