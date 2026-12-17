import { test, expect } from '@playwright/test';
import { feedCamera, productCamera } from './camera.js';

const button = (p, name) => p.getByRole('button', { name, exact: true });

async function openFresh(page) {
  await page.goto('/');
  await page.getByRole('button', { name: /FreshMart/ }).click();
}

async function expectCartItem(cart, name, quantity, unitPrice, lineTotal) {
  const line = cart.locator('.line').filter({ hasText: name });
  await expect(line).toHaveCount(1);
  await expect(line.locator('strong')).toHaveText(name);
  await expect(line.locator('strong')).toBeVisible();
  await expect(line.locator('small')).toContainText(unitPrice + ' each');
  await expect(line.locator('.quantity')).toHaveText(String(quantity));
  await expect(line.locator('b')).toHaveText(lineTotal);
}

test('each intentional camera scan adds one pack and opens the mobile cart', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFresh(page);
  const cart = page.getByRole('dialog', { name: 'Basket review' });
  await productCamera(page, '2000000000015');
  await button(page, 'Scan item').click();
  await expect(cart).toBeVisible({ timeout: 12000 });
  await expectCartItem(cart, 'Robusta Banana', 1, '₹48', '₹48');
  await expect(cart.locator('.total')).toHaveText('Total₹48');
  // The camera supplies the same image on every frame. Only a new scan may add another.
  expect(await page.evaluate(() => window.track.readyState)).toBe('ended');
  await button(cart, 'Scan next item').click();
  await expectCartItem(cart, 'Robusta Banana', 2, '₹48', '₹96');
  await expect(cart.locator('.lines .line')).toHaveCount(1);
  await expect(cart.locator('.total')).toHaveText('Total₹96');

  await productCamera(page, '2000000000022');
  await button(cart, 'Scan next item').click();
  await expectCartItem(cart, 'Fresh Milk', 1, '₹32', '₹32');
  await expectCartItem(cart, 'Robusta Banana', 2, '₹48', '₹96');
  await expect(cart.locator('.line').first()).toContainText('Fresh Milk');
  await expect(cart.getByText('Last scanned')).toBeVisible();
  await expect(cart.locator('.cartHead span')).toHaveText('3');
  await expect(cart.locator('.total')).toHaveText('Total₹128');

  await productCamera(page, '2000000000992');
  await button(cart, 'Scan next item').click();
  await expect(page.getByRole('status')).toContainText('Barcode not found');
  await page.getByRole('button', { name: /View cart \(3\)/ }).click();
  await expect(cart.locator('.line')).toHaveCount(2);
  await expect(cart.locator('.total')).toHaveText('Total₹128');
  await button(cart, 'Proceed to pay').click();
  await expect(page.locator('.receiptLine')).toHaveCount(2);
  const bananas = page.locator('.receiptLine').filter({ hasText: 'Robusta Banana' });
  await expect(bananas).toContainText('2 × ₹48');
  await expect(bananas.locator('b')).toHaveText('₹96');
  await expect(page.locator('.receiptLine').filter({ hasText: 'Fresh Milk' })).toContainText(
    '1 × ₹32',
  );
  await expect(button(page, 'Simulate UPI payment · ₹128')).toBeVisible();
});

test('a scanner returning UPC-A can match the store’s zero-prefixed EAN-13', async ({
  page,
  request,
}) => {
  const barcode = '0001234567895';
  const login = await request.post('/api/staff', {
    data: { username: 'admin', password: 'swiftcart' },
  });
  expect(login.ok()).toBeTruthy();
  const product = { barcode, name: 'Test pack', pack: '100 g', price: 1250, category: 'Samples' };
  const setActive = (active) =>
    request.put('/api/products/' + barcode, { data: { ...product, active } });
  expect((await setActive(true)).ok()).toBeTruthy();
  try {
    await openFresh(page);
    await productCamera(page, barcode);
    await button(page, 'Scan item').click();
    const cart = page.locator('.desktopCart');
    await expectCartItem(cart, 'Test pack', 1, '₹12.50', '₹12.50');
    await button(cart, 'Proceed to pay').click();
    await expect(button(page, 'Simulate UPI payment · ₹12.50')).toBeVisible();
  } finally {
    expect((await setActive(false)).ok()).toBeTruthy();
  }
});

test('denied camera access allows manual entry without adding an extra pack', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFresh(page);
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('Permission denied', 'NotAllowedError');
    };
  });
  await button(page, 'Scan item').click();
  await expect(page.getByRole('alert')).toContainText('Camera unavailable');
  await page.getByLabel('Barcode number').fill('2000000000022');
  await button(page, 'Add item').click();
  const cart = page.getByRole('dialog', { name: 'Basket review' });
  await expectCartItem(cart, 'Fresh Milk', 1, '₹32', '₹32');
  await expect(cart.locator('.total')).toHaveText('Total₹32');
});

test('scanning a pack at the 99-pack limit leaves the cart unchanged', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'swiftcart',
      JSON.stringify({
        code: 'FRESH',
        quantities: { 2000000000022: 99 },
        requestId: crypto.randomUUID(),
      }),
    );
  });
  await page.goto('/');
  const cart = page.locator('.desktopCart');
  await expectCartItem(cart, 'Fresh Milk', 99, '₹32', '₹3,168');
  await productCamera(page, '2000000000022');
  await button(cart, 'Scan next item').click();
  await expect(page.getByRole('status')).toContainText('already have 99 packs of Fresh Milk');
  await expectCartItem(cart, 'Fresh Milk', 99, '₹32', '₹3,168');
  await expect(cart.locator('.total')).toHaveText('Total₹3,168');
});

test('mobile EAN scan, typed pack, payment, QR exit and rejection on replay', async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFresh(page);
  await productCamera(page, '2000000000015');
  await button(page, 'Scan item').click();
  const modal = page.getByRole('dialog', { name: 'Basket review' });
  await expect(modal).toBeVisible({ timeout: 12000 });
  await expectCartItem(modal, 'Robusta Banana', 1, '₹48', '₹48');
  await button(modal, 'Close').click();
  await button(page, 'Enter barcode').click();
  await page.getByLabel('Barcode number').fill('2000000000022');
  await button(page, 'Add item').click();
  await expectCartItem(modal, 'Fresh Milk', 1, '₹32', '₹32');
  await page.reload();
  await page.getByRole('button', { name: /View cart \(2\)/ }).click();
  await expectCartItem(modal, 'Robusta Banana', 1, '₹48', '₹48');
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
  await openFresh(page);
  await button(page, 'Dairy').click();
  await expect(page.locator('.product')).toHaveCount(2);
  await page.getByLabel('Search products').fill('Milk');
  await button(page, 'Add Fresh Milk').click();
  await expect(page.locator('.total')).toHaveText('Total₹32');
  await page.getByRole('button', { name: /Change store/ }).click();
  await button(page, 'Scan store QR').click();
  page.once('dialog', (d) => d.accept());
  await page.getByLabel('Enter code').fill('DAILY');
  await button(page, 'Continue').click();
  await expect(page.getByText('Daily Mart', { exact: true })).toBeVisible();
  await expect(page.locator('.total')).toHaveText('Total₹0');
  await productCamera(page, '2000000000022');
  await button(page, 'Scan item').click();
  await expectCartItem(page.locator('.desktopCart'), 'Fresh Milk', 1, '₹30', '₹30');
  await expect(page.locator('.total')).toHaveText('Total₹30');
  await button(page, 'Clear cart').click();
  await button(page, 'Clear all items').click();
  await expect(button(page, 'Proceed to pay')).toBeDisabled();
});

test('manager updates a price and shopper must review the change', async ({ page, browser }) => {
  await openFresh(page);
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
  await expect(page.locator('.opblock')).toHaveCount(23);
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
  await page.getByRole('button', { name: /FreshMart/ }).click();
  await expect(page.getByRole('status')).toContainText('outside the store');
  await context.setGeolocation(inside);
  await page.getByRole('button', { name: /FreshMart/ }).click();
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
