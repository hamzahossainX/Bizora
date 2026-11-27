'use client';

import * as React from 'react';
import { useStaffStore } from '@/stores/admin/staff-store';
import { Banner } from '@/components/admin/ui/Banner';

export function ViewerBanner() {
  const staff = useStaffStore((s) => s.staff);

  if (staff?.role !== 'viewer') {
    return null;
  }

  return (
    <div className="px-5 pt-4 lg:px-10 max-w-screen-2xl mx-auto w-full">
      <Banner tone="warning">You have view-only access. Changes are disabled.</Banner>
    </div>
  );
}
