import { safeNextPath } from '@/lib/auth/redirect';

export function safeAdminNext(next: string | null | undefined): string {
  const safe = safeNextPath(next, '/admin');
  if (!safe.startsWith('/admin')) {
    return '/admin';
  }
  if (safe.startsWith('/admin/sign-in')) {
    return '/admin';
  }
  return safe;
}
