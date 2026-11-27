import * as React from 'react';
import { AdminSignIn } from '@/components/admin/shell/AdminSignIn';

export default function AdminSignInPage() {
  return (
    <React.Suspense>
      <AdminSignIn />
    </React.Suspense>
  );
}
