import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import sitemap from '@/app/sitemap';
import robots from '@/app/robots';
import { resetMockDb } from '@/mocks/server/db';

describe('SF-31 SEO basics', () => {
  beforeEach(() => {
    resetMockDb();
    process.env.NEXT_PUBLIC_SITE_URL = 'https://shop.test';
  });

  it('generates a full sitemap with all pages, categories and products', async () => {
    const map = await sitemap();
    const urls = map.map((entry) => entry.url);
    expect(urls).toContain('https://shop.test/');
    expect(urls).toContain('https://shop.test/shop');
    expect(urls).toContain('https://shop.test/shop?category=bags');
    const productUrls = urls.filter((u) => u.startsWith('https://shop.test/products/'));
    expect(productUrls).toHaveLength(24);
    expect(map).toHaveLength(31);
  });

  it('generates robots.txt with disallows and sitemap link', () => {
    const rob = robots();
    expect(rob.sitemap).toBe('https://shop.test/sitemap.xml');
    const rules = Array.isArray(rob.rules) ? rob.rules[0] : rob.rules;
    const disallow = Array.isArray(rules?.disallow) ? rules.disallow : [rules?.disallow];
    expect(disallow).toContain('/checkout');
    expect(disallow).toContain('/account');
  });

  it('provides icon.svg', () => {
    const iconPath = path.resolve(__dirname, '../../src/app/icon.svg');
    expect(fs.existsSync(iconPath)).toBe(true);
  });
});
