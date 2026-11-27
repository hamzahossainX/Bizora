import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HomeContentEditor } from '@/components/admin/content/HomeContentEditor';
import { adminApi } from '@/lib/admin/browser';
import { useStaffStore } from '@/stores/admin/staff-store';
import { useToastStore } from '@/stores/admin/toast-store';
import homeFixture from '@/mocks/fixtures/home.json';
import type { AdminHomeContent, AdminCategory } from '@/lib/admin/types';

const mockHomeContent: AdminHomeContent = {
  ...homeFixture,
  hero: {
    ...homeFixture.hero,
    image: {
      ...homeFixture.hero.image,
      mediaId: 'med_hero_01',
    },
  },
  editorial: {
    ...homeFixture.editorial,
    image: {
      ...homeFixture.editorial.image,
      mediaId: 'med_editorial_01',
    },
  },
  values: homeFixture.values.map((v) => ({
    icon: v.icon as 'truck' | 'leaf' | 'refresh' | 'shield',
    title: v.title,
    body: v.body,
  })),
  updatedAt: '2026-11-27T10:00:00Z',
};

const mockCategories: AdminCategory[] = [
  {
    id: 'cat_ceramics',
    slug: 'ceramics',
    name: 'Ceramics',
    description: '',
    image: null,
    productCount: 5,
    position: 0,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'cat_linen',
    slug: 'linen',
    name: 'Linen',
    description: '',
    image: null,
    productCount: 3,
    position: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'cat_lighting',
    slug: 'lighting',
    name: 'Lighting',
    description: '',
    image: null,
    productCount: 2,
    position: 2,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'cat_bags',
    slug: 'bags',
    name: 'Bags & Carry',
    description: '',
    image: null,
    productCount: 4,
    position: 3,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'cat_kitchen',
    slug: 'kitchen',
    name: 'Kitchen',
    description: '',
    image: null,
    productCount: 1,
    position: 4,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

describe('AD-18 Home Page Content Editor', () => {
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

  it('renders fields from getHome() and typing new headline updates the preview heading inside getByLabelText("Hero preview") immediately', async () => {
    vi.spyOn(adminApi.content, 'getHome').mockResolvedValue(mockHomeContent);
    vi.spyOn(adminApi.categories, 'list').mockResolvedValue(mockCategories);

    render(<HomeContentEditor />);

    await waitFor(() => {
      expect(screen.getByDisplayValue(mockHomeContent.hero.headline)).toBeInTheDocument();
    });

    const preview = screen.getByLabelText('Hero preview');
    expect(preview).toBeInTheDocument();
    expect(within(preview).getByText(mockHomeContent.hero.headline)).toBeInTheDocument();

    const headlineInput = screen.getByDisplayValue(mockHomeContent.hero.headline);
    fireEvent.change(headlineInput, { target: { value: 'New Brand Headline' } });

    expect(within(preview).getByText('New Brand Headline')).toBeInTheDocument();
  });

  it('Link "shop" (no slash) → save → "Links must start with /." and no update call', async () => {
    vi.spyOn(adminApi.content, 'getHome').mockResolvedValue(mockHomeContent);
    vi.spyOn(adminApi.categories, 'list').mockResolvedValue(mockCategories);
    const updateSpy = vi.spyOn(adminApi.content, 'updateHome').mockResolvedValue(mockHomeContent);

    render(<HomeContentEditor />);

    await waitFor(() => {
      expect(screen.getByDisplayValue(mockHomeContent.hero.cta.href)).toBeInTheDocument();
    });

    const ctaHrefInput = screen.getByDisplayValue(mockHomeContent.hero.cta.href);
    fireEvent.change(ctaHrefInput, { target: { value: 'shop' } });

    // Unsaved changes bar should appear
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^save$/i })).toBeInTheDocument();
    });

    const saveButton = screen.getByRole('button', { name: /^save$/i });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(screen.getByText('Links must start with /.')).toBeInTheDocument();
    });

    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('Checking a 5th category is impossible (checkbox disabled) and the hint "Up to 4 categories." shows', async () => {
    vi.spyOn(adminApi.content, 'getHome').mockResolvedValue(mockHomeContent);
    vi.spyOn(adminApi.categories, 'list').mockResolvedValue(mockCategories);

    render(<HomeContentEditor />);

    await waitFor(() => {
      expect(screen.getByText('Featured categories')).toBeInTheDocument();
    });

    // 4 categories from homeFixture are already checked: ceramics, linen, lighting, bags
    expect(screen.getByText('Up to 4 categories.')).toBeInTheDocument();

    const kitchenCheckbox = screen.getByRole('checkbox', { name: /kitchen/i });
    expect(kitchenCheckbox).toBeDisabled();
  });

  it('Valid save → content.updateHome called with expectedUpdatedAt = loaded updatedAt and toast "Home page updated"', async () => {
    vi.spyOn(adminApi.content, 'getHome').mockResolvedValue(mockHomeContent);
    vi.spyOn(adminApi.categories, 'list').mockResolvedValue(mockCategories);
    const updateSpy = vi.spyOn(adminApi.content, 'updateHome').mockResolvedValue({
      ...mockHomeContent,
      hero: {
        ...mockHomeContent.hero,
        headline: 'Updated Headline Here',
      },
      updatedAt: '2026-11-27T10:15:00Z',
    });

    render(<HomeContentEditor />);

    await waitFor(() => {
      expect(screen.getByDisplayValue(mockHomeContent.hero.headline)).toBeInTheDocument();
    });

    const headlineInput = screen.getByDisplayValue(mockHomeContent.hero.headline);
    fireEvent.change(headlineInput, { target: { value: 'Updated Headline Here' } });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^save$/i })).toBeInTheDocument();
    });

    const saveButton = screen.getByRole('button', { name: /^save$/i });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          hero: expect.objectContaining({
            headline: 'Updated Headline Here',
          }),
          expectedUpdatedAt: '2026-11-27T10:00:00Z',
        }),
      );
      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.message === 'Home page updated')).toBe(true);
    });
  });
});
