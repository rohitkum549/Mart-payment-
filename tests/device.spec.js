import { test, expect, devices } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { feedCamera, productCamera } from './camera.js';

const btn = (p, name) => p.getByRole('button', { name, exact: true });
const centre = { latitude: 12.9784, longitude: 77.6408, accuracy: 8 };

test('mobile phone check reads camera frames, measures both sides of the boundary and exports no coordinates', async ({
  browser,
}) => {
  const p = await browser.newPage({
    ...devices['Pixel 7'],
    geolocation: centre,
    permissions: ['geolocation'],
  });
  const admin = await browser.newPage();
  try {
    await admin.goto('/#staff');
    await btn(admin, 'FRESH admin').click();
    const qr = await admin.locator('.st-sign > svg').screenshot();
    await p.goto('/');
    await p.getByRole('link', { name: 'Check camera and GPS' }).click();
    await productCamera(p, '2000000000022');
    await btn(p, 'Scan milk barcode').click();
    await expect(p.getByText(/Passed · EAN_13/)).toBeVisible();
    await feedCamera(p, 'data:image/png;base64,' + qr.toString('base64'));
    await btn(p, 'Scan entrance QR').click();
    await expect(p.getByText(/Passed · QR_CODE/)).toBeVisible();
    await btn(p, 'Check inside').click();
    await expect(p.getByText('Passed · inside · ±8 m')).toBeVisible();
    await p.context().setGeolocation({ ...centre, accuracy: 500 });
    await btn(p, 'Check outside').click();
    await expect(p.getByText(/Retry · uncertain/)).toBeVisible();
    await p.context().setGeolocation({ ...centre, latitude: 13 });
    await btn(p, 'Check outside').click();
    await expect(p.getByText('4/4')).toBeVisible();
    const [download] = await Promise.all([
      p.waitForEvent('download'),
      btn(p, 'Save test report').click(),
    ]);
    const raw = await readFile(await download.path(), 'utf8');
    expect(raw).not.toMatch(/latitude|longitude|12\.9784|2000000000022/);
    expect(JSON.parse(raw)).toMatchObject({ branch: 'FRESH', passed: 4, secureContext: true });
    const result = await p.request.post('/api/orders', {
      data: {
        requestId: randomUUID(),
        code: 'FRESH',
        items: [{ barcode: '2000000000022', quantity: 1, price: 3200 }],
      },
    });
    expect(result.status()).toBe(403);
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await p.getByLabel('Test branch').selectOption('DAILY');
    await expect(p.getByText('0/4')).toBeVisible();
  } finally {
    await p.close();
    await admin.close();
  }
});

test('denied camera cannot be replaced by manual entry in the device report', async ({ page }) => {
  await page.goto('/#device');
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw Error('denied');
    };
  });
  await btn(page, 'Scan milk barcode').click();
  await expect(page.getByRole('alert')).toContainText('Camera unavailable');
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await btn(page, 'Close').click();
  await expect(btn(page, 'Save test report')).toBeDisabled();
});
