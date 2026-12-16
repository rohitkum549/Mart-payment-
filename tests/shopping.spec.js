import { test, expect } from '@playwright/test';

const button = (p, name) => p.getByRole('button', { name, exact: true });
async function feedCamera(page, image) {
  // Keep the browser video and ZXing pipeline intact. Replace only the camera device.
  await page.evaluate(async (src) => {
    const frame = new Image();
    frame.src = src;
    await frame.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 540;
    const ctx = canvas.getContext('2d');
    const paint = () => {
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 800, 540);
      ctx.drawImage(frame, (800 - frame.width) / 2, (540 - frame.height) / 2);
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = canvas.captureStream(20);
      window.track = stream.getVideoTracks()[0];
      const timer = setInterval(() => {
        if (window.track.readyState === 'ended') clearInterval(timer);
        else paint();
      }, 50);
      return stream;
    };
  }, image);
}

test('mobile EAN scan, typed pack, payment, QR exit and rejection on replay', async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(button(page, 'Scan item')).toBeVisible();
  await page.addScriptTag({ path: 'node_modules/jsbarcode/dist/JsBarcode.all.min.js' });
  const ean = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    window.JsBarcode(canvas, '2000000000015', { format: 'EAN13', width: 4, height: 200 });
    return canvas.toDataURL();
  });
  await feedCamera(page, ean);
  await button(page, 'Scan item').click();
  await expect(page.getByText(/Robusta Banana added/)).toBeVisible({ timeout: 12000 });
  expect(await page.evaluate(() => window.track.readyState)).toBe('ended');
  await button(page, 'Enter barcode').click();
  await page.getByLabel('Barcode number').fill('2000000000022');
  await button(page, 'Add item').click();
  await page.reload();
  await page.getByRole('button', { name: /View cart \(2\)/ }).click();
  const modal = page.getByRole('dialog');
  await button(modal, 'Increase Fresh Milk').click();
  await expect(modal.locator('.total')).toContainText('₹112');
  await button(modal, 'Proceed to pay').click();
  await expect(page.locator('.ticket')).toHaveCount(0);
  await button(page, 'Simulate UPI payment · ₹112').click();
  await expect(page.getByText('Payment complete')).toBeVisible();
  await page.reload();
  const token = await page.locator('.ticket code').innerText();
  const qr = await page.locator('.ticket svg').screenshot();
  const staff = await browser.newPage();
  try {
    await staff.goto('/#staff');
    await button(staff, 'FRESH exit').click();
    await feedCamera(staff, 'data:image/png;base64,' + qr.toString('base64'));
    await button(staff, 'Scan bill').click();
    await expect(staff.getByText('Match 3 items')).toBeVisible({ timeout: 12000 });
    await button(staff, 'Confirm exit').click();
    await expect(staff.getByText('Demo exit confirmed')).toBeVisible();
    await button(staff, 'Next shopper').click();
    await staff.getByLabel('Or enter the exit code').fill(token);
    await button(staff, 'Check bill').click();
    await expect(staff.getByRole('alert')).toContainText('already been used');
    await page.reload();
    await expect(page.getByText('Exit verified')).toBeVisible();
    await expect(page.locator('.ticket')).toHaveCount(0);
    await page.getByRole('link', { name: 'Shop', exact: true }).click();
    await expect(page.getByRole('button', { name: /View cart \(0\)/ })).toBeVisible();
  } finally {
    await staff.close();
  }
});

test('desktop filters and manual store change isolate prices and cart', async ({ page }) => {
  await page.goto('/');
  await button(page, 'Dairy').click();
  await expect(page.locator('.product')).toHaveCount(2);
  await page.getByLabel('Search products').fill('Milk');
  await button(page, 'Add Fresh Milk').click();
  await expect(page.locator('.total')).toHaveText('Total₹32');
  await page.getByRole('button', { name: /Change store/ }).click();
  page.once('dialog', (d) => d.accept());
  await page.getByLabel('Enter code').fill('DAILY');
  await button(page, 'Continue').click();
  await expect(page.getByText('Daily Mart', { exact: true })).toBeVisible();
  await expect(page.locator('.total')).toHaveText('Total₹0');
  await button(page, 'Add Fresh Milk').click();
  await expect(page.locator('.total')).toHaveText('Total₹30');
  await button(page, 'Clear cart').click();
  await button(page, 'Clear all items').click();
  await expect(button(page, 'Proceed to pay')).toBeDisabled();
});

test('manager updates a price and shopper must review the change', async ({ page, browser }) => {
  await page.goto('/');
  await button(page, 'Add Butter Biscuits').click();
  const admin = await browser.newPage();
  try {
    await admin.goto('/#staff');
    await button(admin, 'FRESH admin').click();
    await button(admin, 'Edit Butter Biscuits').click();
    await admin.getByLabel(/Price incl/).fill('39.50');
    await button(admin, 'Save product').click();
    await expect(admin.getByText('Butter Biscuits saved')).toBeVisible();
    await button(page, 'Proceed to pay').click();
    await expect(page.getByRole('status')).toContainText('Prices or availability changed');
    await expect(page.locator('.total')).toHaveText('Total₹39.50');
  } finally {
    await admin.close();
  }
});

test('Swagger displays the installed routes', async ({ page }) => {
  await page.goto('/docs/');
  await expect(page.locator('.opblock')).toHaveCount(10);
});

test('GPS demo gates entrance, hides the shelf on leaving and rechecks payment', async ({
  page,
  context,
}) => {
  const inside = { latitude: 12.9784, longitude: 77.6408, accuracy: 10 };
  const outside = { ...inside, latitude: 12.96 };
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(outside);
  await page.goto('http://127.0.0.1:3198');
  await button(page, 'Scan store QR').click();
  await button(page, 'FreshMart · Indiranagar').click();
  await expect(page.getByRole('status')).toContainText('outside the store');
  await context.setGeolocation(inside);
  await button(page, 'Scan store QR').click();
  await button(page, 'FreshMart · Indiranagar').click();
  await button(page, 'Add Brown Bread').click();
  await context.setGeolocation(outside);
  await expect(button(page, 'Rejoin FRESH')).toBeVisible();
  await expect(button(page, 'Add Brown Bread')).toHaveCount(0);
  await context.setGeolocation(inside);
  await button(page, 'Rejoin FRESH').click();
  await button(page, 'Proceed to pay').click();
  const pay = button(page, 'Simulate UPI payment · ₹45');
  await expect(pay).toBeVisible();
  await context.setGeolocation(outside);
  await pay.click();
  await expect(page.getByRole('alert')).toContainText('outside the store');
  await expect(page.locator('.ticket')).toHaveCount(0);
  await context.setGeolocation(inside);
  await pay.click();
  await expect(page.getByText('Payment complete')).toBeVisible();
});

test('hosted checkout callback alone cannot issue a bill', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 12.9784, longitude: 77.6408, accuracy: 10 });
  const order = {
    id: 'mockHosted',
    code: 'FRESH',
    storeName: 'FreshMart',
    address: 'Bengaluru',
    items: [
      {
        barcode: '2000000000022',
        name: 'Fresh Milk',
        quantity: 1,
        price: 3200,
        pack: '500 ml',
        active: true,
        category: 'Dairy',
      },
    ],
    createdAt: new Date().toISOString(),
    status: 'pending',
    demo: false,
    providerOrderId: 'order_mock',
    requestId: '00000000-0000-4000-8000-000000000001',
    keyId: 'rzp_test_mock',
    total: 3200,
  };
  let verified = false;
  await page.route('**/api/session', (r) =>
    r.fulfill({ json: { demo: false, requireLocation: true, orders: [order], staff: null } }),
  );
  await page.route('**/api/orders', (r) => r.fulfill({ json: order }));
  await page.route('**/api/orders/mockHosted', (r) =>
    r.fulfill({ json: verified ? { ...order, status: 'paid', token: 'TESTCODE' } : order }),
  );
  await page.route('https://checkout.razorpay.com/v1/checkout.js', (r) =>
    r.fulfill({
      contentType: 'application/javascript',
      body: 'window.Razorpay=class{constructor(options){window.options=options}open(){window.options.handler()}}',
    }),
  );
  await page.goto('/#bill/mockHosted');
  await button(page, 'Pay via UPI · ₹32').click();
  await expect(page.getByText(/Awaiting confirmation/)).toBeVisible();
  expect(await page.evaluate(() => window.options.order_id)).toBe('order_mock');
  expect(await page.evaluate(() => window.options.amount)).toBe(3200);
  expect(await page.evaluate(() => window.options.config.display.blocks.upi.instruments)).toEqual([
    { method: 'upi' },
  ]);
  await expect(page.locator('.ticket')).toHaveCount(0);
  verified = true;
  await button(page, 'Check status').click();
  await expect(page.locator('.ticket code')).toHaveText('TESTCODE');
});
