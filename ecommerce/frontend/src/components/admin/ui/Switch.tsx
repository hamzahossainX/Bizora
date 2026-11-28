'use client';

import * as React from 'react';
import { Switch as RadixSwitch } from 'radix-ui';
import { cn } from '@/lib/cn';

export interface SwitchProps {
  id?: string;
  label?: string;
  hint?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  value?: string;
  className?: string;
  'aria-label'?: string;
}

export function Switch({
  id: explicitId,
  label,
  hint,
  checked,
  defaultChecked,
  onCheckedChange,
  disabled,
  required,
  name,
  value,
  className,
  'aria-label': ariaLabel,
}: SwitchProps) {
  const generatedId = React.useId();
  const id = explicitId || generatedId;

  return (
    <div className={cn('flex items-start gap-3 min-h-11 py-1.5', className)}>
      <RadixSwitch.Root
        id={id}
        checked={checked}
        defaultChecked={defaultChecked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        required={required}
        name={name}
        value={value}
        aria-label={ariaLabel || label}
        className={cn(
          'peer inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
          'bg-border-strong data-[state=checked]:bg-accent data-[state=checked]:shadow-xs',
        )}
      >
        <RadixSwitch.Thumb
          className={cn(
            'pointer-events-none block h-5 w-5 rounded-full bg-surface shadow-xs transition-transform motion-reduce:transition-none data-[state=checked]:translate-x-5 data-[state=unchecked]:translate-x-0',
          )}
        />
      </RadixSwitch.Root>

      {label && (
        <div className="flex flex-col select-none">
          <label
            htmlFor={id}
            className={cn(
              'text-body font-medium text-fg cursor-pointer',
              disabled && 'cursor-not-allowed opacity-50',
            )}
          >
            {label}
          </label>
          {hint && <span className="text-caption text-fg-muted">{hint}</span>}
        </div>
      )}
    </div>
  );
}
