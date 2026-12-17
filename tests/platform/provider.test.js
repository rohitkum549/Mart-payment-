import { strict as assert } from 'node:assert';
import { createHmac, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import request from 'supertest';
import { createPayments } from '../../server/payments.js';
import { fixture } from './fixture.js';

const code = 'KOL1';
const position = { latitude: 22.5726, longitude: 88.3639, accuracy: 5 };
const scan = '2000000000084';
const account = 'acc_merchant';

// Only replace network transport. Exercise production request formatting,
// response validation and HMAC verification against the PostgreSQL workflow.
async function checkout(t, { failSetup = false } = {}) {
  const webhookSecret = randomUUID();
  const orderId = 'order_' + randomUUID();
  const paymentId = 'pay_' + randomUUID();
  const refundId = 'rfnd_' + randomUUID();
  const calls = [];
  const remote = { captures: [], refunds: [], timeout: false };
  const payments = createPayments({
    keyId: 'rzp_test_' + randomUUID(),
    keySecret: randomUUID(),
    webhookSecret,
    async fetchImpl(url, { method, body }) {
      const path = new URL(url).pathname;
      const input = body && JSON.parse(body);
      calls.push({ path, method, input });
      if (method === 'POST' && path === '/v1/orders') {
        if (failSetup) return new Response(null, { status: 503 });
        return Response.json({ ...input, entity: 'order', id: orderId, status: 'created' });
      }
      if (method === 'GET' && path === '/v1/orders/' + orderId + '/payments')
        return Response.json({ entity: 'collection', items: remote.captures });
      if (method === 'POST' && path === '/v1/payments/' + paymentId + '/refund') {
        if (remote.timeout) throw new Error('Timeout after submission');
        return Response.json({
          ...input,
          entity: 'refund',
          id: refundId,
          payment_id: paymentId,
          currency: 'INR',
          status: 'pending',
        });
      }
      if (method === 'GET' && path === '/v1/payments/' + paymentId + '/refunds')
        return Response.json({ entity: 'collection', items: remote.refunds });
      throw Error('Unexpected provider request');
    },
  });
  const { app, register, owner } = await fixture(t, {
    demo: false,
    payments,
    routeAccounts: { [code]: account },
    allowRefunds: true,
  });
  const shopper = await register();
  const { body: visit } = await shopper.post('/api/visit').send({ code, position }).expect(200);
  const initialStock = visit.products.find((pack) => pack.barcode === scan).stock;
  const { body: cart } = await shopper
    .put('/api/cart')
    .send({ code, position, scan, version: visit.cart.version })
    .expect(200);
  const payload = {
    code,
    position,
    total: cart.total,
    version: cart.version,
    requestId: randomUUID(),
  };
  const start = () => shopper.post('/api/orders').send(payload);
  await start().expect(failSetup ? 502 : 200);
  const { body: order } = await start().expect(200);
  assert.equal(calls.length, 1, 'the same checkout must never create a second provider order');
  assert.deepEqual(calls[0].input, {
    amount: cart.total,
    currency: 'INR',
    receipt: order.id,
    partial_payment: false,
    transfers: [{ account, amount: cart.total, currency: 'INR' }],
  });
  const capture = {
    entity: 'payment',
    id: paymentId,
    order_id: orderId,
    method: 'upi',
    status: 'captured',
    captured: true,
    amount: cart.total,
    currency: 'INR',
    amount_refunded: 0,
  };
  const refund = {
    entity: 'refund',
    id: refundId,
    payment_id: paymentId,
    amount: cart.total,
    currency: 'INR',
    receipt: order.id,
    status: 'processed',
  };
  const path = '/api/orders/' + order.id;
  const read = async () => (await shopper.get(path).expect(200)).body;
  const act = (agent, action) =>
    agent.post(path + '/action').send({ action, reason: 'Goods returned at desk' });
  const event = (entity, secret = webhookSecret) => {
    const name = entity.entity === 'payment' ? 'payment.captured' : 'refund.processed';
    const body = JSON.stringify({ event: name, payload: { [entity.entity]: { entity } } }, null, 2);
    return request(app)
      .post('/api/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', createHmac('sha256', secret).update(body).digest('hex'))
      .send(body);
  };
  async function checkStock(delta) {
    const { rows } = await owner.query(
      'SELECT stock FROM mart_management.products WHERE code=$1 AND barcode=$2',
      [code, scan],
    );
    assert.equal(rows[0].stock, initialStock + delta);
  }
  return {
    register,
    shopper,
    order,
    remote,
    calls,
    path,
    read,
    act,
    event,
    capture,
    refund,
    checkStock,
  };
}

test('Razorpay authenticates the original bytes, binds the amount and deduplicates capture and refund', async (t) => {
  const { register, shopper, order, path, read, act, event, capture, refund, checkStock } =
    await checkout(t);
  const admin = await register('admin');
  assert.equal(order.status, 'pending');
  assert.equal(order.token, null);
  await shopper
    .post(path + '/simulate')
    .send({ position })
    .expect(404);
  await event(capture, 'wrong-secret').expect(400);
  await event({ ...capture, amount: capture.amount + 1 }).expect(409);
  await event({ ...capture, method: 'card' }).expect(200);
  assert.equal((await read()).status, 'pending');
  await event(capture).expect(200);
  const paid = await read();
  assert.equal(paid.status, 'paid');
  assert.ok(paid.token);
  await event(capture).expect(200);
  assert.equal((await read()).token, paid.token);
  await act(shopper, 'request').expect(200, { status: 'requested' });
  await act(admin, 'approve').expect(200, { status: 'processing' });
  await checkStock(-1);
  await Promise.all([event(refund).expect(200), event(refund).expect(200)]);
  await event(capture).expect(200);
  const refunded = await read();
  assert.equal(refunded.status, 'refunded');
  assert.equal(refunded.token, null);
  assert.equal(refunded.refundId, refund.id);
  await checkStock(0);
});

test('a late UPI capture after cancellation requires refund and never releases stock twice', async (t) => {
  const { register, shopper, order, read, act, event, capture, refund, checkStock } =
    await checkout(t);
  const admin = await register('admin');
  await act(shopper, 'cancel').expect(200, { status: 'cancelled' });
  await checkStock(0);
  await event(capture).expect(200);
  await event(capture).expect(200);
  const late = await read();
  assert.equal(late.status, 'requested');
  assert.equal(late.token, null);
  const { body } = await admin.get('/api/refunds').expect(200);
  assert.equal(body.find((item) => item.id === order.id).late, true);
  await act(admin, 'decline').expect(409);
  await act(admin, 'approve').expect(200, { status: 'processing' });
  await event(refund).expect(200);
  assert.equal((await read()).status, 'refunded');
  await checkStock(0);
});

test('unknown refund outcome stays on hold until a matching read, without resubmission', async (t) => {
  const { register, shopper, order, remote, calls, read, act, capture, refund, checkStock } =
    await checkout(t);
  const admin = await register('admin');
  remote.captures = [{ ...capture, captured: false }, capture];
  assert.equal((await read()).paymentId, capture.id);
  await act(shopper, 'request').expect(200);
  remote.timeout = true;
  await act(admin, 'approve').expect(200, { status: 'review' });
  await act(admin, 'approve').expect(409);
  remote.refunds = [{ ...refund, amount: refund.amount - 1 }];
  await act(admin, 'check').expect(200, { status: 'review' });
  await checkStock(-1);
  assert.equal((await read()).token, null);
  remote.refunds = [refund];
  await act(admin, 'check').expect(200, { status: 'refunded' });
  const submissions = calls.filter((call) => call.path.endsWith('/refund'));
  assert.equal(submissions.length, 1);
  assert.deepEqual(submissions[0].input, {
    amount: order.total,
    receipt: order.id,
    reverse_all: true,
  });
  await checkStock(0);
});

test('provider setup failure cancels the reservation and a retry preserves that result', async (t) => {
  const { order, checkStock } = await checkout(t, { failSetup: true });
  assert.equal(order.status, 'cancelled');
  assert.equal(order.providerOrderId, null);
  assert.equal(order.token, null);
  await checkStock(0);
});
