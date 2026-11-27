'use client';

import * as React from 'react';
import { Badge } from '@/components/ui/Badge';
import { statusPill, type StatusKind } from '@/lib/admin/status';

export interface StatusPillProps {
  kind: StatusKind;
  value: string | boolean;
  className?: string;
}

export function StatusPill({ kind, value, className }: StatusPillProps) {
  const { variant, label } = statusPill(kind, value);
  return (
    <Badge variant={variant} className={className}>
      {label}
    </Badge>
  );
}
