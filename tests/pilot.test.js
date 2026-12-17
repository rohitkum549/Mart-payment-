import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../server/app.js';
import { saveStore, saveStaff } from '../server/db.js';
import { stores } from '../server/seed.js';
import { deploymentConfig, verifyMerchant } from '../server/merchant.js';
import { createPayments } from '../server/payments.js';
import { reviewPayments } from '../server/worker.js';

const keys = { keyId: 'rzp_test_local', keySecret: 'test-secret', webhookSecret: 'hook-secret' };
const routes = { FRESH: 'acc_Mart' };
const env = {
  SWIFTCART_STAGE: 'sandbox',
  SWIFTCART_MODE: 'razorpay',
  SWIFTCART_DB: 'pilot.sqlite',
  SWIFTCART_ROUTE_ACCOUNTS: JSON.stringify(routes),
  RAZORPAY_KEY_ID: keys.keyId,
  RAZORPAY_KEY_SECRET: keys.keySecret,
  RAZORPAY_WEBHOOK_SECRET: keys.webhookSecret,
};
test('deployment blocks demo, wrong key mode, absent mappings, reused secrets and temporary storage', () => {
  assert.equal(deploymentConfig(env).demo, false);
  for (const change of [
    { NODE_ENV: 'production', SWIFTCART_STAGE: 'local' },
    { SWIFTCART_MODE: 'demo' },
    { SWIFTCART_STAGE: 'production' },
    { SWIFTCART_DB: ':memory:' },
    { SWIFTCART_ROUTE_ACCOUNTS: '{}' },
    { RAZORPAY_KEY_ID: 'rzp_live_other' },
    { RAZORPAY_WEBHOOK_SECRET: keys.keySecret },
  ])
    assert.throws(() => deploymentConfig({ ...env, ...change }));
});

test('merchant preflight reads orders and linked accounts only and refuses held or mismatched destinations', async () => {
  const account = { id: routes.FRESH, type: 'route', hold_funds: false, status: 'activated' };
  let response = account;
  const methods = [];
  const payments = createPayments({
    ...keys,
    fetchImpl: async (url, opts) => {
      methods.push([opts.method, url]);
      return Response.json(
        url.endsWith('?count=1') ? { entity: 'collection', count: 0, items: [] } : response,
      );
    },
  });
  assert.deepEqual(await verifyMerchant(payments, routes), {
    mode: 'test',
    orderRead: true,
    verifiedAccounts: 1,
    branches: 1,
  });
  assert.deepEqual(methods, [
    ['GET', 'https://api.razorpay.com/v1/orders?count=1'],
    ['GET', 'https://api.razorpay.com/v2/accounts/acc_Mart'],
  ]);
  for (const change of [
    { status: 'created' },
    { id: 'acc_Wrong' },
    { hold_funds: true },
    { type: 'partner' },
  ]) {
    response = { ...account, ...change };
    await assert.rejects(verifyMerchant(payments, routes), /eligibility/);
  }
});

async function merchant(t) {
  const calls = [];
  let receipt;
  let processed = false;
  const provider = createPayments({
    ...keys,
    fetchImpl: async (url, opts) => {
      const path = new URL(url).pathname;
      calls.push(opts.method + ' ' + path);
      if (path === '/v1/orders') {
        receipt = JSON.parse(opts.body).receipt;
        return Response.json({
          id: 'order_01',
          entity: 'order',
          amount: 3200,
          currency: 'INR',
          status: 'created',
          receipt,
        });
      }
      if (path === '/v1/orders/order_01/payments')
        return Response.json({
          entity: 'collection',
          items: [
            {
              entity: 'payment',
              id: 'pay_01',
              order_id: 'order_01',
              status: 'captured',
              captured: true,
              amount: 3200,
              currency: 'INR',
              method: 'upi',
            },
          ],
        });
      if (path === '/v1/payments/pay_01/transfers')
        return Response.json({
          entity: 'collection',
          count: 1,
          items: [
            {
              id: 'trf_01',
              entity: 'transfer',
              recipient: routes.FRESH,
              source: 'pay_01',
              amount: 3200,
              currency: 'INR',
              status: processed ? 'reversed' : 'processed',
              settlement_status: 'settled',
              amount_reversed: processed ? 3200 : 0,
            },
          ],
        });
      if (path === '/v1/payments/pay_01/refund') return Response.json(refund('pending'));
      if (path === '/v1/payments/pay_01/refunds')
        return Response.json({
          entity: 'collection',
          items: [refund(processed ? 'processed' : 'pending')],
        });
      throw Error('Unexpected provider path');
    },
  });
  const refund = (status) => ({
    entity: 'refund',
    id: 'rfnd_01',
    payment_id: 'pay_01',
    status,
    amount: 3200,
    currency: 'INR',
    receipt,
  });
  const app = createApp({
    dbPath: ':memory:',
    demo: false,
    secureCookies: false,
    payments: provider,
    routeAccounts: routes,
    allowRefunds: true,
  });
  const db = app.locals.db;
  t.after(() => db.close());
  const [store] = stores;
  saveStore(db, store);
  saveStaff(db, 'FRESH', 'lead', 'admin', 'manager-secret');
  const manager = request.agent(app);
  await manager
    .post('/api/staff')
    .send({ username: 'lead', password: 'manager-secret' })
    .expect(200);
  const user = request.agent(app);
  const position = { latitude: store.latitude, longitude: store.longitude, accuracy: 5 };
  await user.get('/api/session');
  await user
    .post('/api/shopper')
    .send({ username: 'buyer', action: 'register', password: randomUUID() })
    .expect(200);
  await user.post('/api/store').send({ code: 'FRESH', position }).expect(200);
  const {
    body: { id },
  } = await user
    .post('/api/orders')
    .send({
      code: 'FRESH',
      items: [{ barcode: store.products[1].barcode, quantity: 1, price: 3200 }],
      requestId: randomUUID(),
      position,
    })
    .expect(200);
  const url = '/api/orders/' + id;
  const bill = async () => (await user.get(url).expect(200)).body;
  const review = () => reviewPayments(db, provider, { refunds: true });
  const act = (action) =>
    (['request', 'cancel'].includes(action) ? user : manager)
      .post(url + '/action')
      .send({ action, reason: 'Wrong size' });
  const hook = (data = {}, valid = true) => {
    const body = JSON.stringify({
      event: 'refund.processed',
      payload: { refund: { entity: { ...refund('processed'), ...data } } },
    });
    const signature = createHmac('sha256', valid ? keys.webhookSecret : 'bad')
      .update(body)
      .digest('hex');
    return request(app)
      .post('/api/webhooks/razorpay')
      .type('application/json')
      .set('X-Razorpay-Signature', signature)
      .send(body);
  };
  const events = () =>
    db
      .prepare('SELECT kind FROM pos_events ORDER BY cursor')
      .all()
      .map((e) => e.kind);
  return { calls, bill, review, act, hook, events, complete: () => (processed = true) };
}

test('worker recovers a missing webhook, checks a pending return and detects transfer reversal using only reads', async (t) => {
  const { review, calls, bill, act, complete, events } = await merchant(t);
  assert.deepEqual((await review()).counts, { captured: 1, transfer_settled: 1 });
  assert.ok((await bill()).token);
  await act('request').expect(200);
  await act('approve').expect(200, { status: 'processing' });
  complete();
  assert.deepEqual((await review()).counts, { refunded: 1, transfer_reversed: 1 });
  await review();
  assert.equal((await bill()).status, 'refunded');
  assert.deepEqual(events(), ['sale', 'return']);
  assert.deepEqual(
    calls.filter((s) => s.startsWith('POST')),
    ['POST /v1/orders', 'POST /v1/payments/pay_01/refund'],
  );
});

test('signed refund callback is replay safe, including capture after cancellation', async (t) => {
  const { review, bill, hook, events, act } = await merchant(t);
  await act('cancel').expect(200);
  await review();
  assert.equal((await bill()).status, 'requested');
  assert.equal((await bill()).token, null);
  await act('approve').expect(200);
  await hook({}, false).expect(400);
  assert.equal((await bill()).status, 'processing');
  await hook().expect(200);
  await hook().expect(200);
  assert.equal((await bill()).status, 'refunded');
  assert.deepEqual(events(), []);
});

test('unmatched external refund freezes exit and leaves physical counts for manual review', async (t) => {
  const { review, bill, hook, events, act } = await merchant(t);
  await review();
  await hook({ payment_id: 'pay_other' }).expect(409);
  assert.ok((await bill()).token);
  await hook({ amount: 1100, receipt: 'external' }).expect(200);
  await hook({ amount: 1100, receipt: 'external' }).expect(200);
  assert.equal((await bill()).status, 'review');
  assert.equal((await bill()).token, null);
  await act('check').expect(409);
  assert.equal((await review()).counts.external_refunds, 1);
  assert.deepEqual(events(), ['sale']);
});
