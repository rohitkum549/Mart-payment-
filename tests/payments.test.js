import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createPayments } from '../server/payments.js';

// Only local synthetic fixtures. Unexpected calls never leave the test process.
const keys = {
  keyId: 'rzp_test_example',
  keySecret: 'test-api',
  webhookSecret: 'test-hook',
  fetchImpl: async () => {
    throw new Error('Unexpected request');
  },
};
const checkout = {
  id: '7afdd0ad-8824-4164-86c5-ae815e11fbfb',
  total: 12550,
  account: 'acc_FreshTest',
};
const order = {
  entity: 'order',
  id: 'order_42',
  amount: checkout.total,
  currency: 'INR',
  receipt: checkout.id,
  status: 'created',
  amount_paid: 0,
};
const captured = {
  entity: 'payment',
  id: 'pay_42',
  order_id: order.id,
  amount: order.amount,
  currency: 'INR',
  method: 'upi',
  status: 'captured',
  captured: true,
  amount_refunded: 0,
  refund_status: null,
};

function fixture(response) {
  const calls = [];
  const payments = createPayments({
    ...keys,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return Response.json(response);
    },
  });
  return { payments, calls };
}

function webhook(payment, event = 'payment.captured') {
  const data = { event, payload: { payment: { entity: payment } } };
  const body = Buffer.from(JSON.stringify(data, null, 2));
  const signature = createHmac('sha256', keys.webhookSecret).update(body).digest('hex');
  return [body, signature];
}

test('provider mode fails closed on incomplete credentials', () => {
  for (const key of ['keyId', 'keySecret', 'webhookSecret']) {
    assert.throws(() => createPayments({ ...keys, [key]: '' }), /Configure/);
  }
});

test('create a server-priced INR order with no partial payments', async () => {
  const { payments, calls } = fixture(order);
  assert.equal(payments.keyId, keys.keyId);
  assert.equal(await payments.createOrder(checkout), order.id);
  assert.equal(calls.length, 1);
  const [{ url, options }] = calls;
  assert.equal(url, 'https://api.razorpay.com/v1/orders');
  assert.equal(options.method, 'POST');
  assert.equal(options.redirect, 'error');
  assert.equal(
    options.headers.Authorization,
    'Basic ' + Buffer.from(keys.keyId + ':' + keys.keySecret).toString('base64'),
  );
  assert.deepEqual(JSON.parse(options.body), {
    amount: checkout.total,
    currency: 'INR',
    receipt: checkout.id,
    partial_payment: false,
    transfers: [{ account: checkout.account, amount: checkout.total, currency: 'INR' }],
  });
});

test('reject mismatched provider orders and invalid local amounts', async () => {
  const { payments, calls } = fixture(order);
  for (const total of [0, -1, 1.5, '12550', NaN]) {
    await assert.rejects(payments.createOrder({ ...checkout, total }), /Invalid payment order/);
  }
  assert.equal(calls.length, 0);
  for (const mismatch of [
    { id: null },
    { currency: 'USD' },
    { amount: 100 },
    { receipt: 'other' },
    { status: 'paid' },
  ]) {
    await assert.rejects(
      fixture({ ...order, ...mismatch }).payments.createOrder(checkout),
      /Unexpected payment order/,
    );
  }
});

test('provider failures are not exposed or converted to paid orders', async () => {
  const payments = createPayments({
    ...keys,
    fetchImpl: async () => new Response('upstream private message', { status: 503 }),
  });
  await assert.rejects(payments.createOrder(checkout), {
    message: 'Payment provider unavailable. Check the order status and retry.',
  });
  await assert.rejects(payments.findCapture(order.id, order.amount), /provider unavailable/);
  await assert.rejects(fixture({}).payments.findCapture(order.id, order.amount), /Unexpected/);
});

test('polling finds the correct capture among failed and unrelated attempts', async () => {
  const items = [
    { ...captured, status: 'failed', captured: false },
    { ...captured, order_id: 'order_wrong', id: 'pay_wrong' },
    { ...captured, amount: 50, id: 'pay_wrong' },
  ];
  const { payments, calls } = fixture({ entity: 'collection', items });
  assert.equal(await payments.findCapture(order.id, order.amount), null);
  assert.equal(calls[0].url, 'https://api.razorpay.com/v1/orders/order_42/payments');
  assert.equal(calls[0].options.method, 'GET');
  items.push(captured);
  assert.equal(await payments.findCapture(order.id, order.amount), captured.id);
});

test('webhooks require a SHA256 signature over the exact request bytes', () => {
  const { verifyWebhook } = createPayments(keys);
  const [body, signature] = webhook(captured);
  assert.deepEqual(verifyWebhook(body, signature), {
    paymentId: captured.id,
    providerOrderId: order.id,
    total: checkout.total,
  });
  assert.equal(verifyWebhook(...webhook(captured, 'payment.authorized')), null);
  assert.throws(
    () => verifyWebhook(Buffer.from(JSON.stringify(JSON.parse(body))), signature),
    /signature/,
  );
  for (const invalid of [null, '', 'a'.repeat(64), 'g'.repeat(64), signature + 'x']) {
    assert.throws(() => verifyWebhook(body, invalid), /signature/);
  }
});

test('polling and validly signed events both fail closed on ineligible payments', async () => {
  for (const mismatch of [
    { captured: false },
    { method: 'card' },
    { currency: 'USD' },
    { status: 'authorized' },
    { amount_refunded: 1 },
    { refund_status: 'partial' },
    { id: '' },
    { entity: 'order' },
    { amount: 0 },
    { amount: String(order.amount) },
    { order_id: null },
  ]) {
    const bad = { ...captured, ...mismatch };
    const { payments } = fixture({ entity: 'collection', items: [bad] });
    assert.equal(await payments.findCapture(order.id, order.amount), null);
    assert.equal(payments.verifyWebhook(...webhook(bad)), null);
  }
});
