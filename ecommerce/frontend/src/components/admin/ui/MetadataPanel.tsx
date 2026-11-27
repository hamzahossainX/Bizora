'use client';

import * as React from 'react';
import Link from 'next/link';
import { ExternalLink } from 'lucide-react';
import { SectionCard } from './SectionCard';
import { KeyValueList, type KeyValueItem } from './KeyValueList';
import { JsonViewer } from './JsonViewer';
import { cn } from '@/lib/cn';

export interface MetadataPanelProps {
  items: KeyValueItem[];
  raw: unknown;
  storefrontUrl?: string;
  className?: string;
}

export function MetadataPanel({
  items,
  raw,
  storefrontUrl,
  className,
}: MetadataPanelProps) {
  return (
    <SectionCard
      title="Metadata"
      actions={
        storefrontUrl ? (
          <Link
            href={storefrontUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-caption font-medium text-accent hover:underline focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
          >
            <span>View in store</span>
            <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
          </Link>
        ) : undefined
      }
      className={className}
    >
      <div className="space-y-6">
        <KeyValueList items={items} />
        <JsonViewer value={raw} defaultOpen={false} />
      </div>
    </SectionCard>
  );
}
