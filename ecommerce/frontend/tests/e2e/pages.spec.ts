import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const paths = [
  { path: '/', name: 'home' },
  { path: '/shop', name: 'shop' },
  { path: '/shop?category=ceramics', name: 'shop-category' },
  { path: '/shop?q=zzzz', name: 'shop-search-empty' },
  { path: '/products/ondo-stoneware-mug', name: 'pdp' },
  { path: '/products/does-not-exist', name: 'pdp-not-found' },
  { path: '/cart', name: 'cart' },
  { path: '/account/sign-in', name: 'sign-in' },
  { path: '/account/register', name: 'register' },
];

test.describe('E2E Page smoke & accessibility scans', () => {
  for (const { path: p, name } of paths) {
    test(`scans ${p} (${name})`, async ({ page }, testInfo) => {
      await page.goto(p, { waitUntil: 'networkidle' });

      // expect exactly one h1
      await expect(page.locator('h1')).toHaveCount(1);

      if (p === '/products/does-not-exist') {
        await expect(page.locator('h1')).toHaveText("We couldn't find that product.");
      }

      // Check mobile horizontal overflow
      if (testInfo.project.name === 'mobile' && p !== '/') {
        const isNotOverflowing = await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        );
        expect(isNotOverflowing).toBe(true);
      }

      // Save screenshot
      await page.screenshot({
        path: `test-results/screens/${testInfo.project.name}/${name}.png`,
        fullPage: true,
      });

      // Run axe scan
      const accessibilityScanResults = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();

      if (accessibilityScanResults.violations.length > 0) {
        const formatted = accessibilityScanResults.violations.map((v) => ({
          id: v.id,
          impact: v.impact,
          target: v.nodes[0]?.target,
          help: v.help,
        }));
        console.error(`Axe violations on ${p} [${testInfo.project.name}]:`, formatted);
      }

      expect(accessibilityScanResults.violations).toEqual([]);
    });
  }
});
