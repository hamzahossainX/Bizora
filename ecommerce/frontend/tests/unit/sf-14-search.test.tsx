import React from 'react';
import { render, screen, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SearchDialog from '@/components/search/SearchDialog';
import { useUiStore } from '@/stores/ui-store';
import type { Suggest } from '@/lib/api/types';

const mockPush = vi.fn();
const mockSuggest = vi.fn<(q: string) => Promise<Suggest>>();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/api/browser', () => ({
  browserApi: {
    catalog: {
      suggest: (q: string) => mockSuggest(q),
    },
  },
}));

const lampSuggest: Suggest = {
  query: 'lamp',
  products: [
    {
      slug: 'arc-table-lamp',
      name: 'Arc Table Lamp',
      image: null,
      price: { amount: 1250000, currency: 'BDT' },
    },
  ],
  categories: [{ slug: 'lighting', name: 'Lighting' }],
};

function setup() {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  render(<SearchDialog />);
  return user;
}

async function openAndType(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.keyboard('{Control>}k{/Control}');
  const input = await screen.findByRole('combobox', { name: 'Search products' });
  await user.type(input, text);
  await act(async () => {
    vi.advanceTimersByTime(300);
  });
  return input;
}

describe('SF-14 SearchDialog', () => {
  beforeEach(() => {
    // Only timeouts are faked (the debounce). Animation frames, intervals and
    // Date stay real so Motion's frame loop is never left on a faked clock.
    vi.useFakeTimers({
      shouldAdvanceTime: true,
      toFake: ['setTimeout', 'clearTimeout'],
    });
    useUiStore.setState({ searchOpen: false, mobileNavOpen: false });
    mockPush.mockReset();
    mockSuggest.mockReset();
    mockSuggest.mockResolvedValue(lampSuggest);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens with Control+k and shows the combobox', async () => {
    const user = setup();
    expect(screen.queryByRole('combobox', { name: 'Search products' })).not.toBeInTheDocument();
    await user.keyboard('{Control>}k{/Control}');
    const box = await screen.findByRole('combobox', { name: 'Search products' });
    await waitFor(() => expect(box).toBeVisible());
  });

  it('idle state shows Popular chips', async () => {
    const user = setup();
    await user.keyboard('{Control>}k{/Control}');
    expect(await screen.findByText('Popular')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Lamps' })).toHaveAttribute('href', '/shop?q=lamp');
    expect(screen.getByRole('link', { name: 'Mugs' })).toHaveAttribute('href', '/shop?q=mug');
    expect(screen.getByRole('link', { name: 'Linen' })).toHaveAttribute('href', '/shop?q=linen');
  });

  it('debounces and only fetches with at least 2 characters', async () => {
    const user = setup();
    const input = await openAndType(user, 'l');
    expect(mockSuggest).not.toHaveBeenCalled();
    await user.type(input, 'amp');
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(mockSuggest).toHaveBeenCalledTimes(1);
    expect(mockSuggest).toHaveBeenCalledWith('lamp');
  });

  it('renders product, category and see-all options', async () => {
    const user = setup();
    await openAndType(user, 'lamp');
    const product = await screen.findByRole('option', { name: /Arc Table Lamp.*৳12,500/ });
    await waitFor(() => expect(product).toBeVisible());
    expect(screen.getByRole('option', { name: 'Lighting' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'See all results for “lamp”' })).toBeInTheDocument();
    expect(screen.getByRole('listbox', { name: 'Suggestions' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Products' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Categories' })).toBeInTheDocument();
  });

  it('ArrowDown then Enter navigates to the active product', async () => {
    const user = setup();
    const input = await openAndType(user, 'lamp');
    await screen.findByRole('option', { name: /Arc Table Lamp/ });
    await user.keyboard('{ArrowDown}');
    expect(input).toHaveAttribute('aria-activedescendant', 'search-opt-0');
    expect(screen.getByRole('option', { name: /Arc Table Lamp/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.keyboard('{Enter}');
    expect(mockPush).toHaveBeenCalledWith('/products/arc-table-lamp');
    expect(useUiStore.getState().searchOpen).toBe(false);
  });

  it('Enter with no active option goes to the shop search', async () => {
    const user = setup();
    await openAndType(user, 'lamp');
    await screen.findByRole('option', { name: /Arc Table Lamp/ });
    await user.keyboard('{Enter}');
    expect(mockPush).toHaveBeenCalledWith('/shop?q=lamp');
  });

  it('shows the empty state', async () => {
    mockSuggest.mockResolvedValue({ query: 'lamp', products: [], categories: [] });
    const user = setup();
    await openAndType(user, 'lamp');
    expect(
      await screen.findByText('Nothing found for “lamp”. Try a shorter word.'),
    ).toBeInTheDocument();
  });

  it('shows the error state', async () => {
    mockSuggest.mockRejectedValue(new Error('boom'));
    const user = setup();
    await openAndType(user, 'lamp');
    expect(await screen.findByText('Search is unavailable right now.')).toBeInTheDocument();
  });

  it('opens with / when focus is not in a field', async () => {
    const user = setup();
    await user.keyboard('/');
    const box = await screen.findByRole('combobox', { name: 'Search products' });
    await waitFor(() => expect(box).toBeVisible());
  });
});
