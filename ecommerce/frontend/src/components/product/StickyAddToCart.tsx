'use client';

import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Button } from '@/components/ui/Button';
import { Price } from '@/components/ui/Price';
import { formatMoney } from '@/lib/format/money';
import { spring } from '@/lib/motion/tokens';
import { usePrefersReducedMotion } from '@/lib/motion/use-reduced-motion';
import type { Product, Variant } from '@/lib/api/types';

export interface StickyAddToCartProps {
  product: Product;
  variant: Variant | null;
}

export default function StickyAddToCart({ product, variant }: StickyAddToCartProps) {
  const reduced = usePrefersReducedMotion();
  const [visible, setVisible] = React.useState(false);

  React.useEffect(() => {
    const target = document.getElementById('pdp-add-to-cart');
    if (!target) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setVisible(!entry.isIntersecting);
      },
      { threshold: 0.1 },
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  const price = variant?.price ?? product.price;

  return (
    <div className="lg:hidden">
      <AnimatePresence>
        {visible && (
          <motion.div
            initial={{ y: reduced ? 0 : '100%' }}
            animate={{ y: 0 }}
            exit={{ y: reduced ? 0 : '100%' }}
            transition={reduced ? { duration: 0 } : spring.snappy}
            role="region"
            aria-label="Quick add to cart"
            className="fixed inset-x-0 bottom-0 z-(--aur-z-header) border-t border-border bg-bg pb-safe px-5 pt-3 flex items-center justify-between gap-4 shadow-lg"
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium text-body text-fg truncate">{product.name}</p>
              <Price formatted={formatMoney(price)} size="sm" />
            </div>

            <Button
              variant="primary"
              size="sm"
              onClick={() => document.getElementById('pdp-add-to-cart')?.click()}
            >
              Add to cart
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
