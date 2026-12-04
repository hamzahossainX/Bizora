'use client';

import * as React from 'react';
import { motion } from 'motion/react';
import { usePrefersReducedMotion } from '@/lib/motion/use-reduced-motion';
import { cn } from '@/lib/cn';

export interface ShimmerBadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  variant?: 'accent' | 'neutral';
  className?: string;
}

export function ShimmerBadge({
  children,
  variant = 'accent',
  className,
  ...props
}: ShimmerBadgeProps) {
  const reduced = usePrefersReducedMotion();

  return (
    <div
      className={cn(
        'relative inline-flex items-center overflow-hidden rounded-pill px-2.5 py-0.5 text-xs font-medium uppercase tracking-wider',
        variant === 'accent'
          ? 'bg-accent text-accent-fg'
          : 'bg-surface-2 text-fg border border-border',
        className,
      )}
      {...props}
    >
      {!reduced && (
        <motion.div
          initial={{ x: '-100%' }}
          animate={{ x: '200%' }}
          transition={{
            repeat: Infinity,
            repeatDelay: 2.5,
            duration: 1.2,
            ease: 'easeInOut',
          }}
          className="pointer-events-none absolute inset-0 w-1/2 -skew-x-12 bg-linear-to-r from-transparent via-white/25 to-transparent"
          aria-hidden="true"
        />
      )}
      <span className="relative z-10">{children}</span>
    </div>
  );
}

export default ShimmerBadge;
