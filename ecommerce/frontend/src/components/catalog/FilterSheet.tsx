'use client';

import * as React from 'react';
import { Dialog } from 'radix-ui';
import { motion, AnimatePresence } from 'motion/react';
import { X } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';
import { Button } from '@/components/ui/Button';
import { usePrefersReducedMotion } from '@/lib/motion/use-reduced-motion';
import { spring, duration } from '@/lib/motion/tokens';
import FilterPanel from './FilterPanel';
import type { CatalogQuery } from '@/lib/catalog/query';
import type { Category, Facets } from '@/lib/api/types';

export interface FilterSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: CatalogQuery;
  facets: Facets;
  categories: Category[];
  totalItems: number;
  onChange: (next: CatalogQuery) => void;
}

export default function FilterSheet({
  open,
  onOpenChange,
  query,
  facets,
  categories,
  totalItems,
  onChange,
}: FilterSheetProps) {
  const reduced = usePrefersReducedMotion();

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: duration.base }}
                className="fixed inset-0 z-(--aur-z-overlay) bg-overlay backdrop-blur-xs"
              />
            </Dialog.Overlay>

            <Dialog.Content asChild>
              <motion.div
                initial={reduced ? { opacity: 0 } : { y: '100%' }}
                animate={reduced ? { opacity: 1 } : { y: 0 }}
                exit={reduced ? { opacity: 0 } : { y: '100%' }}
                transition={reduced ? { duration: 0.15 } : spring.snappy}
                className="fixed inset-x-0 bottom-0 top-16 z-(--aur-z-drawer) rounded-t-lg bg-surface shadow-modal flex flex-col focus:outline-none"
              >
                <div className="flex h-16 items-center justify-between border-b border-border px-6 shrink-0">
                  <Dialog.Title className="font-display text-title font-semibold text-fg">
                    Filters
                  </Dialog.Title>
                  <Dialog.Close asChild>
                    <IconButton aria-label="Close filters" onClick={() => onOpenChange(false)}>
                      <X size={20} strokeWidth={1.5} aria-hidden="true" />
                    </IconButton>
                  </Dialog.Close>
                </div>

                <div className="flex-1 overflow-y-auto px-6 py-6">
                  <FilterPanel
                    query={query}
                    facets={facets}
                    categories={categories}
                    onChange={onChange}
                  />
                </div>

                <div className="border-t border-border p-4 bg-surface shrink-0">
                  <Button
                    variant="primary"
                    className="w-full"
                    onClick={() => onOpenChange(false)}
                  >
                    Show {totalItems} results
                  </Button>
                </div>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
