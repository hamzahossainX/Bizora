'use client';

import * as React from 'react';
import { DropdownMenu as RadixMenu } from 'radix-ui';
import { MoreHorizontal } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';
import { cn } from '@/lib/cn';

export interface MenuItem {
  label: string;
  onSelect: () => void;
  tone?: 'danger';
  disabled?: boolean;
}

export interface MenuProps {
  trigger?: React.ReactNode;
  items: MenuItem[];
  align?: 'start' | 'center' | 'end';
  className?: string;
}

export function Menu({ trigger, items, align = 'end', className }: MenuProps) {
  return (
    <RadixMenu.Root>
      <RadixMenu.Trigger asChild>
        {trigger || (
          <IconButton aria-label="More actions">
            <MoreHorizontal size={18} strokeWidth={1.5} aria-hidden="true" />
          </IconButton>
        )}
      </RadixMenu.Trigger>

      <RadixMenu.Portal>
        <RadixMenu.Content
          align={align}
          sideOffset={4}
          className={cn(
            'z-(--aur-z-popover) min-w-44 rounded-md border border-border bg-surface p-1 shadow-float focus:outline-none',
            className,
          )}
        >
          {items.map((item, idx) => (
            <RadixMenu.Item
              key={idx}
              onSelect={item.onSelect}
              disabled={item.disabled}
              className={cn(
                'relative flex min-h-11 cursor-pointer select-none items-center rounded-sm px-3 py-2 text-body font-medium outline-none transition-colors motion-reduce:transition-none',
                'hover:bg-surface-2 focus:bg-surface-2',
                'disabled:pointer-events-none disabled:opacity-50',
                item.tone === 'danger'
                  ? 'text-danger hover:bg-danger/10 focus:bg-danger/10'
                  : 'text-fg',
              )}
            >
              {item.label}
            </RadixMenu.Item>
          ))}
        </RadixMenu.Content>
      </RadixMenu.Portal>
    </RadixMenu.Root>
  );
}
