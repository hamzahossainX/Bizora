'use client';

import * as React from 'react';
import { motion } from 'motion/react';
import { usePrefersReducedMotion } from '@/lib/motion/use-reduced-motion';
import { cn } from '@/lib/cn';

export interface SparklineProps {
  values: number[];
  label: string;
  className?: string;
}

export function Sparkline({ values, label, className }: SparklineProps) {
  const reduced = usePrefersReducedMotion();

  const coords = React.useMemo(() => {
    if (!values || values.length === 0) {
      return [
        [0, 16],
        [100, 16],
      ];
    }
    if (values.length === 1) {
      return [
        [0, 16],
        [100, 16],
      ];
    }

    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min;

    return values.map((val, idx) => {
      const x = Number(((idx / (values.length - 1)) * 100).toFixed(1));
      let y = 16;
      if (range > 0) {
        y = Number((30 - ((val - min) / range) * 26).toFixed(1));
      }
      return [x, y];
    });
  }, [values]);

  const pointsString = coords.map(([x, y]) => `${x},${y}`).join(' ');
  const areaPoints = `0,32 ${pointsString} 100,32`;

  return (
    <svg
      viewBox="0 0 100 32"
      role="img"
      aria-label={label}
      className={cn('h-8 w-24 overflow-visible shrink-0', className)}
    >
      <polygon points={areaPoints} className="fill-accent/15" />
      {reduced ? (
        <polyline
          points={pointsString}
          fill="none"
          className="stroke-accent"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <motion.polyline
          points={pointsString}
          fill="none"
          className="stroke-accent"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.8, ease: 'easeOut' }}
        />
      )}
    </svg>
  );
}
