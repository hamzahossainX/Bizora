import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: {
    absolute: 'Sign in — Karughor Admin',
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminAuthLayout({ children }: { children: React.ReactNode }) {
  return <main id="main">{children}</main>;
}
