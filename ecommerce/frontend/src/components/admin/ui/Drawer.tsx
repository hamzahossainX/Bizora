'use client';

import * as React from 'react';
import { Dialog as RadixDialog } from 'radix-ui';
import { motion, AnimatePresence } from 'motion/react';
import { X } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';
import { usePrefersReducedMotion } from '@/lib/motion/use-reduced-motion';
import { spring, duration } from '@/lib/motion/tokens';
import { cn } from '@/lib/cn';

export interface DrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

export function Drawer({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
}: DrawerProps) {
  const reduced = usePrefersReducedMotion();

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <RadixDialog.Portal forceMount>
            <RadixDialog.Overlay asChild>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: duration.base }}
                className="fixed inset-0 z-(--aur-z-overlay) bg-overlay backdrop-blur-xs"
              />
            </RadixDialog.Overlay>

            <RadixDialog.Content asChild>
              <motion.div
                initial={reduced ? { opacity: 0 } : { x: '100%', opacity: 1 }}
                animate={reduced ? { opacity: 1 } : { x: 0, opacity: 1 }}
                exit={reduced ? { opacity: 0 } : { x: '100%', opacity: 1 }}
                transition={reduced ? { duration: 0.15 } : spring.snappy}
                className={cn(
                  'fixed right-0 top-0 h-dvh w-full sm:max-w-lg bg-surface/95 backdrop-blur-xl border-l border-border/70 shadow-2xl sm:rounded-l-xl flex flex-col z-(--aur-z-drawer) focus:outline-none',
                  className,
                )}
              >
                {/* Header */}
                <div className="flex h-16 items-center justify-between border-b border-border/70 px-6">
                  <div>
                    {title && (
                      <RadixDialog.Title className="font-display text-title font-semibold text-fg tracking-tight">
                        {title}
                      </RadixDialog.Title>
                    )}
                    {description && (
                      <RadixDialog.Description className="text-body text-fg-muted">
                        {description}
                      </RadixDialog.Description>
                    )}
                  </div>
                  <RadixDialog.Close asChild>
                    <IconButton aria-label="Close panel" onClick={() => onOpenChange(false)}>
                      <X size={20} strokeWidth={1.5} aria-hidden="true" />
                    </IconButton>
                  </RadixDialog.Close>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto p-6">{children}</div>

                {/* Footer */}
                {footer && (
                  <div className="border-t border-border/70 px-6 py-4 flex items-center justify-end gap-3 bg-surface/95 backdrop-blur-xl">
                    {footer}
                  </div>
                )}
              </motion.div>
            </RadixDialog.Content>
          </RadixDialog.Portal>
        )}
      </AnimatePresence>
    </RadixDialog.Root>
  );
}
