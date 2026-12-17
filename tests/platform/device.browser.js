import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { devices, test, expect } from '@playwright/test';
import { QRCodeSVG } from 'qrcode.react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { feedCamera, productCamera } from '../camera.js';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const centre = { latitude: 22.5726, longitude: 88.3639, accuracy: 5 };

async function register(page) {
  const result = await page.request.post('/api/session', {
    data: {
      action: 'register',
      role: 'shopper',
      email: randomUUID() + '@example.org',
      password: randomUUID(),
    },
  });
  expect(result.ok()).toBeTruthy();
}

async function qrCamera(page, value) {
  const svg = renderToStaticMarkup(
    createElement(QRCodeSVG, {
      xmlns: 'http://www.w3.org/2000/svg',
      value,
      marginSize: 4,
      size: 220,
      level: 'M',
    }),
  );
  await feedCamera(page, 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'));
}

async function report(page) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    button(page, 'Save test report').click(),
  ]);
  return readFile(await file.path(), 'utf8');
}

test('phone checks use a separate branch selection and export no GPS fixes or scanned content', async ({
  browser,
}) => {
  const page = await browser.newPage({
    ...devices['Pixel 7'],
    geolocation: centre,
    permissions: ['geolocation'],
  });
  try {
    await register(page);
    await page.goto('/');
    await page.getByRole('link', { name: 'Check camera and GPS' }).click();
    const apiCalls = [];
    page.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith('/api/')) apiCalls.push(request.method() + ' ' + pathname);
    });
    await button(page, 'Find nearby marts').click();
    await expect(page.getByLabel('Test mart')).toHaveValue('KOL1');
    await button(page, 'Check inside').click();
    await expect(page.getByText('Passed · inside · ±5 m')).toBeVisible();
    await page.context().setGeolocation({ ...centre, accuracy: 300 });
    await button(page, 'Check outside').click();
    await expect(page.getByText(/Retry · uncertain/)).toBeVisible();
    await page.context().setGeolocation({ ...centre, latitude: 22.58 });
    await button(page, 'Check outside').click();
    await expect(page.getByText('Passed · outside · ±5 m')).toBeVisible();

    await productCamera(page, '2000000000022');
    await button(page, 'Scan milk barcode').click();
    await expect(page.getByText('Passed · EAN_13')).toBeVisible({ timeout: 12000 });
    expect(await page.evaluate(() => window.track.readyState)).toBe('ended');
    await qrCamera(page, 'unrelated-private-qr');
    await button(page, 'Scan entrance QR').click();
    await expect(page.getByText('Retry · wrong label')).toBeVisible({ timeout: 12000 });
    expect(await report(page)).not.toContain('unrelated-private-qr');
    await qrCamera(page, 'KOL1');
    await button(page, 'Scan entrance QR').click();
    await expect(page.getByText('4/4')).toBeVisible({ timeout: 12000 });
    const raw = await report(page);
    expect(raw).not.toMatch(
      /latitude|longitude|22\.5726|88\.3639|22\.58|2000000000022|example\.org|token|password|image\/|data:/i,
    );
    expect(JSON.parse(raw)).toMatchObject({
      branch: 'KOL1',
      source: 'browser-diagnostic',
      physicalDeviceVerified: false,
      secureContext: true,
      results: {
        inside: { passed: true },
        outside: { passed: true },
        barcode: { passed: true },
        qr: { passed: true },
      },
    });
    await page.getByLabel('Test mart').selectOption('KOL2');
    await expect(page.getByText('0/4')).toBeVisible();
    await expect(button(page, 'Save test report')).toBeDisabled();
    await qrCamera(page, 'KOL1');
    await button(page, 'Scan entrance QR').click();
    await expect(page.getByText('Retry · wrong label')).toBeVisible({ timeout: 12000 });
    expect(apiCalls).toEqual(['POST /api/nearby']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.getByRole('link', { name: 'Back to shop' }).click();
    await expect(page.getByRole('heading', { name: 'Find your mart' })).toBeVisible();
  } finally {
    await page.close();
  }
});

test('denied camera and location cannot yield a successful device check', async ({ page }) => {
  await page.goto('/#device');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await register(page);
  await page.reload();
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('denied', 'NotAllowedError');
    };
    navigator.geolocation.getCurrentPosition = (_, failure) => failure({ code: 1 });
  });
  await button(page, 'Find nearby marts').click();
  await expect(page.getByRole('alert')).toContainText('Could not find marts');
  await button(page, 'Scan milk barcode').click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Camera unavailable');
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await button(page, 'Close').click();
  await expect(button(page, 'Save test report')).toBeDisabled();
  await expect(page.getByText('0/4')).toBeVisible();
});
