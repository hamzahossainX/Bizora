import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { MediaLibraryView } from '@/components/admin/media/MediaLibraryView';

export const metadata: Metadata = {
  title: 'Media',
};

export default function AdminMediaPage() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-caption text-fg-muted">Loading media...</div>
      }
    >
      <MediaLibraryView />
    </Suspense>
  );
}
