import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import * as React from 'react';
import CatalogView from '@/components/catalog/CatalogView';
import Pagination from '@/components/catalog/Pagination';
import { handleMockRequest } from '@/mocks/server/router';
import { resetMockDb } from '@/mocks/server/db';
import categoriesFixture from '@/mocks/fixtures/categories.json';
import type { Category, ProductList } from '@/lib/api/types';
import type { MockRequest } from '@/mocks/server/http';

const replaceSpy = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: replaceSpy,
  }),
  usePathname: () => '/shop',
  useSearchParams: () => new URLSearchParams(),
}));

const categories = categoriesFixture.items as unknown as Category[];

async function fetchProducts(
  query?: Record<string, string | string[] | undefined>,
): Promise<ProductList> {
  const req: MockRequest = {
    method: 'GET',
    path: '/products',
    query,
    cookies: {},
  };
  const res = await handleMockRequest(req);
  return res.body as ProductList;
}

describe('SF-19: Catalog page — filters, sort, search results, pagination', () => {
  beforeEach(() => {
    resetMockDb();
    replaceSpy.mockClear();
  });

  it('default render: heading "Shop all", text "24 products", 24 product links, no pagination nav', async () => {
    const list = await fetchProducts();
    render(<CatalogView query={{}} list={list} categories={categories} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Shop all' })).toBeInTheDocument();
    expect(screen.getByText('24 products')).toBeInTheDocument();

    const productLinks = screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.startsWith('/products/'));
    expect(productLinks).toHaveLength(24);

    expect(screen.queryByRole('navigation', { name: 'Pagination' })).toBeNull();
  });

  it('query={{ q: "zzz" }} with an empty list renders empty state copy and link', async () => {
    const emptyList: ProductList = {
      items: [],
      totalItems: 0,
      page: 1,
      pageSize: 24,
      totalPages: 0,
      facets: {
        categories: [],
        colors: [],
        sizes: [],
        price: null,
      },
    };

    render(<CatalogView query={{ q: 'zzz' }} list={emptyList} categories={categories} />);

    expect(screen.getByText('No results for “zzz”.')).toBeInTheDocument();
    const browseLink = screen.getByRole('link', { name: 'Browse all products' });
    expect(browseLink).toBeInTheDocument();
    expect(browseLink).toHaveAttribute('href', '/shop');
  });

  it('query={{ category: "ceramics" }} renders heading Ceramics and chip button Remove filter Ceramics', async () => {
    const list = await fetchProducts({ category: 'ceramics' });
    render(<CatalogView query={{ category: 'ceramics' }} list={list} categories={categories} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Ceramics' })).toBeInTheDocument();
    const chip = screen.getByRole('button', { name: 'Remove filter Ceramics' });
    expect(chip).toBeInTheDocument();

    fireEvent.click(chip);
    expect(replaceSpy).toHaveBeenCalledWith('/shop', { scroll: false });
  });

  it('clicking the "Sand (n)" color checkbox calls replace with a URL containing color=Sand', async () => {
    const list = await fetchProducts();
    render(<CatalogView query={{}} list={list} categories={categories} />);

    const sandCheckbox = screen.getByRole('checkbox', { name: /^Sand \(\d+\)$/ });
    expect(sandCheckbox).toBeInTheDocument();

    fireEvent.click(sandCheckbox);
    expect(replaceSpy).toHaveBeenCalledWith(expect.stringContaining('color=Sand'), {
      scroll: false,
    });
  });

  it('changing "Sort by" to "Price: low to high" calls replace with /shop?sort=price-asc', async () => {
    const list = await fetchProducts();
    render(<CatalogView query={{}} list={list} categories={categories} />);

    const sortSelect = screen.getByLabelText('Sort by');
    fireEvent.change(sortSelect, { target: { value: 'price-asc' } });

    expect(replaceSpy).toHaveBeenCalledWith('/shop?sort=price-asc', { scroll: false });
  });

  describe('Pagination component', () => {
    it('page=2, totalPages=5 renders Previous, 1, 3, 5, Next links with current page=2 having aria-current="page"', () => {
      render(<Pagination page={2} totalPages={5} hrefFor={(p) => `/shop?page=${p}`} />);

      expect(screen.getByRole('navigation', { name: 'Pagination' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Previous' })).toHaveAttribute(
        'href',
        '/shop?page=1',
      );
      expect(screen.getByRole('link', { name: '1' })).toHaveAttribute('href', '/shop?page=1');
      expect(screen.getByRole('link', { name: '3' })).toHaveAttribute('href', '/shop?page=3');
      expect(screen.getByRole('link', { name: '5' })).toHaveAttribute('href', '/shop?page=5');
      expect(screen.getByRole('link', { name: 'Next' })).toHaveAttribute('href', '/shop?page=3');

      const currentLink = screen.getByRole('link', { name: '2' });
      expect(currentLink).toHaveAttribute('aria-current', 'page');
    });

    it('totalPages=1 renders nothing', () => {
      const { container } = render(
        <Pagination page={1} totalPages={1} hrefFor={(p) => `/shop?page=${p}`} />,
      );
      expect(container.firstChild).toBeNull();
    });
  });
});
