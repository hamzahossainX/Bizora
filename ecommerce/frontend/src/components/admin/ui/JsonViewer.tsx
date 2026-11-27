'use client';

import * as React from 'react';
import { CopyButton } from './CopyButton';
import { cn } from '@/lib/cn';

export interface JsonViewerProps {
  value: unknown;
  title?: string;
  defaultOpen?: boolean;
  className?: string;
}

export function JsonViewer({
  value,
  title = 'Raw JSON',
  defaultOpen = false,
  className,
}: JsonViewerProps) {
  const jsonString = React.useMemo(() => {
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }, [value]);

  return (
    <details
      open={defaultOpen}
      className={cn(
        'group rounded-md border border-border bg-surface p-4 transition-colors',
        className,
      )}
    >
      <summary className="flex cursor-pointer select-none items-center justify-between text-body font-medium text-fg-muted transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2">
        <span className="font-medium text-fg">{title}</span>
      </summary>

      <div className="mt-3 space-y-2">
        <div className="flex justify-end">
          <CopyButton value={jsonString} label="Copy JSON" />
        </div>
        <pre className="font-mono text-small overflow-auto max-h-96 rounded bg-surface-2 p-3 text-fg border border-border leading-relaxed">
          {jsonString}
        </pre>
      </div>
    </details>
  );
}
