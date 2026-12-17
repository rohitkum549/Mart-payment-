import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { productCamera, feedCamera } from '../camera.js';
import { grant, ownerPool } from './fixture.js';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const credentials = () => ({ email: randomUUID() + '@example.org', password: randomUUID() });

async function snapshot(page, name) {
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'scratch/platform-screens/' + name + '.png', fullPage: true });
}

async function signIn(page, account, role = 'shopper') {
  await page.goto('/');
  if (role !== 'shopper') {
    await button(page, 'Staff sign-in').click();
    await page.getByLabel('Staff role').selectOption(role);
  }
  await page.getByLabel('Email address').fill(account.email);
  await page.getByLabel('Password', { exact: true }).fill(account.password);
  await button(page, 'Sign in').click();
  await expect(button(page, 'Sign out')).toBeVisible();
}

async function newAccount(page, role = 'shopper') {
  const account = credentials();
  const result = await page.request.post('/api/session', {
    data: { ...account, action: 'register', role: 'shopper' },
  });
  expect(result.ok()).toBeTruthy();
  if (role !== 'shopper') {
    const owner = ownerPool();
    try {
      await grant(owner, (await result.json()).user.id, role);
    } finally {
      await owner.end();
    }
    await page.request.delete('/api/session');
    await signIn(page, account, role);
  } else await page.goto('/');
}

async function enter(page) {
  await button(page, 'Find nearby marts').click();
  await expect(page.getByText('Daily Mart', { exact: true })).toBeVisible();
  await expect(page.getByText('City Grocers', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /FreshMart/ }).click();
  await expect(button(page, 'Scan item')).toBeVisible();
}

async function pay(page) {
  await button(page, 'Checkout').click();
  await page.getByRole('button', { name: /Simulate UPI payment/ }).click();
  await expect(page.getByText('Payment complete')).toBeVisible();
  await expect(page.locator('.ticket svg')).toBeVisible();
}

test('mobile shopper registers, scans two EANs, signs back in, pays and presents a camera-readable QR', async ({
  page,
  browser,
}) => {
  const a = credentials();
  await page.goto('/');
  await expect(page.getByText('Welcome back')).toBeVisible();
  await snapshot(page, 'login');
  await button(page, 'Create account').click();
  await page.getByLabel('Email address').fill(a.email);
  await page.getByLabel('Password', { exact: true }).fill(a.password);
  await button(page, 'Create account').click();
  await expect(button(page, 'Find nearby marts')).toBeVisible();
  await button(page, 'Find nearby marts').click();
  await expect(page.getByText('City Grocers', { exact: true })).toBeVisible();
  await snapshot(page, 'nearby');
  await page.getByRole('button', { name: /FreshMart/ }).click();
  await productCamera(page, '2000000000015');
  await button(page, 'Scan item').click();
  await expect(page.locator('.cart .total')).toContainText('₹48', { timeout: 12000 });
  expect(await page.evaluate(() => window.track.readyState)).toBe('ended');
  await productCamera(page, '2000000000022');
  await button(page, 'Scan next item').click();
  await expect(page.locator('.cart .total')).toContainText('₹80', { timeout: 12000 });
  await expect(page.locator('.lines article')).toHaveCount(2);
  await snapshot(page, 'cart');
  await button(page, 'Sign out').click();
  await expect(button(page, 'Sign in')).toBeVisible();
  await signIn(page, a);
  await enter(page);
  await expect(page.locator('.cart .total')).toContainText('₹80');
  await pay(page);
  await snapshot(page, 'bill');
  const qr = await page.locator('.ticket svg').screenshot();
  const gate = await browser.newPage({ viewport: { width: 375, height: 812 } });
  try {
    await newAccount(gate, 'exit');
    await feedCamera(gate, 'data:image/png;base64,' + qr.toString('base64'));
    await button(gate, 'Scan bill').click();
    await expect(button(gate, 'Confirm exit')).toBeVisible({ timeout: 12000 });
    await expect(gate.getByText('Fresh Milk', { exact: false })).toBeVisible();
    await snapshot(gate, 'exit');
    await button(gate, 'Confirm exit').click();
    await expect(gate.getByText('Exit confirmed')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Exit verified')).toBeVisible();
    await expect(page.locator('.ticket')).toHaveCount(0);
  } finally {
    await gate.close();
  }
});

test('desktop manual scan and pre-exit refund require a separate area admin decision', async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await newAccount(page);
  await enter(page);
  await button(page, 'Enter barcode').click();
  await page.getByLabel('Barcode number').fill('2000000000022');
  await button(page, 'Add item').click();
  await expect(button(page, 'Checkout')).toBeVisible();
  await snapshot(page, 'desktop');
  await pay(page);
  await button(page, 'Request refund').click();
  const reason = 'Unopened ' + randomUUID().slice(0, 8);
  await page.getByLabel('Reason for refund').fill(reason);
  await button(page, 'Send refund request').click();
  await expect(page.getByText('Refund requested', { exact: true })).toBeVisible();
  const admin = await browser.newPage();
  try {
    await newAccount(admin, 'admin');
    await button(admin, 'Returns').click();
    await admin
      .locator('article')
      .filter({ hasText: reason })
      .getByRole('button', { name: 'Review return' })
      .click();
    await admin.getByLabel('Decision reason').fill('Received milk back');
    await button(admin, 'Confirm decision').click();
    await expect(admin.getByText('Refund confirmed.')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Refunded', { exact: true })).toBeVisible();
    await expect(page.locator('.ticket')).toHaveCount(0);
  } finally {
    await admin.close();
  }
});

test('area admin proposes a branch and super admin approves it in the staff portal', async ({
  page,
}) => {
  const code = 'K' + randomUUID().slice(0, 6).toUpperCase();
  await newAccount(page, 'admin');
  await button(page, 'Add mart').click();
  for (const [label, value] of Object.entries({
    'Mart name': 'Market ' + code,
    'Mart code': code,
    Address: 'South Kolkata',
    Latitude: '22.50',
    Longitude: '88.35',
    'Radius (m)': '100',
  }))
    await page.getByLabel(label, { exact: true }).fill(value);
  await button(page, 'Submit proposal').click();
  await expect(page.getByText(/Proposal sent/)).toBeVisible();
  await button(page, 'Sign out').click();
  await expect(button(page, 'Sign in')).toBeVisible();
  await newAccount(page, 'super_admin');
  const record = page.locator('article').filter({ hasText: code });
  await record.getByRole('button', { name: /Review/ }).click();
  await button(page, 'Activate mart').click();
  await expect(record).toContainText('active');
  const connection = page.getByRole('complementary', { name: 'Database connection' });
  await expect(connection).toContainText('Local PostgreSQL');
  await expect(connection).toContainText('Schema mart · 15 tables · 22 foreign keys');
  await expect(connection).toContainText('Row security on 15 of 15 tables');
  await snapshot(page, 'super-admin');
});

test('Swagger UI publishes the authenticated platform routes', async ({ page }) => {
  await page.goto('/docs/');
  await expect(page.locator('.opblock')).toHaveCount(21);
});

test('catalogue QR labels add one pack and repeated offer scans only reprice it', async ({
  page,
  browser,
}) => {
  const staff = await browser.newPage({ viewport: { width: 1180, height: 900 } });
  try {
    await newAccount(staff, 'catalogue');
    await button(staff, 'Show QR for Robusta Banana').click();
    const labels = staff.locator('.desk-codes svg');
    await expect(labels).toHaveCount(2);
    const product = await labels.first().screenshot(),
      offer = await labels.last().screenshot();
    await newAccount(page);
    await enter(page);
    for (const [index, qr] of [product, offer, offer].entries()) {
      await feedCamera(page, 'data:image/png;base64,' + qr.toString('base64'));
      const saved = page.waitForResponse(
        (res) => res.url().endsWith('/api/cart') && res.request().method() === 'PUT',
      );
      await button(page, index ? 'Scan next item' : 'Scan item').click();
      expect((await saved).ok()).toBeTruthy();
      await expect(page.locator('.cart .total')).toContainText(index ? '₹40' : '₹48');
      await expect(page.locator('.cart .quantity')).toHaveText('1');
    }
  } finally {
    await staff.close();
  }
});
