'use client';

import * as React from 'react';
import { Copy, Check } from 'lucide-react';
import { toast } from '@/stores/admin/toast-store';
import { cn } from '@/lib/cn';

export interface CopyButtonProps {
  value: string;
  label?: string;
  className?: string;
}

export function CopyButton({ value, label = 'Copy', className }: CopyButtonProps) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        toast.success('Copied');
        setTimeout(() => setCopied(false), 1500);
      } else {
        throw new Error('Clipboard not supported');
      }
    } catch {
      toast.error('Could not copy.');
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={`${label} to clipboard`}
      className={cn(
        'inline-flex items-center gap-1 rounded px-2 py-1 text-caption font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2',
        className,
      )}
    >
      {copied ? (
        <Check size={14} className="text-success" aria-hidden="true" />
      ) : (
        <Copy size={14} strokeWidth={1.5} aria-hidden="true" />
      )}
      <span>{copied ? 'Copied' : label}</span>
    </button>
  );
}
