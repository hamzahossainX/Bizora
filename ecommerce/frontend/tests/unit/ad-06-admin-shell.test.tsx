import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { safeAdminNext } from '@/lib/admin/redirect';
import { useStaffStore } from '@/stores/admin/staff-store';
import { useAdminUiStore } from '@/stores/admin/ui-store';
import { adminApi } from '@/lib/admin/browser';
import { ApiError } from '@/lib/api/errors';
import { AdminSignIn } from '@/components/admin/shell/AdminSignIn';
import { AdminGuard } from '@/components/admin/shell/AdminGuard';
import { AdminShell } from '@/components/admin/shell/AdminShell';
import robots from '@/app/robots';

const mockPush = vi.fn();
const mockReplace = vi.fn();
let currentPathname = '/admin';
let currentSearchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => currentPathname,
  useSearchParams: () => currentSearchParams,
}));

vi.mock('@/lib/admin/browser', () => ({
  adminApi: {
    auth: {
      signIn: vi.fn(),
      signOut: vi.fn(),
      me: vi.fn(),
    },
    meta: {
      get: vi.fn().mockResolvedValue({}),
    },
  },
}));

describe('AD-06: Admin Shell, Staff Sign-In and Guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPathname = '/admin';
    currentSearchParams = new URLSearchParams();
    useStaffStore.setState({ staff: null, status: 'unknown' });
    useAdminUiStore.setState({
      sidebarCollapsed: false,
      mobileNavOpen: false,
      density: 'comfortable',
      paletteOpen: false,
    });
  });

  it('safeAdminNext: validates paths and prevents loops', () => {
    expect(safeAdminNext('/admin/products')).toBe('/admin/products');
    expect(safeAdminNext('/account')).toBe('/admin');
    expect(safeAdminNext('//x')).toBe('/admin');
    expect(safeAdminNext('/admin/sign-in')).toBe('/admin');
    expect(safeAdminNext(null)).toBe('/admin');
  });

  it('sign-in: validation errors on empty, calls signIn on valid, handles INVALID_CREDENTIALS', async () => {
    currentSearchParams = new URLSearchParams('next=/admin/products');

    render(<AdminSignIn />);

    // 1. Submit empty -> validation messages
    const submitBtn = screen.getByRole('button', { name: 'Sign in' });
    fireEvent.click(submitBtn);

    expect(screen.getByText('Enter your email address.')).toBeDefined();
    expect(screen.getByText('Enter your password.')).toBeDefined();
    expect(adminApi.auth.signIn).not.toHaveBeenCalled();

    // 2. Enter credentials and test INVALID_CREDENTIALS
    const emailInput = screen.getByLabelText('Email');
    const passwordInput = screen.getByLabelText('Password', { exact: true });

    fireEvent.change(emailInput, { target: { value: 'admin@aurelo.test' } });
    fireEvent.change(passwordInput, { target: { value: 'wrong-pass' } });

    vi.mocked(adminApi.auth.signIn).mockRejectedValueOnce(
      new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid credentials'),
    );

    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText("That email and password don't match.")).toBeDefined();
    });

    // 3. Enter valid credentials -> calls signIn and replaces route with safe next
    vi.mocked(adminApi.auth.signIn).mockResolvedValueOnce({
      id: 'stf_01',
      email: 'admin@aurelo.test',
      name: 'Rahim Admin',
      role: 'admin',
      lastSignInAt: null,
    });

    fireEvent.change(passwordInput, { target: { value: 'correct-pass' } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(adminApi.auth.signIn).toHaveBeenCalledWith({
        email: 'admin@aurelo.test',
        password: 'correct-pass',
      });
      expect(mockReplace).toHaveBeenCalledWith('/admin/products');
    });
  });

  it('sign-in: fills demo credentials on button click', () => {
    render(<AdminSignIn />);
    const adminDemoBtn = screen.getByText('Admin (Read/Write)');
    fireEvent.click(adminDemoBtn);

    const emailInput = screen.getByLabelText('Email') as HTMLInputElement;
    const passwordInput = screen.getByLabelText('Password', { exact: true }) as HTMLInputElement;

    expect(emailInput.value).toBe('admin@aurelo.test');
    expect(passwordInput.value).toBe('admin-pass-123');

    const viewerDemoBtn = screen.getByText('Viewer (Read-Only)');
    fireEvent.click(viewerDemoBtn);

    expect(emailInput.value).toBe('viewer@aurelo.test');
    expect(passwordInput.value).toBe('viewer-pass-123');
  });

  it('guard: me rejects 401 redirects to sign-in with next parameter', async () => {
    currentPathname = '/admin/orders';
    vi.mocked(adminApi.auth.me).mockRejectedValueOnce(
      new ApiError(401, 'UNAUTHENTICATED', 'Please sign in'),
    );

    render(
      <AdminGuard>
        <div>Protected Content</div>
      </AdminGuard>,
    );

    // Initial state: loading skeleton
    expect(screen.getByText('Loading the admin…')).toBeDefined();

    // After 401, status becomes signed-out and redirects to sign-in
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/admin/sign-in?next=%2Fadmin%2Forders');
    });
  });

  it('shell: renders admin navigation with active link highlighting and sign out', async () => {
    currentPathname = '/admin/products/prod_001';
    useStaffStore.setState({
      staff: {
        id: 'stf_01',
        email: 'admin@aurelo.test',
        name: 'Rahim Admin',
        role: 'admin',
        lastSignInAt: null,
      },
      status: 'signed-in',
    });

    vi.mocked(adminApi.auth.signOut).mockResolvedValueOnce(undefined);

    render(
      <AdminShell>
        <div>Admin Dashboard Content</div>
      </AdminShell>,
    );

    // Check nav aria-label="Admin"
    const nav = screen.getByRole('navigation', { name: 'Admin' });
    expect(nav).toBeDefined();

    // Check expected links exist
    const expectedLinks = [
      { name: 'Dashboard', href: '/admin' },
      { name: 'Products', href: '/admin/products' },
      { name: 'Categories', href: '/admin/categories' },
      { name: 'Inventory', href: '/admin/inventory' },
      { name: 'Media', href: '/admin/media' },
      { name: 'Orders', href: '/admin/orders' },
      { name: 'Customers', href: '/admin/customers' },
      { name: 'Home page', href: '/admin/content/home' },
      { name: 'Newsletter', href: '/admin/newsletter' },
      { name: 'Settings', href: '/admin/settings' },
    ];

    for (const item of expectedLinks) {
      const link = within(nav).getByRole('link', { name: new RegExp(item.name, 'i') });
      expect(link).toHaveAttribute('href', item.href);
    }

    // Products link should have aria-current="page", Dashboard should NOT
    const productsLink = within(nav).getByRole('link', { name: /Products/i });
    expect(productsLink).toHaveAttribute('aria-current', 'page');

    const dashboardLink = within(nav).getByRole('link', { name: /Dashboard/i });
    expect(dashboardLink).not.toHaveAttribute('aria-current');

    // Sign out button
    const signOutBtn = screen.getByRole('button', { name: /Sign out/i });
    fireEvent.click(signOutBtn);

    await waitFor(() => {
      expect(adminApi.auth.signOut).toHaveBeenCalled();
      expect(mockReplace).toHaveBeenCalledWith('/admin/sign-in');
    });
  });

  it('viewer role displays viewer banner warning', () => {
    useStaffStore.setState({
      staff: {
        id: 'stf_02',
        email: 'viewer@aurelo.test',
        name: 'Karim Viewer',
        role: 'viewer',
        lastSignInAt: null,
      },
      status: 'signed-in',
    });

    render(
      <AdminShell>
        <div>Viewer Content</div>
      </AdminShell>,
    );

    expect(screen.getByText('You have view-only access. Changes are disabled.')).toBeDefined();
  });

  it('collapse button toggles sidebarCollapsed in useAdminUiStore', () => {
    useStaffStore.setState({
      staff: {
        id: 'stf_01',
        email: 'admin@aurelo.test',
        name: 'Rahim Admin',
        role: 'admin',
        lastSignInAt: null,
      },
      status: 'signed-in',
    });

    render(
      <AdminShell>
        <div>Content</div>
      </AdminShell>,
    );

    expect(useAdminUiStore.getState().sidebarCollapsed).toBe(false);

    const collapseBtn = screen.getByRole('button', { name: 'Collapse sidebar' });
    fireEvent.click(collapseBtn);

    expect(useAdminUiStore.getState().sidebarCollapsed).toBe(true);
  });

  it('robots.ts disallows /admin', () => {
    const robotsConfig = robots();
    const disallowRules = robotsConfig.rules;
    const disallowList = Array.isArray(disallowRules)
      ? disallowRules.flatMap((r) => r.disallow)
      : disallowRules?.disallow;

    expect(disallowList).toContain('/admin');
  });
});
