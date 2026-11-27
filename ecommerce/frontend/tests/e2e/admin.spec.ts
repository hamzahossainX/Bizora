import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';

// Helper functions for staff authentication
export async function signInAsAdmin(page: Page) {
  await page.goto('/admin/sign-in', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email', { exact: true }).fill('admin@aurelo.test');
  await page.getByLabel('Password', { exact: true }).fill('admin-pass-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.includes('/admin/sign-in'), { timeout: 15000 });
}

export async function signInAsViewer(page: Page) {
  await page.goto('/admin/sign-in', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email', { exact: true }).fill('viewer@aurelo.test');
  await page.getByLabel('Password', { exact: true }).fill('viewer-pass-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.includes('/admin/sign-in'), { timeout: 15000 });
}

const adminPages = [
  { path: '/admin', name: 'dashboard' },
  { path: '/admin/products', name: 'products' },
  { path: '/admin/products/prod_001', name: 'product-detail' },
  { path: '/admin/products/prod_001?tab=variants', name: 'product-variants' },
  { path: '/admin/inventory', name: 'inventory' },
  { path: '/admin/media', name: 'media' },
  { path: '/admin/categories', name: 'categories' },
  { path: '/admin/orders', name: 'orders' },
  { path: '/admin/orders/AUR-100142', name: 'order-detail' },
  { path: '/admin/customers', name: 'customers' },
  { path: '/admin/content/home', name: 'content-home' },
  { path: '/admin/settings', name: 'settings' },
  { path: '/admin/newsletter', name: 'newsletter' },
];

test.describe('Admin E2E and accessibility scans', () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(
      testInfo.project.name === 'reduced-motion',
      'Admin e2e runs on desktop and mobile projects',
    );
  });

  test.describe('Page smoke and accessibility scans', () => {
    test('scans /admin/sign-in (sign-in) signed out', async ({ page }, testInfo) => {
      await page.goto('/admin/sign-in', { waitUntil: 'domcontentloaded' });

      // Exactly one h1
      await expect(page.locator('h1')).toBeVisible();
      await expect(page.locator('h1')).toHaveCount(1);

      // Mobile: no horizontal page scroll except inside table wrappers
      if (testInfo.project.name === 'mobile') {
        const isNotOverflowing = await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        );
        expect(isNotOverflowing).toBe(true);
      }

      // Screenshot to test-results/admin-screens/<project>/<name>.png
      await page.screenshot({
        path: `test-results/admin-screens/${testInfo.project.name}/sign-in.png`,
        fullPage: true,
      });

      // Axe wcag2a, wcag2aa, wcag21a, wcag21aa -> 0 violations
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();

      if (results.violations.length > 0) {
        console.error(
          `Axe violations on /admin/sign-in [${testInfo.project.name}]:`,
          results.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help })),
        );
      }
      expect(results.violations).toEqual([]);
    });

    test.describe('signed in admin scans', () => {
      test.beforeEach(async ({ page }) => {
        await signInAsAdmin(page);
      });

      for (const { path: p, name } of adminPages) {
        test(`scans ${p} (${name})`, async ({ page }, testInfo) => {
          await page.goto(p, { waitUntil: 'domcontentloaded' });

          // Exactly one h1
          await expect(page.locator('h1')).toBeVisible();
          await expect(page.locator('h1')).toHaveCount(1);

          // Mobile: no horizontal page scroll except inside table wrappers
          if (testInfo.project.name === 'mobile') {
            const isNotOverflowing = await page.evaluate(
              () => document.documentElement.scrollWidth <= window.innerWidth,
            );
            expect(isNotOverflowing).toBe(true);
          }

          // Screenshot to test-results/admin-screens/<project>/<name>.png
          await page.screenshot({
            path: `test-results/admin-screens/${testInfo.project.name}/${name}.png`,
            fullPage: true,
          });

          // Axe wcag2a, wcag2aa, wcag21a, wcag21aa -> 0 violations
          const results = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
            .analyze();

          if (results.violations.length > 0) {
            console.error(
              `Axe violations on ${p} [${testInfo.project.name}]:`,
              results.violations.map((v) => ({
                id: v.id,
                impact: v.impact,
                help: v.help,
                targets: v.nodes.map((n) => n.target),
              })),
            );
          }
          expect(results.violations).toEqual([]);
        });
      }
    });
  });

  test.describe('Admin journeys', () => {
    test('auth guard redirects signed-out users and returns after sign-in', async ({ page }) => {
      await page.goto('/admin/orders', { waitUntil: 'domcontentloaded' });
      await page.waitForURL(
        (url) =>
          url.pathname === '/admin/sign-in' && url.searchParams.get('next') === '/admin/orders',
      );
      expect(page.url()).toContain('/admin/sign-in?next=%2Fadmin%2Forders');

      await page.getByLabel('Email', { exact: true }).fill('admin@aurelo.test');
      await page.getByLabel('Password', { exact: true }).fill('admin-pass-123');
      await page.getByRole('button', { name: 'Sign in' }).click();

      await page.waitForURL((url) => url.pathname === '/admin/orders');
      expect(page.url()).toContain('/admin/orders');
    });

    test('edits product subtitle with Ctrl+S and verifies on storefront', async ({ page }) => {
      await signInAsAdmin(page);
      await page.goto('/admin/products/prod_001', { waitUntil: 'domcontentloaded' });

      const newSubtitle = `E2E subtitle ${Date.now()}`;
      const subtitleInput = page.locator('#field-subtitle');
      await subtitleInput.fill(newSubtitle);

      await page.keyboard.press('Control+s');
      await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible();

      await page.goto('/products/ondo-stoneware-mug', { waitUntil: 'domcontentloaded' });
      await expect(page.getByText(newSubtitle)).toBeVisible();
    });

    test('uploads image in media library', async ({ page }, testInfo) => {
      await signInAsAdmin(page);
      await page.goto('/admin/media?upload=1', { waitUntil: 'domcontentloaded' });

      const fixturePath = path.resolve(process.cwd(), 'tests/e2e/fixtures/pixel.png');
      const buffer = fs.readFileSync(fixturePath);

      const fileInput = page.locator('input[type="file"]');
      await fileInput.setInputFiles({
        name: `pixel-${testInfo.project.name}.png`,
        mimeType: 'image/png',
        buffer,
      });

      await expect(
        page.getByRole('button', { name: `Open pixel-${testInfo.project.name}.png` }),
      ).toBeVisible({ timeout: 15000 });
    });

    test('updates order status and verifies timeline', async ({ page }, testInfo) => {
      test.skip(
        testInfo.project.name === 'mobile' || testInfo.project.name === 'reduced-motion',
        'Order status flow only runs on desktop projects',
      );

      await signInAsAdmin(page);

      const orderNumber = testInfo.project.name === 'desktop-light' ? 'AUR-090036' : 'AUR-090034';
      await page.goto(`/admin/orders/${orderNumber}`, { waitUntil: 'domcontentloaded' });

      const statusSelect = page.getByRole('combobox', { name: 'Order Status' });
      await statusSelect.selectOption('processing');

      await page.getByRole('button', { name: 'Update order' }).click();

      await expect(
        page.getByText('Status changed from Placed to Processing by Rahim Uddin'),
      ).toBeVisible({ timeout: 10000 });
    });

    test('viewer role sees view-only banner and disabled fields', async ({ page }) => {
      await signInAsViewer(page);
      await page.goto('/admin/products/prod_001', { waitUntil: 'domcontentloaded' });

      await expect(
        page.getByText('You have view-only access. Changes are disabled.'),
      ).toBeVisible();
      await expect(page.locator('#field-name')).toBeDisabled();
    });
  });
});
