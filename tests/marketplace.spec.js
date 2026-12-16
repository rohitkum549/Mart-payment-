import { test, expect } from '@playwright/test';
import { feedCamera } from './camera.js';

const button = (p, name) => p.getByRole('button', { name, exact: true });
async function scan(page, image, action) {
  await feedCamera(page, 'data:image/png;base64,' + image.toString('base64'));
  await button(page, action).click();
}
async function label(staff, product, kind = 'Item') {
  await button(staff, 'Shelf label for ' + product).click();
  return staff
    .locator('.st-label svg')
    .filter({ hasText: kind + ' QR for ' + product })
    .screenshot();
}

test('account, entrance QR, two item QRs, repeat offer, payment, branch transfer and one exit', async ({
  page,
  browser,
}) => {
  const staff = await browser.newPage();
  try {
    await staff.goto('/#staff');
    await button(staff, 'FRESH admin').click();
    const entrance = await staff.locator('.st-sign > svg').screenshot();
    const banana = await label(staff, 'Robusta Banana');
    const discount = await label(staff, 'Robusta Banana', 'Offer');
    const milk = await label(staff, 'Fresh Milk');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await button(page, 'Shopper sign in').click();
    await button(page, 'Create shopper account').click();
    const username = 'buyer' + Date.now();
    const fillAccount = async () => {
      await page.getByLabel('Username').fill(username);
      await page.getByLabel('Password').fill('local-market-test');
    };
    await fillAccount();
    await button(page, 'Create account').click();
    await expect(button(page, 'My account')).toBeVisible();
    await scan(page, entrance, 'Scan store QR');
    await expect(
      page.getByRole('button', { name: /Change store, currently FreshMart/ }),
    ).toBeVisible({ timeout: 12000 });
    await scan(page, banana, 'Scan item');
    const cart = page.getByRole('dialog', { name: 'Basket review' });
    await expect(cart.locator('.total')).toHaveText('Total₹48');
    await scan(page, milk, 'Scan next item');
    await expect(cart.locator('.total')).toHaveText('Total₹80');
    for (let i = 0; i < 2; i++) {
      await scan(page, discount, 'Scan next item');
      await expect(cart.locator('.total')).toHaveText('Total₹72');
      await expect(cart.locator('.cartHead span')).toHaveText('2');
      await expect(cart.locator('.line').first()).toContainText('Offer SAVE8');
    }
    await page.reload();
    await page.getByRole('button', { name: /View cart \(2\)/ }).click();
    await expect(cart.locator('.total')).toHaveText('Total₹72');
    await button(cart, 'Proceed to pay').click();
    await expect(page.locator('.receiptLine')).toHaveCount(2);
    await expect(page.getByText('Offer SAVE8 · Saved ₹8')).toBeVisible();
    await button(page, 'Simulate UPI payment · ₹72').click();
    const qr = await page.locator('.ticket svg').screenshot();
    await button(staff, 'View report').click();
    const report = staff.locator('.st-report .st-row').filter({ hasText: '₹72' });
    await expect(report.first()).toContainText('simulated');
    await button(staff, 'Sign out').click();
    await button(staff, 'FRESH exit').click();
    await scan(staff, qr, 'Scan bill');
    await expect(staff.getByText('Match 2 items')).toBeVisible();
    await expect(staff.locator('.st-row')).toHaveCount(2);
    await button(staff, 'Confirm exit').click();
    await expect(staff.getByText('Demo exit confirmed')).toBeVisible();
    await button(page, 'My account').click();
    await button(page, 'Sign out').click();
    await expect(button(page, 'Shopper sign in')).toBeVisible();
    await page.getByRole('link', { name: 'My bills' }).click();
    await expect(page.getByText('No bills yet')).toBeVisible();
    await button(page, 'Shopper sign in').click();
    await fillAccount();
    await button(page, 'Sign in').click();
    await expect(button(page, 'My account')).toBeVisible();
    await page.getByRole('link', { name: 'My bills' }).click();
    await expect(page.locator('.bill-link')).toContainText('₹72');
    await expect(page.locator('.bill-link')).toContainText('Exit verified');
  } finally {
    await staff.close();
  }
});

test('select a branch by area, reject another mart’s QR and apply an admin-created offer', async ({
  page,
  browser,
}) => {
  const staff = await browser.newPage();
  try {
    await staff.goto('/#staff');
    await button(staff, 'FRESH admin').click();
    const foreign = await label(staff, 'Fresh Milk');
    await button(staff, 'Sign out').click();
    await button(staff, 'DAILY admin').click();
    await button(staff, 'Edit Brown Bread').click();
    await staff.getByLabel('Offer QR').check();
    await staff.getByLabel('Offer code').fill('BREAD10');
    await staff.getByLabel('Offer price').fill('40');
    await staff.getByLabel('Offer ends').fill('2099-12-31T21:00');
    await button(staff, 'Save product').click();
    await expect(staff.getByText('Brown Bread saved')).toBeVisible();
    const offer = await label(staff, 'Brown Bread', 'Offer');
    await page.goto('/');
    await page.getByLabel('Find a mart').fill('Koramangala');
    await expect(page.locator('.branchOption')).toHaveCount(1);
    await page.getByRole('button', { name: /Daily Mart/ }).click();
    await scan(page, foreign, 'Scan item');
    await expect(page.getByRole('status')).toContainText('another mart');
    await expect(page.locator('.total')).toHaveText('Total₹0');
    await scan(page, offer, 'Scan item');
    await expect(page.locator('.total')).toHaveText('Total₹40');
    await expect(page.locator('.desktopCart .line')).toContainText('BREAD10');
    await button(page, 'Proceed to pay').click();
    await expect(button(page, 'Simulate UPI payment · ₹40')).toBeVisible();
  } finally {
    await staff.close();
  }
});
