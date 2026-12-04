import type { Metadata } from 'next';
import { AdminShell } from '@/components/admin/shell/AdminShell';

export const metadata: Metadata = {
  title: {
    absolute: 'Dashboard — Karughor Admin',
    template: '%s — Karughor Admin',
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
