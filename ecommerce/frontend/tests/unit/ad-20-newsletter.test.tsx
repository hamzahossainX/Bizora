import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { NewsletterView } from '@/components/admin/newsletter/NewsletterView';
import { toCsv, downloadText } from '@/lib/admin/csv';
import { adminApi } from '@/lib/admin/browser';
import { useStaffStore } from '@/stores/admin/staff-store';
import { useToastStore } from '@/stores/admin/toast-store';
import type { NewsletterList } from '@/lib/admin/types';

vi.mock('@/lib/admin/csv', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/admin/csv')>();
  return {
    ...actual,
    downloadText: vi.fn(),
  };
});

// Mock next/navigation
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

describe('AD-20 Newsletter', () => {
  beforeEach(() => {
    cleanup();
    useToastStore.setState({ toasts: [] });
    useStaffStore.setState({
      staff: {
        id: 'stf_admin',
        email: 'admin@aurelo.test',
        name: 'Aurelo Admin',
        role: 'admin',
        lastSignInAt: '2026-01-01T00:00:00Z',
      },
      status: 'signed-in',
    });
    vi.restoreAllMocks();
  });

  it('toCsv formats escaping, quotes and formula injection properly', () => {
    const rows = [
      { email: 'a@b.co', subscribed_at: 'x' },
      { email: '=cmd', subscribed_at: 'he said "hi", ok' },
    ];
    const columns = ['email', 'subscribed_at'];

    const expected =
      'email,subscribed_at\r\n' + 'a@b.co,x\r\n' + '\'=cmd,"he said ""hi"", ok"';

    const result = toCsv(rows, columns);
    expect(result).toBe(expected);
  });

  it('With 2 mocked pages (totalPages 2) "Export CSV" calls newsletter.list for pages 1 and 2 and downloadText with rows; toast "Exported <n> subscribers"', async () => {
    const page1: NewsletterList = {
      items: [
        { email: 'user1@aurelo.test', createdAt: '2026-01-01T10:00:00Z' },
        { email: 'user2@aurelo.test', createdAt: '2026-01-02T10:00:00Z' },
      ],
      totalItems: 3,
      page: 1,
      pageSize: 2,
      totalPages: 2,
    };

    const page2: NewsletterList = {
      items: [{ email: 'user3@aurelo.test', createdAt: '2026-01-03T10:00:00Z' }],
      totalItems: 3,
      page: 2,
      pageSize: 2,
      totalPages: 2,
    };

    const listSpy = vi.spyOn(adminApi.newsletter, 'list').mockImplementation(async (query) => {
      if (query?.page === 2) {
        return page2;
      }
      return page1;
    });

    render(<NewsletterView />);

    await waitFor(() => {
      expect(screen.getByText('user1@aurelo.test')).toBeInTheDocument();
      expect(screen.getByText('user2@aurelo.test')).toBeInTheDocument();
    });

    const exportBtn = screen.getByRole('button', { name: /export csv/i });
    fireEvent.click(exportBtn);

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ page: 1, pageSize: 100 }));
      expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ page: 2, pageSize: 100 }));
      expect(downloadText).toHaveBeenCalled();
      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.message === 'Exported 3 subscribers')).toBe(true);
    });

    const callArgs = vi.mocked(downloadText).mock.calls[0];
    expect(callArgs[0]).toMatch(/^aurelo-newsletter-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(callArgs[1]).toContain('user1@aurelo.test');
    expect(callArgs[1]).toContain('user2@aurelo.test');
    expect(callArgs[1]).toContain('user3@aurelo.test');
  });

  it('Empty → "No subscribers yet."', async () => {
    vi.spyOn(adminApi.newsletter, 'list').mockResolvedValue({
      items: [],
      totalItems: 0,
      page: 1,
      pageSize: 25,
      totalPages: 1,
    });

    render(<NewsletterView />);

    await waitFor(() => {
      expect(screen.getByText('No subscribers yet.')).toBeInTheDocument();
    });
  });
});
