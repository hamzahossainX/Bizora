import * as React from 'react';
import type { Metadata } from 'next';
import { NewsletterView } from '@/components/admin/newsletter/NewsletterView';
import { Spinner } from '@/components/ui/Spinner';

export const metadata: Metadata = {
  title: 'Newsletter',
};

export default function AdminNewsletterPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex h-64 items-center justify-center">
          <Spinner className="size-8" />
        </div>
      }
    >
      <NewsletterView />
    </React.Suspense>
  );
}
