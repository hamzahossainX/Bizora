'use client';

import * as React from 'react';
import { Accordion } from 'radix-ui';
import { ChevronDown } from 'lucide-react';
import type { Product, StoreConfig } from '@/lib/api/types';

export interface ProductDetailsProps {
  product: Product;
  store: StoreConfig;
}

export default function ProductDetails({ product, store }: ProductDetailsProps) {
  const deliveryText = [
    ...store.shippingMethods.map((m) => `${m.label}: ${m.description}.`),
    'Unused items can be returned within 14 days.',
  ].join(' ');

  return (
    <Accordion.Root
      type="multiple"
      defaultValue={['description']}
      className="divide-y divide-border border-y border-border"
    >
      <Accordion.Item value="description">
        <Accordion.Header>
          <Accordion.Trigger className="group text-body font-medium py-4 w-full flex items-center justify-between text-fg hover:text-fg-muted transition-colors cursor-pointer">
            <span>Description</span>
            <ChevronDown className="size-4.5 transition-transform duration-200 group-data-[state=open]:rotate-180 text-fg-muted" />
          </Accordion.Trigger>
        </Accordion.Header>
        <Accordion.Content className="pb-4 space-y-3 text-body-sm text-fg-muted">
          {product.description.map((paragraph, idx) => (
            <p key={idx}>{paragraph}</p>
          ))}
        </Accordion.Content>
      </Accordion.Item>

      {product.details && product.details.length > 0 && (
        <Accordion.Item value="details">
          <Accordion.Header>
            <Accordion.Trigger className="group text-body font-medium py-4 w-full flex items-center justify-between text-fg hover:text-fg-muted transition-colors cursor-pointer">
              <span>Details</span>
              <ChevronDown className="size-4.5 transition-transform duration-200 group-data-[state=open]:rotate-180 text-fg-muted" />
            </Accordion.Trigger>
          </Accordion.Header>
          <Accordion.Content className="pb-4">
            <dl className="divide-y divide-border text-body-sm">
              {product.details.map((detail) => (
                <div key={detail.label} className="py-2.5 flex justify-between gap-4">
                  <dt className="text-fg-muted">{detail.label}</dt>
                  <dd className="font-medium text-fg text-right">{detail.value}</dd>
                </div>
              ))}
            </dl>
          </Accordion.Content>
        </Accordion.Item>
      )}

      <Accordion.Item value="delivery">
        <Accordion.Header>
          <Accordion.Trigger className="group text-body font-medium py-4 w-full flex items-center justify-between text-fg hover:text-fg-muted transition-colors cursor-pointer">
            <span>Delivery &amp; returns</span>
            <ChevronDown className="size-4.5 transition-transform duration-200 group-data-[state=open]:rotate-180 text-fg-muted" />
          </Accordion.Trigger>
        </Accordion.Header>
        <Accordion.Content className="pb-4 text-body-sm text-fg-muted">
          <p>{deliveryText}</p>
        </Accordion.Content>
      </Accordion.Item>
    </Accordion.Root>
  );
}
