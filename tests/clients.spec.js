import { test, expect } from '@playwright/test';
import { productCamera } from './camera.js';

const api = 'http://127.0.0.1:3199';
const shop = 'http://127.0.0.1:3201';
const staff = 'http://127.0.0.1:3202';

test('API-only server exposes the contract and keeps origin restrictions', async ({ request }) => {
  const root = await request.get(api + '/', { maxRedirects: 0 });
  expect(root.headers().location).toBe('/docs/');
  expect((await request.get(api + '/index.html')).status()).toBe(404);
  expect((await request.get(api + '/openapi.yaml')).status()).toBe(200);
  const direct = await request.get(api + '/api/session', {
    headers: { Origin: shop, 'Sec-Fetch-Site': 'same-site' },
  });
  expect(direct.status()).toBe(403);
  expect(direct.headers()['access-control-allow-origin']).toBeUndefined();
});

test('independent shopper and staff apps share prices, payments and exit state', async ({
  page,
  browser,
}) => {
  const operator = await browser.newPage();
  try {
    await operator.goto(staff);
    await expect(operator.getByRole('link', { name: 'Shop' })).toHaveCount(0);
    await operator.getByLabel('FRESH admin').click();
    await operator.getByLabel('Edit Fresh Milk').click();
    await operator.getByLabel(/Price incl/).fill('33.50');
    await operator.getByRole('button', { name: 'Save product' }).click();
    await expect(operator.getByText('Fresh Milk saved')).toBeVisible();
    await operator.getByRole('button', { name: 'Sign out' }).click();

    await page.goto(shop + '/#staff');
    await page.getByRole('button', { name: /FreshMart/ }).click();
    await productCamera(page, '2000000000022');
    await page.getByRole('button', { name: 'Scan item' }).click();
    await expect(page.locator('.desktopCart .line')).toContainText('Fresh Milk');
    await expect(page.getByRole('link', { name: /Staff/ })).toHaveCount(0);
    await expect(page.locator('.total')).toHaveText('Total₹33.50');
    await page.getByRole('button', { name: 'Proceed to pay' }).click();
    await page.getByRole('button', { name: 'Simulate UPI payment · ₹33.50' }).click();
    const token = await page.locator('.ticket code').innerText();

    await operator.getByLabel('FRESH exit').click();
    await operator.getByLabel('Or enter the exit code').fill(token);
    await operator.getByRole('button', { name: 'Check bill' }).click();
    await expect(operator.getByText('Match 1 item')).toBeVisible();
    await expect(operator.locator('.st-row')).toContainText('₹33.50');
    await operator.getByRole('button', { name: 'Confirm exit' }).click();
    await expect(operator.getByText('Demo exit confirmed')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Exit verified')).toBeVisible();
    await expect(page.locator('.ticket')).toHaveCount(0);
  } finally {
    await operator.close();
  }
});
