'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { User, LogIn, UserPlus, LogOut, Package } from 'lucide-react';
import { useSessionStore } from '@/stores/session-store';
import { DropdownMenu } from 'radix-ui';

export default function AccountLink() {
  const router = useRouter();
  const user = useSessionStore((s) => s.user);
  const status = useSessionStore((s) => s.status);
  const signOut = useSessionStore((s) => s.signOut);
  const isSignedIn = status === 'signed-in' && Boolean(user);
  const href = isSignedIn ? '/account' : '/account/sign-in';

  const [open, setOpen] = React.useState(false);

  const handleSignOut = async (e: React.MouseEvent) => {
    e.preventDefault();
    setOpen(false);
    await signOut();
    router.push('/');
  };

  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger asChild>
        <Link
          href={href}
          aria-label="Account"
          className="inline-flex h-10 items-center gap-1.5 sm:gap-2 rounded-pill px-2.5 sm:px-3 text-fg hover:bg-surface-2 transition-colors border border-transparent hover:border-border cursor-pointer"
        >
          <div className="relative flex items-center justify-center">
            <User size={20} strokeWidth={1.5} aria-hidden="true" />
            {isSignedIn && (
              <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-success ring-2 ring-surface" />
            )}
          </div>
          <span className="hidden sm:inline text-body-sm font-medium">
            {isSignedIn ? user?.firstName : 'Sign in'}
          </span>
        </Link>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          className="z-(--aur-z-toast) w-64 rounded-lg bg-surface p-2 shadow-float border border-border animate-in fade-in-0 zoom-in-95 focus:outline-none"
        >
          {isSignedIn ? (
            <div className="space-y-1">
              <div className="px-3 py-2 border-b border-border">
                <p className="text-body-sm font-semibold text-fg">
                  {user?.firstName} {user?.lastName}
                </p>
                <p className="text-caption text-fg-muted truncate">{user?.email}</p>
              </div>

              <DropdownMenu.Item asChild>
                <Link
                  href="/account"
                  onClick={() => setOpen(false)}
                  className="flex items-center gap-2.5 px-3 py-2 text-body-sm font-medium rounded-md text-fg hover:bg-surface-2 transition-colors cursor-pointer outline-none focus:bg-surface-2"
                >
                  <Package size={16} className="text-fg-muted" />
                  My Orders & Account
                </Link>
              </DropdownMenu.Item>

              <DropdownMenu.Item asChild>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-body-sm font-medium rounded-md text-danger hover:bg-surface-2 transition-colors cursor-pointer outline-none focus:bg-surface-2 text-left"
                >
                  <LogOut size={16} />
                  Sign out
                </button>
              </DropdownMenu.Item>
            </div>
          ) : (
            <div className="space-y-2 p-1">
              <div className="px-2 pt-1 pb-2 border-b border-border">
                <p className="text-body-sm font-semibold text-fg">Welcome to Karughor</p>
                <p className="text-caption text-fg-muted">
                  Sign in to track orders and save your address
                </p>
              </div>

              <div className="space-y-1.5 pt-1">
                <DropdownMenu.Item asChild>
                  <Link
                    href="/account/sign-in"
                    onClick={() => setOpen(false)}
                    className="flex w-full items-center justify-center gap-2 px-3 py-2 text-body-sm font-medium rounded-md bg-accent text-accent-fg hover:opacity-95 transition-opacity cursor-pointer outline-none"
                  >
                    <LogIn size={15} />
                    Sign in
                  </Link>
                </DropdownMenu.Item>

                <DropdownMenu.Item asChild>
                  <Link
                    href="/account/register"
                    onClick={() => setOpen(false)}
                    className="flex w-full items-center justify-center gap-2 px-3 py-2 text-body-sm font-medium rounded-md border border-border text-fg hover:bg-surface-2 transition-colors cursor-pointer outline-none"
                  >
                    <UserPlus size={15} />
                    Create account
                  </Link>
                </DropdownMenu.Item>
              </div>
            </div>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
