import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { serverApi } from '@/lib/api/server';
import { isApiError } from '@/lib/api/errors';
import { catalogTitle, parseCatalogQuery, toProductListQuery } from '@/lib/catalog/query';
import CatalogView from '@/components/catalog/CatalogView';

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const query = parseCatalogQuery(await searchParams);
  let name: string | undefined;
  if (query.category) {
    try {
      name = (await serverApi.catalog.listCategories()).find(
        (c) => c.slug === query.category,
      )?.name;
    } catch {}
  }
  return { title: catalogTitle(query, name) };
}

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = parseCatalogQuery(await searchParams);
  let list;
  let categories;
  try {
    [list, categories] = await Promise.all([
      serverApi.catalog.listProducts(toProductListQuery(query)),
      serverApi.catalog.listCategories(),
    ]);
  } catch (err) {
    if (isApiError(err) && err.code === 'VALIDATION_FAILED') redirect('/shop');
    throw err;
  }
  return <CatalogView query={query} list={list} categories={categories} />;
}
