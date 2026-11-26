import type { MetadataRoute } from 'next';
import { serverApi } from '@/lib/api/server';
import type { ProductSummary } from '@/lib/api/types';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

  const [categories, products] = await Promise.all([
    serverApi.catalog.listCategories(),
    (async () => {
      const all: ProductSummary[] = [];
      let page = 1;
      while (true) {
        const res = await serverApi.catalog.listProducts({ pageSize: 48, page });
        all.push(...res.items);
        if (page >= res.totalPages || res.totalPages === 0) break;
        page++;
      }
      return all;
    })(),
  ]);

  const entries: MetadataRoute.Sitemap = [
    {
      url: `${base}/`,
      priority: 1,
    },
    {
      url: `${base}/shop`,
      priority: 0.9,
    },
    ...categories.map((c) => ({
      url: `${base}/shop?category=${encodeURIComponent(c.slug)}`,
      priority: 0.7,
    })),
    ...products.map((p) => ({
      url: `${base}/products/${p.slug}`,
      priority: 0.8,
    })),
  ];

  return entries;
}
