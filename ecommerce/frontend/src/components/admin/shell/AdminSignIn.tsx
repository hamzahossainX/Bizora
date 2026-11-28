'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff } from 'lucide-react';
import { useStaffStore } from '@/stores/admin/staff-store';
import { safeAdminNext } from '@/lib/admin/redirect';
import { toAdminMessage } from '@/lib/admin/errors';
import { validateSignIn } from '@/lib/auth/validation';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { IconButton } from '@/components/ui/IconButton';

export function AdminSignIn() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextParam = searchParams.get('next');

  const status = useStaffStore((s) => s.status);
  const signIn = useStaffStore((s) => s.signIn);

  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  // If already signed in without a submit in flight
  React.useEffect(() => {
    if (status === 'signed-in' && !loading) {
      const target = safeAdminNext(nextParam);
      router.replace(target);
    }
  }, [status, loading, nextParam, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const validation = validateSignIn({ email, password });
    if (!validation.ok) {
      setFieldErrors(validation.errors);
      return;
    }

    setLoading(true);
    try {
      await signIn({ email: validation.data.email, password: validation.data.password });
      const target = safeAdminNext(nextParam);
      router.replace(target);
    } catch (err) {
      setFormError(toAdminMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4 bg-bg relative overflow-hidden">
      {/* Background ambient spotlight */}
      <div className="fixed inset-0 pointer-events-none -z-10" aria-hidden="true">
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-96 h-96 rounded-full bg-accent/12 blur-3xl" />
      </div>

      <div className="w-full max-w-md rounded-2xl border border-border/80 bg-surface/90 backdrop-blur-xl p-8 shadow-modal space-y-6 glow-accent">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <span className="font-display text-title font-semibold text-fg">Aurelo</span>
          <Badge variant="accent">Admin</Badge>
        </div>

        <div className="space-y-1">
          <h1 className="font-display text-display-sm font-semibold text-fg">
            Sign in to the admin
          </h1>
          <p className="text-body text-fg-muted">Staff access to back-office management.</p>
        </div>

        {/* Demo Credentials Helper */}
        <div className="rounded-md border border-border bg-surface-raised p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-caption font-semibold text-fg">Demo Staff Logins</span>
            <span className="text-xs text-fg-muted">Click to fill</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setEmail('admin@aurelo.test');
                setPassword('admin-pass-123');
                setFieldErrors({});
                setFormError(null);
              }}
              className="rounded border border-border bg-surface p-2 text-left hover:border-accent hover:bg-surface/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <div className="text-caption font-medium text-fg">Admin (Read/Write)</div>
              <div className="text-xs font-mono text-fg-muted truncate">admin@aurelo.test</div>
              <div className="text-xs font-mono text-fg-muted mt-0.5">pass: admin-pass-123</div>
            </button>
            <button
              type="button"
              onClick={() => {
                setEmail('viewer@aurelo.test');
                setPassword('viewer-pass-123');
                setFieldErrors({});
                setFormError(null);
              }}
              className="rounded border border-border bg-surface p-2 text-left hover:border-accent hover:bg-surface/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <div className="text-caption font-medium text-fg">Viewer (Read-Only)</div>
              <div className="text-xs font-mono text-fg-muted truncate">viewer@aurelo.test</div>
              <div className="text-xs font-mono text-fg-muted mt-0.5">pass: viewer-pass-123</div>
            </button>
          </div>
        </div>

        {formError && (
          <div
            role="alert"
            className="rounded-md border border-danger/30 bg-danger/10 p-3 text-body text-danger"
          >
            {formError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="admin-email" className="block text-body font-medium text-fg">
              Email
            </label>
            <Input
              id="admin-email"
              type="email"
              name="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="staff@aurelo.test"
              aria-invalid={!!fieldErrors.email}
              aria-describedby={fieldErrors.email ? 'admin-email-error' : undefined}
              disabled={loading}
              autoComplete="email"
            />
            {fieldErrors.email && (
              <p id="admin-email-error" className="text-caption text-danger">
                {fieldErrors.email}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="admin-password" className="block text-body font-medium text-fg">
              Password
            </label>
            <div className="relative">
              <Input
                id="admin-password"
                type={showPassword ? 'text' : 'password'}
                name="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={!!fieldErrors.password}
                aria-describedby={fieldErrors.password ? 'admin-password-error' : undefined}
                disabled={loading}
                autoComplete="current-password"
                className="pr-12"
              />
              <IconButton
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-1 top-1/2 -translate-y-1/2 h-10 w-10"
              >
                {showPassword ? (
                  <EyeOff size={18} strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Eye size={18} strokeWidth={1.5} aria-hidden="true" />
                )}
              </IconButton>
            </div>
            {fieldErrors.password && (
              <p id="admin-password-error" className="text-caption text-danger">
                {fieldErrors.password}
              </p>
            )}
          </div>

          <Button type="submit" variant="primary" className="w-full mt-2" disabled={loading}>
            {loading ? 'Signing in...' : 'Sign in'}
          </Button>
        </form>

        <div className="border-t border-border pt-4 text-center text-body text-fg-muted">
          Staff only. Customers sign in on the shop.{' '}
          <Link href="/" className="font-medium text-accent hover:underline">
            Go to the shop
          </Link>
        </div>
      </div>
    </div>
  );
}
