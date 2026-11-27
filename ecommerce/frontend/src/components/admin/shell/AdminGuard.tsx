'use client';

import * as React from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useStaffStore } from '@/stores/admin/staff-store';
import { Skeleton } from '@/components/ui/Skeleton';

export interface AdminGuardProps {
  children: React.ReactNode;
}

export function AdminGuard({ children }: AdminGuardProps) {
  const router = useRouter();
  const pathname = usePathname();

  const status = useStaffStore((s) => s.status);
  const hydrate = useStaffStore((s) => s.hydrate);

  React.useEffect(() => {
    hydrate();
  }, [hydrate]);

  React.useEffect(() => {
    if (status === 'signed-out') {
      const nextParam = encodeURIComponent(pathname || '/admin');
      router.replace(`/admin/sign-in?next=${nextParam}`);
    }
  }, [status, pathname, router]);

  if (status !== 'signed-in') {
    return (
      <div
        aria-busy="true"
        className="flex min-h-screen items-center justify-center bg-bg"
      >
        <span className="sr-only">Loading the admin…</span>
        <div className="w-full max-w-md space-y-4 p-8">
          <Skeleton className="h-8 w-48 rounded" />
          <Skeleton className="h-4 w-3/4 rounded" />
          <Skeleton className="h-40 w-full rounded" />
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
