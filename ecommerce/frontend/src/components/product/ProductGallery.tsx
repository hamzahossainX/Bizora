'use client';

import * as React from 'react';
import Image from 'next/image';
import { Dialog } from 'radix-ui';
import { Maximize2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { duration } from '@/lib/motion/tokens';
import type { Image as ApiImage } from '@/lib/api/types';
import { cn } from '@/lib/cn';

export interface ProductGalleryProps {
  images: ApiImage[];
  productName: string;
}

export default function ProductGallery({ images, productName }: ProductGalleryProps) {
  const [index, setIndex] = React.useState(0);
  const [isZoomOpen, setIsZoomOpen] = React.useState(false);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  const safeImages = images.length > 0 ? images : [{ url: '', alt: '' }];
  const currentImage = safeImages[index] ?? safeImages[0];
  const total = safeImages.length;

  // Mobile scroll observer
  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el || total <= 1) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const idxStr = entry.target.getAttribute('data-slide-index');
            if (idxStr !== null) {
              setIndex(parseInt(idxStr, 10));
            }
          }
        });
      },
      { root: el, threshold: 0.6 },
    );

    const slides = el.querySelectorAll('[data-slide-index]');
    slides.forEach((s) => observer.observe(s));

    return () => observer.disconnect();
  }, [total]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setIndex((prev) => (prev > 0 ? prev - 1 : total - 1));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setIndex((prev) => (prev < total - 1 ? prev + 1 : 0));
    }
  };

  return (
    <div>
      {/* Desktop Gallery */}
      <div className="hidden lg:block">
        <div
          data-gallery-main
          role="region"
          tabIndex={0}
          aria-label={`${productName} images`}
          onKeyDown={handleKeyDown}
          className="relative aspect-4/5 overflow-hidden rounded-lg bg-surface-2 focus:outline-none focus:ring-2 focus:ring-fg focus:ring-offset-2"
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={currentImage.url}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: duration.fast }}
              className="absolute inset-0"
            >
              {currentImage.url && (
                <Image
                  src={currentImage.url}
                  alt={currentImage.alt || productName}
                  fill
                  priority
                  sizes="(min-width: 1024px) 58vw, 100vw"
                  className="object-cover"
                />
              )}
            </motion.div>
          </AnimatePresence>

          <button
            type="button"
            aria-label="Zoom image"
            onClick={() => setIsZoomOpen(true)}
            className="absolute bottom-4 right-4 z-10 p-2.5 rounded-full bg-surface/80 hover:bg-surface text-fg backdrop-blur-xs shadow-xs transition-colors cursor-pointer"
          >
            <Maximize2 className="size-5" />
          </button>
        </div>

        {total > 1 && (
          <div className="mt-4 flex gap-3">
            {safeImages.map((img, i) => (
              <button
                key={img.url || i}
                type="button"
                aria-label={`Show image ${i + 1} of ${total}`}
                aria-pressed={index === i}
                onClick={() => setIndex(i)}
                className={cn(
                  'size-20 rounded-md overflow-hidden relative border transition-all cursor-pointer',
                  index === i
                    ? 'ring-2 ring-fg border-fg'
                    : 'border-border opacity-70 hover:opacity-100',
                )}
              >
                {img.url && (
                  <Image src={img.url} alt="" fill className="object-cover" sizes="80px" />
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Mobile Gallery */}
      <div className="lg:hidden relative">
        <div
          ref={scrollRef}
          tabIndex={0}
          aria-label="Product images"
          className="flex snap-x snap-mandatory overflow-x-auto scrollbar-none focus-visible:outline-2 focus-visible:outline-accent"
        >
          {safeImages.map((img, i) => (
            <div
              key={img.url || i}
              data-slide-index={i}
              className="snap-center shrink-0 w-full relative aspect-4/5 overflow-hidden rounded-lg bg-surface-2"
            >
              {img.url && (
                <Image
                  src={img.url}
                  alt={img.alt || productName}
                  fill
                  priority={i === 0}
                  className="object-cover"
                  sizes="100vw"
                />
              )}
            </div>
          ))}
        </div>

        {total > 1 && (
          <div aria-hidden="true" className="flex justify-center items-center gap-1.5 mt-3">
            {safeImages.map((_, i) => (
              <span
                key={i}
                className={cn(
                  'size-2 rounded-pill transition-colors',
                  index === i ? 'bg-fg' : 'bg-border-strong',
                )}
              />
            ))}
          </div>
        )}

        <div className="sr-only" aria-live="polite">
          Image {index + 1} of {total}
        </div>
      </div>

      {/* Zoom Dialog */}
      <Dialog.Root open={isZoomOpen} onOpenChange={setIsZoomOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-fg/60 backdrop-blur-xs z-50 animate-fade-in" />
          <Dialog.Content className="fixed inset-4 md:inset-12 z-50 flex flex-col items-center justify-center p-4">
            <Dialog.Title className="sr-only">
              {productName} image {index + 1} of {total}
            </Dialog.Title>
            <div className="relative w-full h-full max-w-4xl max-h-full">
              {currentImage.url && (
                <Image
                  src={currentImage.url}
                  alt={currentImage.alt || productName}
                  fill
                  className="object-contain"
                />
              )}
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close zoom"
                className="absolute top-4 right-4 p-2 rounded-full bg-surface text-fg hover:bg-surface-2 transition-colors cursor-pointer"
              >
                <X className="size-6" />
                <span className="sr-only">Close zoom</span>
              </button>
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
