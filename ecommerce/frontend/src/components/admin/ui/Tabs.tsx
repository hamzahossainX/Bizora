'use client';

import * as React from 'react';
import { Tabs as RadixTabs } from 'radix-ui';
import { cn } from '@/lib/cn';

export interface TabItem {
  value: string;
  label: string;
  count?: number;
}

export interface TabsProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (val: string) => void;
  tabs: TabItem[];
  children?: React.ReactNode;
  className?: string;
}

export function Tabs({ value, defaultValue, onValueChange, tabs, children, className }: TabsProps) {
  const initialValue = value ?? defaultValue ?? (tabs[0]?.value || '');

  return (
    <RadixTabs.Root
      value={value}
      defaultValue={initialValue}
      onValueChange={onValueChange}
      className={cn('w-full', className)}
    >
      <RadixTabs.List className="flex items-center gap-6 border-b border-border/70 overflow-x-auto">
        {tabs.map((tab) => (
          <RadixTabs.Trigger
            key={tab.value}
            value={tab.value}
            onClick={() => onValueChange?.(tab.value)}
            className={cn(
              'group relative flex items-center gap-2 py-3 text-body font-medium text-fg-muted transition-colors motion-reduce:transition-none hover:text-fg focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2',
              'border-b-2 border-transparent -mb-px',
              'data-[state=active]:border-accent data-[state=active]:text-fg font-medium',
            )}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-caption tabular-nums text-fg-muted transition-colors group-data-[state=active]:bg-accent/15 group-data-[state=active]:text-accent">
                {tab.count}
              </span>
            )}
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      {children ||
        tabs.map((tab) => (
          <RadixTabs.Content key={tab.value} value={tab.value} tabIndex={-1} className="hidden" />
        ))}
    </RadixTabs.Root>
  );
}

export const TabsContent = RadixTabs.Content;
