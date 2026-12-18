import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grant, ownerPool } from './fixture.js';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const heading = (page, name) => page.getByRole('heading', { name, exact: true });
const session = async (page) => (await (await page.request.get('/api/session')).json()).user;

async function submit(page, { email, password }, action) {
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await button(page, action).click();
}

const portals = [
  { role: 'shopper', denied: 'admin', title: 'Find your mart' },
  { role: 'admin', denied: 'super_admin', title: 'Kolkata operations' },
  { role: 'super_admin', denied: 'admin', title: 'Network overview' },
];

for (const { role, denied, title } of portals) {
  test(`${role} can sign in and sign out, with cross-role access and session replay denied`, async ({
    page,
    playwright,
    baseURL,
  }) => {
    const account = { email: randomUUID() + '@example.org', password: randomUUID() };
    await page.goto('/');
    await button(page, 'Create account').click();
    await submit(page, account, 'Create account');
    await expect(heading(page, 'Find your mart')).toBeVisible();
    const shopper = await session(page);
    expect(shopper).toMatchObject({ email: account.email, role: 'shopper' });
    await button(page, 'Sign out').click();
    await expect(heading(page, 'Welcome back')).toBeVisible();

    // Grant privileges only after a real registration, through the isolated database fixture.
    if (role !== 'shopper') {
      const owner = ownerPool();
      try {
        await grant(owner, shopper.id, role);
      } finally {
        await owner.end();
      }
    }

    await button(page, 'Staff sign-in').click();
    await page.getByLabel('Staff role').selectOption(denied);
    await submit(page, account, 'Sign in');
    await expect(page.getByRole('alert')).toContainText('cannot sign in to that workspace');
    expect(await session(page)).toBeNull();

    if (role === 'shopper') await button(page, 'Shopper sign-in').click();
    else await page.getByLabel('Staff role').selectOption(role);
    await submit(page, account, 'Sign in');
    await expect(heading(page, title)).toBeVisible();
    expect(await session(page)).toMatchObject({ id: shopper.id, role });
    const allowed = role === 'shopper' ? '/api/orders' : '/api/console';
    const forbidden = role === 'shopper' ? '/api/console' : '/api/orders';
    expect((await page.request.get(forbidden)).status()).toBe(403);

    // Copy the active session in memory so clearing a browser cookie alone cannot pass this test.
    const previous = await playwright.request.newContext({
      baseURL,
      storageState: await page.context().storageState(),
    });
    const second = await page.context().newPage();
    try {
      expect((await previous.get(allowed)).status()).toBe(200);
      await second.goto('/');
      await expect(heading(second, title)).toBeVisible();
      await page.goto('/?reopen=1');
      await expect(heading(page, title)).toBeVisible();
      await button(page, 'Sign out').click();
      await expect(heading(page, 'Welcome back')).toBeVisible();
      await expect(heading(second, 'Welcome back')).toBeVisible();
      expect((await previous.get(allowed)).status()).toBe(401);
      expect(await session(page)).toBeNull();

      await page.goBack();
      await expect(heading(page, 'Welcome back')).toBeVisible();
      await page.reload();
      await expect(heading(page, 'Welcome back')).toBeVisible();
      await expect(button(page, 'Sign out')).toHaveCount(0);
    } finally {
      await previous.dispose();
      await second.close();
    }
  });
}
