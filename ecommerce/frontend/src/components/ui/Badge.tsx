import * as React from 'react';
import { cn } from '@/lib/cn';

export interface BadgeProps extends React.ComponentProps<'span'> {
  variant?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
}

export function Badge({ variant = 'neutral', className, children, ...props }: BadgeProps) {
  const variantClasses = {
    neutral: 'bg-surface-2 text-fg border border-border/60',
    accent: 'bg-accent text-accent-fg font-semibold shadow-xs',
    success: 'bg-success/15 text-success border border-success/30 font-medium',
    warning: 'bg-warning/15 text-warning border border-warning/30 font-medium',
    danger: 'bg-danger/15 text-danger border border-danger/30 font-medium',
  }[variant];

  return (
    <span
      className={cn(
        'text-label-caps rounded-pill px-2.5 py-1 inline-flex items-center justify-center font-medium',
        variantClasses,
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}
