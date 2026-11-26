import { test, expect } from '@playwright/test';

test.describe('E2E Customer journeys', () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop-light' && testInfo.project.name !== 'mobile',
      'desktop-light and mobile only',
    );
  });

  test('Guest checkout', async ({ page }) => {
    // 1. /shop -> click product link "Field Notebook"
    await page.goto('/shop', { waitUntil: 'networkidle' });

    const productLink = page.locator('a[href="/products/field-notebook"]').first();
    await expect(productLink).toBeVisible();
    await productLink.click();

    await page.waitForURL('**/products/field-notebook');

    // 2. Choose radio "Ink"
    const inkRadio = page.getByRole('radio', { name: /Ink/i });
    if (await inkRadio.isVisible()) {
      await inkRadio.click();
    }

    // 3. Click "Add to cart — ৳950"
    const addBtn = page.getByRole('button', { name: 'Add to cart — ৳950' });
    await expect(addBtn).toBeVisible();
    await addBtn.click();

    // 4. Dialog "Your cart (1)" visible
    const cartDialog = page.getByRole('dialog');
    await expect(cartDialog.getByText('Your cart (1)')).toBeVisible({ timeout: 5000 });

    // 5. Click "Checkout"
    const checkoutLink = cartDialog.getByRole('link', { name: 'Checkout' });
    await expect(checkoutLink).toBeVisible();
    await checkoutLink.click();

    await page.waitForURL('**/checkout');

    // 6. Fill checkout fields
    const main = page.getByRole('main');
    await main.getByLabel('Email', { exact: true }).fill('guest@example.com');
    await main.getByLabel('Phone', { exact: true }).fill('01712345678');
    await main.getByLabel('First name', { exact: true }).fill('Rafi');
    await main.getByLabel('Last name', { exact: true }).fill('Karim');
    await main.getByLabel('Address', { exact: true }).fill('House 1, Road 2');
    await main.getByLabel('City', { exact: true }).fill('Dhaka');
    await main.getByLabel('Postal code', { exact: true }).fill('1209');

    // 7. Submit button text matches /^Place order — ৳1,081\.50$/
    const submitBtn = main.getByRole('button', { name: /^Place order — ৳1,081\.50$/ });
    await expect(submitBtn).toBeVisible({ timeout: 5000 });
    await submitBtn.click();

    // 8. URL matches /\/order-confirmation\/AUR-\d{6}\?token=/
    await expect(page).toHaveURL(/\/order-confirmation\/AUR-\d{6}\?token=/, { timeout: 10000 });

    // 9. Heading "Thank you, Rafi!" and text "A confirmation will be sent to guest@example.com."
    await expect(page.getByRole('heading', { name: 'Thank you, Rafi!' })).toBeVisible();
    await expect(page.getByText('A confirmation will be sent to guest@example.com.')).toBeVisible();

    // 10. Go to /cart -> "Your cart is empty."
    await page.goto('/cart', { waitUntil: 'networkidle' });
    await expect(page.getByText('Your cart is empty.')).toBeVisible();
  });

  test('Validation on checkout', async ({ page }) => {
    // Add one item to cart first so /checkout doesn't redirect
    await page.goto('/products/ondo-stoneware-mug', { waitUntil: 'networkidle' });
    const addBtn = page.locator('#pdp-add-to-cart');
    await expect(addBtn).toBeVisible();
    await addBtn.click();

    await page.goto('/checkout', { waitUntil: 'networkidle' });

    // Submit empty form
    const main = page.getByRole('main');
    const submitBtn = main.getByRole('button', { name: /Place order/i });
    await expect(submitBtn).toBeVisible();
    await submitBtn.click();

    // Alert "Please fix these fields:"
    const alert = main.getByRole('alert');
    await expect(alert).toContainText('Please fix these fields:');

    // Click link "Enter your email address." -> email input is focused
    const emailLink = alert.getByRole('link', { name: 'Enter your email address.' });
    await expect(emailLink).toBeVisible();
    await emailLink.click();

    const emailInput = main.getByLabel('Email', { exact: true });
    await expect(emailInput).toBeFocused();
  });

  test('Sign-in merges the cart', async ({ page }) => {
    // Add "Market Tote" (Oat) as guest
    await page.goto('/products/market-tote', { waitUntil: 'networkidle' });

    const oatRadio = page.getByRole('radio', { name: /Oat/i });
    if (await oatRadio.isVisible()) {
      await oatRadio.click();
    }

    const addBtn = page.getByRole('button', { name: /Add to cart — ৳3,900/i });
    await expect(addBtn).toBeVisible();
    await addBtn.click();

    // Go to /account/sign-in
    await page.goto('/account/sign-in', { waitUntil: 'networkidle' });
    const main = page.getByRole('main');
    await main.getByLabel('Email', { exact: true }).fill('demo@aurelo.test');
    await main.getByLabel('Password', { exact: true }).fill('demo-pass-123');

    await main.getByRole('button', { name: 'Sign in' }).click();

    // Lands on /account with heading "Hello, Nadia"
    await expect(page).toHaveURL(/\/account/);
    await expect(page.getByRole('heading', { name: 'Hello, Nadia' })).toBeVisible();

    // Header button "Cart, n items" has n >= 1
    const cartHeaderBtn = page.getByRole('button', { name: /Cart,\s*[1-9]\d*\s*items?/i });
    await expect(cartHeaderBtn).toBeVisible();
    await cartHeaderBtn.click();

    // Open cart -> line "Market Tote" present
    const cartDialog = page.getByRole('dialog');
    await expect(cartDialog.getByText('Market Tote', { exact: false })).toBeVisible();
  });

  test('Account history', async ({ page }) => {
    // Signed in as demo -> /account lists "AUR-100142"
    await page.goto('/account/sign-in', { waitUntil: 'networkidle' });
    const main = page.getByRole('main');
    await main.getByLabel('Email', { exact: true }).fill('demo@aurelo.test');
    await main.getByLabel('Password', { exact: true }).fill('demo-pass-123');
    await main.getByRole('button', { name: 'Sign in' }).click();

    await page.waitForURL('**/account');
    await expect(page.getByRole('heading', { name: 'Hello, Nadia' })).toBeVisible();

    // lists "AUR-100142" -> click it
    const orderLink = page.locator('a[href="/account/orders/AUR-100142"]').first();
    await expect(orderLink).toBeVisible();
    await orderLink.click();

    // Heading "Order AUR-100142"
    await expect(page.getByRole('heading', { name: 'Order AUR-100142' })).toBeVisible();

    // "All orders" back
    const allOrdersLink = page.getByRole('link', { name: 'All orders' });
    await expect(allOrdersLink).toBeVisible();
    await allOrdersLink.click();

    await expect(page).toHaveURL(/\/account/);
  });

  test('Wrong password', async ({ page }) => {
    await page.goto('/account/sign-in', { waitUntil: 'networkidle' });
    const main = page.getByRole('main');

    const uniqueEmail = `nobody+${Date.now()}@example.com`;
    await main.getByLabel('Email', { exact: true }).fill(uniqueEmail);
    await main.getByLabel('Password', { exact: true }).fill('wrong-password');
    await main.getByRole('button', { name: 'Sign in' }).click();

    // Alert "That email and password don't match."
    const alert = main.getByRole('alert');
    await expect(alert).toHaveText(/That email and password don't match\./);
  });

  test('Sold out', async ({ page }) => {
    await page.goto('/products/ember-teapot', { waitUntil: 'networkidle' });
    const soldOutBtn = page.getByRole('button', { name: 'Sold out' });
    await expect(soldOutBtn).toBeVisible();
    await expect(soldOutBtn).toBeDisabled();
  });
});
