import { test, expect } from '@playwright/test';

test.describe('Reduced motion', () => {
  test('respects prefers-reduced-motion', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'reduced-motion', 'reduced-motion project only');

    await page.goto('/', { waitUntil: 'networkidle' });

    const heroH1 = page.locator('h1#hero-title, [data-hero-title]');
    await expect(heroH1).toBeVisible();

    // Check computed transform within 100ms
    const transform = await heroH1.evaluate((el) => {
      return window.getComputedStyle(el).transform;
    });
    expect(
      transform === 'none' ||
        transform === 'matrix(1, 0, 0, 1, 0, 0)' ||
        transform === 'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)',
    ).toBe(true);

    // On /products/ondo-stoneware-mug click "Add to cart — ৳1,450"
    await page.goto('/products/ondo-stoneware-mug', { waitUntil: 'networkidle' });

    const addToCartBtn = page.getByRole('button', { name: 'Add to cart — ৳1,450' });
    await expect(addToCartBtn).toBeVisible();
    await addToCartBtn.click();

    // Dialog "Your cart (1)" is visible within 1s
    const cartDialog = page.getByRole('dialog', { name: /Your cart \(1\)/i });
    await expect(cartDialog).toBeVisible({ timeout: 1000 });

    // No element with inline position: fixed clone remains (excluding Radix dialog focus guards)
    const fixedClones = page.locator(
      'body > [style*="position: fixed"]:not([data-radix-focus-guard])',
    );
    await expect(fixedClones).toHaveCount(0);
  });
});
