import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import { createApp } from '../server/app.js';
import { saveStaff, saveStore } from '../server/db.js';
import { createPayments } from '../server/payments.js';
import { stores } from '../server/seed.js';

const fresh = stores.find((store) => store.code === 'FRESH');
const here = { latitude: fresh.latitude, longitude: fresh.longitude, accuracy: 5 };
const far = { ...here, latitude: here.latitude + 1 };
const pack = {
  barcode: '0001234567895',
  name: 'Test pack',
  pack: '100 g',
  category: 'Snacks',
  price: 1250,
  active: true,
  image: null,
};

function setup(t, payments) {
  const app = createApp({
    dbPath: ':memory:',
    demo: !payments,
    payments,
    routeAccounts: { FRESH: 'acc_FreshTest' },
    secureCookies: false,
  });
  t.after(() => app.locals.db.close());
  if (payments) saveStore(app.locals.db, fresh);
  return app;
}

const session = async (agent) => (await agent.get('/api/session').expect(200)).body;

async function guest(app) {
  const agent = request.agent(app);
  const data = await session(agent);
  assert.equal(data.staff, null);
  assert.deepEqual(data.orders, []);
  return agent;
}

async function staff(app, username) {
  const agent = request.agent(app);
  await agent.post('/api/staff').send({ username, password: 'swiftcart' }).expect(200);
  assert.equal((await session(agent)).staff.username, username);
  return agent;
}

async function enter(agent, code = 'FRESH', position) {
  const { body } = await agent.post('/api/store').send({ code, position }).expect(200);
  assert.equal(body.store.code, code);
  assert.ok(Date.parse(body.expiresAt) > Date.now());
  return body;
}

function basket(store, product = store.products[0], quantity = 2) {
  const { barcode, price } = product;
  return { requestId: randomUUID(), code: store.code, items: [{ barcode, price, quantity }] };
}

async function rejected(req, status) {
  const { body } = await req.expect(status);
  assert.ok(typeof body.error === 'string' && body.error.length, 'Expected JSON error message');
}

test('entry and checkout enforce guest, location and the active branch', async (t) => {
  const app = setup(t);
  await rejected(request(app).post('/api/store').send({ code: 'FRESH' }), 401);
  const shopper = await guest(app);
  assert.equal((await session(shopper)).demo, true);
  const join = (position) => shopper.post('/api/store').send({ code: 'FRESH', position });
  await rejected(shopper.post('/api/store').send({ code: 'UNKNOWN' }), 404);
  await rejected(join({ ...here, latitude: 91 }), 400);
  await rejected(join({ ...here, accuracy: -1 }), 400);
  await rejected(join({ ...here, accuracy: fresh.radius + 1 }), 403);
  await rejected(join(far), 403);
  await rejected(shopper.post('/api/orders').send(basket(fresh)), 403);

  const { store } = await enter(shopper, 'FRESH', here);
  const order = basket(store);
  await rejected(shopper.post('/api/orders').send({ ...order, position: far }), 403);
  const daily = (await enter(shopper, 'DAILY')).store;
  assert.ok(
    daily.products.some((p) =>
      store.products.some((q) => p.barcode === q.barcode && p.price !== q.price),
    ),
  );
  await rejected(shopper.post('/api/orders').send(order), 403);
  assert.deepEqual((await session(shopper)).orders, []);
});

test('checkout rejects malformed quantities and untrusted or missing products', async (t) => {
  const shopper = await guest(setup(t));
  const { store } = await enter(shopper);
  const order = basket(store);
  const [line] = order.items;
  const submit = (items) => shopper.post('/api/orders').send({ ...order, items });
  for (const quantity of [0, -1, 1.5, '2', 100]) {
    await rejected(submit([{ ...line, quantity }]), 400);
  }
  await rejected(submit([]), 400);
  await rejected(submit([line, line]), 400);
  await rejected(submit([{ ...line, price: line.price + 1 }]), 409);
  await rejected(submit([{ ...line, barcode: pack.barcode }]), 409);
  assert.deepEqual((await session(shopper)).orders, []);
});

test('admin controls only their branch and cannot change previous orders', async (t) => {
  const app = setup(t);
  const shopper = await guest(app);
  const admin = await staff(app, 'admin');
  const path = '/api/products/' + pack.barcode;
  const edit = (updates) => admin.put(path).send({ ...pack, ...updates });
  await rejected(shopper.put(path).send(pack), 401);
  await rejected((await staff(app, 'exit')).put(path).send(pack), 403);
  await rejected(edit({ price: 0 }), 400);
  await edit({}).expect(200);
  const { store } = await enter(shopper);
  const product = store.products.find((p) => p.barcode === pack.barcode);
  assert.equal(product.price, pack.price);
  const other = (await enter(await guest(app), 'DAILY')).store;
  assert.ok(!other.products.some((p) => p.barcode === pack.barcode));

  const order = basket(store, product);
  const { body } = await shopper.post('/api/orders').send(order).expect(200);
  await edit({ price: 1200 }).expect(200);
  await rejected(shopper.post('/api/orders').send(order), 409);
  await rejected(shopper.post('/api/orders').send(basket(store, product)), 409);
  await edit({ active: false }).expect(200);
  await rejected(shopper.post('/api/orders').send(basket(store, product)), 409);
  assert.ok(!(await enter(shopper)).store.products.some((p) => p.barcode === pack.barcode));
  const original = (await shopper.get('/api/orders/' + body.id).expect(200)).body;
  assert.equal(original.total, 2500);
  assert.equal(original.items[0].price, 1250);
  await admin.delete('/api/staff').expect(200);
  assert.equal((await session(admin)).staff, null);
  await rejected(edit({}), 401);
});

test('a checkout retry produces one order and only the owner can read or pay it', async (t) => {
  const app = setup(t);
  const shopper = await guest(app);
  const other = await guest(app);
  const { store } = await enter(shopper);
  const attempt = basket(store);
  attempt.items.push(...basket(store, store.products[1], 3).items);
  const submit = () => shopper.post('/api/orders').send(attempt).expect(200);
  const [{ body: order }, { body: retry }] = await Promise.all([submit(), submit()]);
  assert.equal(retry.id, order.id);
  assert.equal(order.status, 'pending');
  assert.ok(!order.token);
  assert.equal(order.total, 2 * store.products[0].price + 3 * store.products[1].price);
  assert.equal((await session(shopper)).orders.length, 1);
  await rejected(
    shopper.post('/api/orders').send({ ...attempt, items: attempt.items.slice(1) }),
    409,
  );
  const url = '/api/orders/' + order.id;
  await rejected(other.get(url), 404);
  await rejected(other.post(url + '/simulate').send({}), 404);
  assert.deepEqual((await session(other)).orders, []);
  const paid = (
    await shopper
      .post(url + '/simulate')
      .send({})
      .expect(200)
  ).body;
  assert.equal(paid.status, 'paid');
  assert.ok(paid.demo && paid.paidAt && paid.paymentId && paid.token);
  assert.equal((await session(shopper)).orders[0].token, paid.token);
  await rejected(request(app).post('/api/webhooks/razorpay').send({}), 404);
});

test('exit requires a paid token, correct role and branch, and succeeds exactly once', async (t) => {
  const app = setup(t);
  const shopper = await guest(app);
  const { store } = await enter(shopper);
  const { body } = await shopper.post('/api/orders').send(basket(store)).expect(200);
  const path = '/api/orders/' + body.id;
  const exit = await staff(app, 'exit');
  const inspect = (agent, token, confirm = false) =>
    agent.post('/api/exit').send({ token, confirm });
  await rejected(inspect(exit, '0'.repeat(24)), 404);
  const { token } = (
    await shopper
      .post(path + '/simulate')
      .send({})
      .expect(200)
  ).body;
  await rejected(inspect(shopper, token), 401);
  await rejected(inspect(await staff(app, 'admin'), token), 403);
  await rejected(inspect(await staff(app, 'exit2'), token), 404);
  const receipt = (await inspect(exit, token).expect(200)).body;
  assert.equal(receipt.status, 'paid');
  assert.deepEqual(receipt.items, body.items);
  assert.equal((await shopper.get(path).expect(200)).body.status, 'paid');
  const otherGate = await staff(app, 'exit');
  const attempts = await Promise.all([inspect(exit, token, true), inspect(otherGate, token, true)]);
  assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409]);
  assert.equal(attempts.find((r) => r.status === 200).body.status, 'exited');
  const replayed = await shopper
    .post(path + '/simulate')
    .send({})
    .expect(200);
  assert.equal(replayed.body.status, 'exited');
  await rejected(inspect(exit, token), 409);
  const final = (await shopper.get(path).expect(200)).body;
  assert.equal(final.status, 'exited');
  assert.ok(final.exitedAt);
});

test('an expired visit requires fresh store entry', async (t) => {
  const shopper = await guest(setup(t));
  const { store, expiresAt } = await enter(shopper);
  t.mock.method(Date, 'now', () => Date.parse(expiresAt) + 1000);
  await rejected(shopper.post('/api/orders').send(basket(store)), 403);
  await enter(shopper);
  await shopper.post('/api/orders').send(basket(store)).expect(200);
});

test('failed staff logins are denied and throttled', async (t) => {
  const app = setup(t);
  const login = () =>
    request(app).post('/api/staff').send({ username: 'admin', password: 'wrong' });
  for (let i = 0; i < 10; i++) await rejected(login(), 401);
  await rejected(login(), 429);
});

// Keep the real payment adapter and signature verification, replacing only HTTPS.
async function merchantOrder(t) {
  const webhookSecret = randomUUID();
  const captures = [];
  const creations = [];
  const payments = createPayments({
    keyId: 'rzp_test_fixture',
    keySecret: randomUUID(),
    webhookSecret,
    async fetchImpl(url, options) {
      if (url === 'https://api.razorpay.com/v1/orders') {
        const input = JSON.parse(options.body);
        creations.push(input);
        return Response.json({ ...input, entity: 'order', id: 'order_test', status: 'created' });
      }
      assert.equal(url, 'https://api.razorpay.com/v1/orders/order_test/payments');
      return Response.json({ entity: 'collection', count: captures.length, items: captures });
    },
  });
  const app = setup(t, payments);
  const shopper = await guest(app);
  assert.equal((await session(shopper)).demo, false);
  await rejected(shopper.post('/api/store').send({ code: fresh.code, position: here }), 401);
  await shopper
    .post('/api/shopper')
    .send({ action: 'register', username: 'buyer', password: randomUUID() })
    .expect(200);
  await rejected(shopper.post('/api/store').send({ code: fresh.code }), 403);
  const { store } = await enter(shopper, fresh.code, here);
  const order = basket(store);
  await rejected(shopper.post('/api/orders').send(order), 403);
  const submit = () =>
    shopper
      .post('/api/orders')
      .send({ ...order, position: here })
      .expect(200);
  const { body } = await submit();
  assert.equal((await submit()).body.id, body.id);
  await rejected(shopper.post('/api/orders').send({ ...order, position: far }), 403);
  assert.equal(creations.length, 1);
  assert.deepEqual(creations[0].transfers, [
    { account: 'acc_FreshTest', amount: body.total, currency: 'INR' },
  ]);
  assert.equal(creations[0].amount, body.total);
  assert.equal(creations[0].receipt, body.id);
  assert.equal(body.status, 'pending');
  assert.equal(body.providerOrderId, 'order_test');
  assert.equal(body.keyId, 'rzp_test_fixture');
  const path = '/api/orders/' + body.id;
  await rejected(shopper.post(path + '/simulate').send({}), 404);
  const read = async () => (await shopper.get(path).expect(200)).body;
  const entity = {
    entity: 'payment',
    id: 'pay_test',
    order_id: body.providerOrderId,
    status: 'captured',
    captured: true,
    amount: body.total,
    currency: 'INR',
    method: 'upi',
  };
  function webhook(payment, secret = webhookSecret) {
    // Whitespace matters. Re-serializing the parsed JSON would invalidate this signature.
    const event = { event: 'payment.captured', payload: { payment: { entity: payment } } };
    const raw = JSON.stringify(event, null, 2);
    const signature = createHmac('sha256', secret).update(raw).digest('hex');
    return request(app)
      .post('/api/webhooks/razorpay')
      .type('json')
      .set('X-Razorpay-Signature', signature)
      .send(raw);
  }
  return { captures, read, entity, webhook };
}

test('only a correctly signed, matching capture issues a bill and replays retain the same token', async (t) => {
  const { read, entity, webhook } = await merchantOrder(t);
  await rejected(webhook(entity, 'wrong-secret'), 400);
  await rejected(webhook({ ...entity, order_id: 'order_wrong' }), 404);
  await rejected(webhook({ ...entity, amount: entity.amount + 1 }), 409);
  await webhook({ ...entity, status: 'authorized', captured: false }).expect(200);
  const pending = await read();
  assert.equal(pending.status, 'pending');
  assert.ok(!pending.token);
  await webhook(entity).expect(200);
  const paid = await read();
  assert.equal(paid.status, 'paid');
  assert.equal(paid.paymentId, entity.id);
  assert.ok(paid.token);
  await webhook(entity).expect(200);
  assert.equal((await read()).token, paid.token);
});

test('provider lookup recovers a missed webhook without issuing a second bill', async (t) => {
  const { captures, read, entity, webhook } = await merchantOrder(t);
  captures.push({ ...entity, currency: 'USD' });
  assert.equal((await read()).status, 'pending');
  captures.push(entity);
  const paid = await read();
  assert.equal(paid.status, 'paid');
  assert.ok(paid.token);
  await webhook(entity).expect(200);
  assert.equal((await read()).token, paid.token);
});

test('merchant mode has no demo staff and credential changes revoke active sessions', async (t) => {
  const app = setup(t, { keyId: 'rzp_test_fixture' });
  const agent = request.agent(app);
  const username = 'attendant';
  const password = randomUUID();
  const login = () => agent.post('/api/staff').send({ username, password });
  await rejected(agent.post('/api/staff').send({ username: 'admin', password: 'swiftcart' }), 401);
  saveStaff(app.locals.db, fresh.code, username, 'exit', password);
  await login().expect(200);
  assert.equal((await session(agent)).staff.role, 'exit');
  saveStaff(app.locals.db, fresh.code, username, 'exit', randomUUID());
  assert.equal((await session(agent)).staff, null);
  await rejected(login(), 401);
});
