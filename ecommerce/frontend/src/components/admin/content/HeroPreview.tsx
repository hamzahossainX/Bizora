'use client';

import * as React from 'react';
import { SectionCard } from '@/components/admin/ui/SectionCard';

export interface HeroPreviewProps {
  hero: {
    eyebrow: string;
    headline: string;
    subheadline: string;
    cta: {
      label: string;
      href: string;
    };
  };
  imageUrl?: string;
}

export function HeroPreview({ hero, imageUrl }: HeroPreviewProps) {
  return (
    <div aria-label="Hero preview">
      <SectionCard title="Preview">
        <div className="relative overflow-hidden rounded-md border border-border bg-surface-2 p-4">
          {/* Scaled Hero Image */}
          <div className="relative aspect-video w-full overflow-hidden rounded bg-surface-3">
            {imageUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={imageUrl} alt={hero.headline} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-caption text-fg-muted">
                No image chosen
              </div>
            )}
          </div>

          {/* Text content preview */}
          <div className="mt-4 space-y-2">
            {hero.eyebrow ? (
              <p className="text-caption font-semibold uppercase tracking-wider text-fg-muted">
                {hero.eyebrow}
              </p>
            ) : null}

            <h3 className="font-display text-heading-md text-fg">
              {hero.headline || 'Headline placeholder'}
            </h3>

            {hero.subheadline ? (
              <p className="text-body-sm text-fg-muted">{hero.subheadline}</p>
            ) : null}

            <div className="pt-2">
              <span className="inline-flex items-center rounded-md bg-primary px-3 py-1.5 text-caption font-medium text-primary-fg shadow-sm">
                {hero.cta.label || 'Shop the collection'}
              </span>
            </div>
          </div>
        </div>
        <p className="mt-3 text-caption text-fg-muted">Preview of the hero section</p>
      </SectionCard>
    </div>
  );
}
