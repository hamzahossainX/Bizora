import { test, expect } from '@playwright/test';

test.describe('Theme toggle', () => {
  test('switches to dark theme and persists across reload', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-light', 'Desktop light only');

    await page.goto('/', { waitUntil: 'networkidle' });

    const themeButton = page
      .getByRole('banner')
      .getByRole('button', { name: 'Switch to dark theme' });
    await expect(themeButton).toBeVisible();
    await themeButton.click();

    await expect(page.locator('html')).toHaveClass(/dark/);

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveClass(/dark/);
  });
});
