import { test, expect } from '@playwright/test';
import { productCamera } from './camera.js';

const btn = (page, name) => page.getByRole('button', { name, exact: true });
const field = (page, name) => page.getByLabel(name, { exact: true });
const staffLogin = async (page, name, password) => {
  await field(page, 'Username').fill(name);
  await field(page, 'Password').fill(password);
  await btn(page, 'Sign in').click();
};

test('new mart takes its first scan and payment after platform approval and manager setup', async ({
  page,
  browser,
}) => {
  const ops = await browser.newPage();
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#staff');
    await btn(page, 'Register a mart or track application').click();
    const password = 'only-in-browser-demo';
    const code = 'WEST' + Date.now();
    for (const [name, value] of Object.entries({
      'Mart name': 'West Grocers',
      'Branch code': code,
      'Street address': 'West Street, Bengaluru',
      Latitude: '12.99',
      Longitude: '77.62',
      'Manager email': 'west@example.org',
      'Manager username': 'manager' + code,
      'Manager password': password,
    })) {
      await field(page, name).fill(value);
    }
    await btn(page, 'Submit application').click();
    await expect(page.getByRole('status')).toContainText('pending');
    await ops.goto('/#staff');
    await btn(ops, 'Platform dashboard').click();
    await ops.getByRole('button', { name: /Applications \(1\)/ }).click();
    await expect(ops.getByText('West Grocers · ' + code)).toBeVisible();
    ops.once('dialog', (d) => d.accept());
    await btn(ops, 'Approve mart').click();
    await expect(ops.getByText('Mart approved')).toBeVisible();
    await btn(ops, 'Marts').click();
    await field(ops, 'Commission for ' + code).fill('2.5');
    await btn(ops, 'Save ' + code).click();
    await expect(ops.getByText('West Grocers updated')).toBeVisible();
    await btn(ops, 'Activity').click();
    await expect(ops.getByText('Active · 2.5%')).toBeVisible();
    await btn(page, 'Check application').click();
    await expect(page.getByRole('status')).toContainText('approved');
    await btn(page, 'Back to staff sign in').click();
    await staffLogin(page, 'manager' + code, password);
    await expect(page.getByRole('heading', { name: 'West Grocers' })).toBeVisible();
    await btn(page, 'Add product').click();
    for (const [label, value] of Object.entries({
      Barcode: '2000000000022',
      'Product name': 'West Milk',
      Category: 'Dairy',
      'Pack size': '500 ml',
      'Price incl. tax (₹)': '36',
    }))
      await field(page, label).fill(value);
    await btn(page, 'Save product').click();
    await expect(btn(page, 'Shelf label for West Milk')).toBeVisible();
    await btn(page, 'Exit team').click();
    await field(page, 'Exit username').fill('checker' + code);
    await field(page, 'Staff password').fill(password);
    await btn(page, 'Create exit login').click();
    await expect(page.getByText('Exit login created')).toBeVisible();
    await btn(page, 'Sign out').click();
    await staffLogin(page, 'checker' + code, password);
    await expect(page.getByText('Exit staff · checker' + code)).toBeVisible();
    // Scan an existing FreshMart barcode at a new mart. Its manager's price must win.
    await btn(ops, 'Sign out').click();
    await ops.setViewportSize({ width: 390, height: 844 });
    await ops.goto('/');
    await ops.getByRole('button', { name: /West Grocers/ }).click();
    await productCamera(ops, '2000000000022');
    await btn(ops, 'Scan item').click();
    const basket = ops.getByRole('dialog', { name: 'Basket review' });
    await expect(basket).toContainText('West Milk');
    await expect(basket.locator('.total')).toHaveText('Total₹36');
    await btn(basket, 'Proceed to pay').click();
    await btn(ops, 'Simulate UPI payment · ₹36').click();
    await page
      .getByLabel('Or enter the exit code')
      .fill(await ops.locator('.ticket code').innerText());
    await btn(page, 'Check bill').click();
    await expect(page.getByText('West Milk')).toBeVisible();
    await btn(page, 'Confirm exit').click();
    await expect(page.getByText('Demo exit confirmed')).toBeVisible();
  } finally {
    await ops.close();
  }
});

test('inventory, cancellation and approved refund release the same pack only once', async ({
  page,
  browser,
}) => {
  const manager = await browser.newPage();
  try {
    await manager.goto('/#staff');
    await btn(manager, 'FRESH admin').click();
    await btn(manager, 'Inventory').click();
    const count = field(manager, 'Packs of Orange Juice');
    await count.fill('1');
    await field(manager, 'Reason for Orange Juice').fill('Counted the last pack');
    await btn(manager, 'Save stock for Orange Juice').click();
    await expect(manager.getByText('Orange Juice updated')).toBeVisible();
    await page.goto('/');
    await page.getByRole('button', { name: /FreshMart/ }).click();
    await btn(page, 'Add Orange Juice').click();
    await btn(page, 'Proceed to pay').click();
    await btn(page, 'Cancel order').click();
    await btn(page, 'Confirm cancellation').click();
    await expect(page.getByRole('heading', { name: 'Cancelled' })).toBeVisible();
    await page.getByRole('link', { name: 'Shop', exact: true }).click();
    await btn(page, 'Add Orange Juice').click();
    await btn(page, 'Proceed to pay').click();
    await btn(page, 'Simulate UPI payment · ₹115').click();
    await expect(page.locator('.ticket')).toBeVisible();
    await btn(page, 'Request refund').click();
    await field(page, 'Reason for refund').fill('Returning unopened juice');
    await btn(page, 'Send refund request').click();
    await expect(page.getByText('Refund requested', { exact: true })).toBeVisible();
    await expect(page.locator('.ticket')).toHaveCount(0);
    await btn(manager, 'Refunds').click();
    await expect(manager.getByText('Returning unopened juice')).toBeVisible();
    manager.once('dialog', (d) => d.accept());
    await btn(manager, 'Approve refund').click();
    await expect(manager.getByText('Refund queue updated')).toBeVisible();
    await btn(page, 'Check status').click();
    await expect(page.getByRole('heading', { name: 'Refunded' })).toBeVisible();
    await expect(page.locator('.ticket')).toHaveCount(0);
    await btn(manager, 'Inventory').click();
    await expect(count).toHaveValue('1');
  } finally {
    await manager.close();
  }
});

test('mobile shopper creates a key, recovers the account and signs in with a new password', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const name = 'sam' + Date.now(),
    password = 'test-password-only',
    next = 'new-password-only';
  await btn(page, 'Shopper sign in').click();
  await btn(page, 'Create shopper account').click();
  await field(page, 'Username').fill(name);
  await field(page, 'Password').fill(password);
  await btn(page, 'Create account').click();
  await btn(page, 'My account').click();
  await btn(page, 'Create recovery key').click();
  await field(page, 'Current password').fill(password);
  await btn(page, 'Generate key').click();
  const key = await page.getByRole('dialog').locator('code').innerText();
  await btn(page, 'I saved my key').click();
  await btn(page, 'My account').click();
  await btn(page, 'Sign out').click();
  await btn(page, 'Shopper sign in').click();
  await btn(page, 'Forgot password?').click();
  await field(page, 'Username').fill(name);
  await field(page, 'Recovery key').fill(key);
  await field(page, 'New password').fill(next);
  await btn(page, 'Reset password').click();
  await expect(page.getByText(/Password changed/)).toBeVisible();
  await btn(page, 'I saved my key').click();
  await btn(page, 'Shopper sign in').click();
  await field(page, 'Username').fill(name);
  await field(page, 'Password').fill(next);
  await btn(page, 'Sign in').click();
  await expect(btn(page, 'My account')).toBeVisible();
});
