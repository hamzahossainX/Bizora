import * as React from 'react';
import type { Metadata } from 'next';
import { SettingsView } from '@/components/admin/settings/SettingsView';
import { Spinner } from '@/components/ui/Spinner';

export const metadata: Metadata = {
  title: 'Settings',
};

export default function AdminSettingsPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex h-64 items-center justify-center">
          <Spinner className="size-8" />
        </div>
      }
    >
      <SettingsView />
    </React.Suspense>
  );
}
