'use client';

import * as React from 'react';
import { cn } from '@/lib/cn';

export interface TextareaProps extends React.ComponentProps<'textarea'> {
  minRows?: number;
  maxRows?: number;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    {
      className,
      minRows = 3,
      maxRows = 12,
      rows: initialRows,
      onChange,
      value,
      defaultValue,
      ...props
    },
    ref,
  ) => {
    const internalRef = React.useRef<HTMLTextAreaElement | null>(null);
    const combinedRef = (node: HTMLTextAreaElement | null) => {
      internalRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    };

    const calculateRows = React.useCallback(
      (text: string) => {
        const lines = text.split('\n').length;
        return Math.min(Math.max(lines, minRows), maxRows);
      },
      [minRows, maxRows],
    );

    const [currentRows, setCurrentRows] = React.useState<number>(() => {
      const initialText = (value ?? defaultValue ?? '') as string;
      return initialText ? calculateRows(initialText) : (initialRows ?? minRows);
    });

    React.useEffect(() => {
      if (value !== undefined) {
        setCurrentRows(calculateRows(String(value)));
      }
    }, [value, calculateRows]);

    const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      setCurrentRows(calculateRows(e.target.value));
      onChange?.(e);
    };

    return (
      <textarea
        ref={combinedRef}
        rows={currentRows}
        onChange={handleChange}
        value={value}
        defaultValue={defaultValue}
        className={cn(
          'w-full rounded-sm border border-border-strong bg-surface px-4 py-3 text-body text-fg placeholder:text-fg-muted transition-[border-color,background-color] motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 aria-[invalid=true]:border-danger disabled:cursor-not-allowed disabled:opacity-50 resize-y',
          className,
        )}
        {...props}
      />
    );
  },
);

Textarea.displayName = 'Textarea';
