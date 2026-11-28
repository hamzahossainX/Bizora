'use client';

import * as React from 'react';
import { AdminGuard } from './AdminGuard';
import { Sidebar } from './Sidebar';
import { MobileNav } from './MobileNav';
import { TopBar } from './TopBar';
import { ViewerBanner } from './ViewerBanner';
import { CommandPalette } from './CommandPalette';
import { Toaster, ConfirmHost } from '@/components/admin/ui';

export interface AdminShellProps {
  children: React.ReactNode;
}

export function AdminShell({ children }: AdminShellProps) {
  return (
    <AdminGuard>
      <div className="min-h-screen bg-bg text-fg flex flex-col antialiased relative">
        {/* Ambient Dark Accent Glow */}
        <div className="fixed inset-0 pointer-events-none overflow-hidden -z-10" aria-hidden="true">
          <div className="absolute -top-40 right-1/4 w-96 h-96 rounded-full bg-accent/8 blur-3xl" />
          <div className="absolute top-1/3 -left-20 w-80 h-80 rounded-full bg-accent/5 blur-3xl" />
        </div>

        {/* Skip Link */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-(--aur-z-toast) focus:rounded focus:border focus:border-border focus:bg-surface focus:px-4 focus:py-2 focus:shadow-modal focus:outline-focus"
        >
          Skip to content
        </a>

        <div className="flex flex-1">
          {/* Desktop Sidebar */}
          <div className="hidden lg:block shrink-0">
            <Sidebar />
          </div>

          {/* Mobile Drawer */}
          <MobileNav />

          {/* Main Area */}
          <div className="flex-1 flex flex-col min-w-0">
            <TopBar />
            <ViewerBanner />
            <main
              id="main"
              tabIndex={-1}
              className="flex-1 px-5 py-8 lg:px-10 max-w-screen-2xl mx-auto w-full outline-none"
            >
              {children}
            </main>
          </div>
        </div>

        <CommandPalette />
        <Toaster />
        <ConfirmHost />
      </div>
    </AdminGuard>
  );
}
