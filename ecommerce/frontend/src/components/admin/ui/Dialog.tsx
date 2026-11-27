'use client';

import * as React from 'react';
import { Dialog as RadixDialog } from 'radix-ui';
import { motion, AnimatePresence } from 'motion/react';
import { X } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';
import { usePrefersReducedMotion } from '@/lib/motion/use-reduced-motion';
import { duration } from '@/lib/motion/tokens';
import { cn } from '@/lib/cn';

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
}: DialogProps) {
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
                transition={{ duration: duration.fast }}
                className="fixed inset-0 z-(--aur-z-overlay) bg-overlay backdrop-blur-xs"
              />
            </RadixDialog.Overlay>

            <div className="fixed inset-0 z-(--aur-z-modal) flex items-center justify-center p-4">
              <RadixDialog.Content asChild>
                <motion.div
                  initial={
                    reduced
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.98 }
                  }
                  animate={
                    reduced
                      ? { opacity: 1 }
                      : { opacity: 1, scale: 1 }
                  }
                  exit={
                    reduced
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.98 }
                  }
                  transition={{ duration: duration.fast, ease: [0.16, 1, 0.3, 1] }}
                  className={cn(
                    'relative w-full max-w-lg rounded-lg border border-border bg-surface p-6 shadow-modal focus:outline-none',
                    className,
                  )}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      {title && (
                        <RadixDialog.Title className="font-display text-title font-semibold text-fg">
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
                      <IconButton aria-label="Close dialog" onClick={() => onOpenChange(false)}>
                        <X size={18} strokeWidth={1.5} aria-hidden="true" />
                      </IconButton>
                    </RadixDialog.Close>
                  </div>

                  <div className="mt-4">{children}</div>

                  {footer && (
                    <div className="mt-6 flex items-center justify-end gap-3">{footer}</div>
                  )}
                </motion.div>
              </RadixDialog.Content>
            </div>
          </RadixDialog.Portal>
        )}
      </AnimatePresence>
    </RadixDialog.Root>
  );
}
