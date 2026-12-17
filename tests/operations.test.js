import { history } from '../server/orders.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { reconcile } from '../server/settlements.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../server/app.js';
import { saveStaff, saveStore } from '../server/db.js';
import { stores } from '../server/seed.js';
import { createPayments } from '../server/payments.js';

function setup(t, options = {}) {
  const app = createApp({ dbPath: ':memory:', secureCookies: false, ...options });
  t.after(() => app.locals.db.close());
  return app;
}
async function login(app, username = 'admin', password = 'swiftcart', platform = false) {
  const a = request.agent(app);
  await a.post('/api/staff').send({ username, password, platform }).expect(200);
  return a;
}
const operator = (app) => login(app, 'operator', 'swiftcart', true);
const pack = '2000000000022';
function order(code = 'FRESH', price = 3200) {
  return { code, items: [{ barcode: pack, quantity: 1, price }], requestId: randomUUID() };
}
async function customer(app) {
  const a = request.agent(app);
  await a.get('/api/session').expect(200);
  await a.post('/api/store').send({ code: 'FRESH' }).expect(200);
  return a;
}
const postOrder = async (a, b = order()) => (await a.post('/api/orders').send(b).expect(200)).body;
const action = (a, id, action, reason = 'Wrong pack') =>
  a.post('/api/orders/' + id + '/action').send({ action, reason });
const pay = (a, id) => a.post('/api/orders/' + id + '/simulate').send({});
const details = {
  name: 'Corner Mart',
  address: 'Test Street',
  code: 'CORNER',
  radius: 80,
  latitude: 12,
  longitude: 77,
  username: 'owner',
  password: 'test-secret-long',
  email: 'owner@example.org',
};

test('US1 and US2 • platform approval is atomic and private, suspension gates entry and checkout', async (t) => {
  const app = setup(t);
  const a = await customer(app);
  const branch = await login(app);
  await a.get('/api/platform').expect(401);
  await branch.get('/api/platform').expect(403);
  const ops = await operator(app);
  const apply = (data) => a.post('/api/applications').send(data);
  await apply({ ...details, radius: 0 }).expect(400);
  const {
    body: { id },
  } = await apply(details).expect(201);
  const receipt = '/api/applications/' + id;
  await branch.put(receipt).send({ decision: 'approve' }).expect(403);
  const queued = (await ops.get('/api/platform').expect(200)).body;
  assert.equal(queued.applications[0].code, 'CORNER');
  assert.doesNotMatch(JSON.stringify(queued), /password|salt|hash|secret/);
  assert.ok(!queued.branches.some((b) => b.code === 'CORNER'));
  await ops.put(receipt).send({ decision: 'approve' }).expect(200);
  await ops.put(receipt).send({ decision: 'approve' }).expect(409);
  assert.equal((await a.get(receipt)).body.status, 'approved');
  const manager = await login(app, details.username, details.password);
  await manager
    .post('/api/attendants')
    .send({ username: 'admin', password: details.password })
    .expect(409);
  await manager
    .post('/api/attendants')
    .send({ username: 'door', password: details.password })
    .expect(201);
  const guard = await login(app, 'door', details.password);
  assert.equal((await guard.get('/api/session')).body.staff.store.code, 'CORNER');
  await guard.get('/api/refunds').expect(403);
  const { body: second } = await apply({ ...details, code: 'OTHER', username: 'owner2' }).expect(
    201,
  );
  await ops
    .put('/api/applications/' + second.id)
    .send({ decision: 'reject', reason: 'Address needs review' })
    .expect(200);
  assert.equal((await a.get('/api/applications/' + second.id)).body.status, 'rejected');
  await ops.put('/api/branches/FRESH').send({ suspended: true, bps: 0 }).expect(200);
  await a.post('/api/store').send({ code: 'FRESH' }).expect(403);
  await a.post('/api/orders').send(order()).expect(403);
  assert.ok(!(await a.get('/api/session')).body.stores.some((s) => s.code === 'FRESH'));
  await ops.put('/api/branches/FRESH').send({ suspended: false, bps: 0 }).expect(200);
  assert.ok((await ops.get('/api/platform')).body.activity.length >= 4);
});

test('US3 • commission snapshots survive edits and settlement math balances', async (t) => {
  const app = setup(t),
    ops = await operator(app),
    staff = await login(app),
    a = await customer(app);
  const rate = (bps) => ops.put('/api/branches/FRESH').send({ suspended: false, bps });
  await rate(-1).expect(400);
  await rate(250).expect(200);
  const input = order();
  input.items.push({ barcode: '2000000000015', price: 4000, offerCode: 'SAVE8', quantity: 1 });
  const o = await postOrder(a, input);
  await rate(0).expect(200);
  await pay(a, o.id).expect(200);
  const [r] = (await staff.get('/api/settlements').expect(200)).body;
  assert.deepEqual([r.total, r.commission, r.martAmount, r.bps], [7200, 180, 7020, 250]);
  assert.equal(
    (await ops.get('/api/platform')).body.branches.find((b) => b.code === 'FRESH').commission,
    180,
  );
});

test('US4 and US5 • request freezes exit, branch ownership, denial, full refund and stock conservation', async (t) => {
  const app = setup(t),
    staff = await login(app),
    other = await login(app, 'admin2'),
    guard = await login(app, 'exit');
  const a = await customer(app),
    b = await customer(app);
  const stock = async () =>
    (await staff.get('/api/session')).body.staff.store.products.find((p) => p.barcode === pack)
      .stock;
  const original = await stock();
  const adjust = () =>
    staff.put('/api/stock/' + pack).send({ expected: original, units: 1, reason: 'Opening count' });
  await adjust().expect(200);
  await adjust().expect(409);
  const basket = order(),
    o = await postOrder(a, basket);
  assert.equal((await postOrder(a, basket)).id, o.id);
  assert.equal(await stock(), 0);
  await b.post('/api/orders').send(order()).expect(409);
  await action(b, o.id, 'cancel').expect(404);
  await action(a, o.id, 'cancel').expect(200);
  await action(a, o.id, 'cancel').expect(409);
  await pay(a, o.id).expect(409);
  assert.equal(await stock(), 1);
  const next = await postOrder(a);
  const paid = (await pay(a, next.id).expect(200)).body;
  const exit = () => guard.post('/api/exit').send({ token: paid.token, confirm: true });
  await action(a, next.id, 'request').expect(200);
  await exit().expect(409);
  await action(other, next.id, 'approve').expect(404);
  await action(staff, next.id, 'decline').expect(200);
  await exit().expect(200);
  await action(a, next.id, 'request').expect(409);
  await staff
    .put('/api/stock/' + pack)
    .send({ expected: 0, units: 1, reason: 'Restocked' })
    .expect(200);
  const last = await postOrder(a);
  await pay(a, last.id).expect(200);
  await action(a, last.id, 'request').expect(200);
  await action(staff, last.id, 'approve').expect(200);
  await action(staff, last.id, 'approve').expect(409);
  assert.equal(await stock(), 1);
  const returned = (await a.get('/api/orders/' + last.id)).body;
  assert.equal(returned.status, 'refunded');
  assert.ok(!returned.token);
});

test('US5 • racing for last stock and expiring a hold never oversell or double restore', async (t) => {
  const app = setup(t),
    staff = await login(app),
    a = await customer(app),
    b = await customer(app);
  const count = async () =>
    (await staff.get('/api/session')).body.staff.store.products.find((p) => p.barcode === pack)
      .stock;
  await staff
    .put('/api/stock/' + pack)
    .send({ expected: await count(), units: 1, reason: 'Counting' })
    .expect(200);
  const results = await Promise.all([a, b].map((c) => c.post('/api/orders').send(order())));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 16 * 60 * 1000);
  assert.equal(await count(), 1);
  assert.equal(await count(), 1);
});
test('US6 • recovery rotates the key, revokes sessions and preserves shopper history', async (t) => {
  const app = setup(t),
    a = await customer(app),
    b = await customer(app);
  const cred = { username: 'buyer', password: randomUUID() };
  const auth = (a, action, credentials) => a.post('/api/shopper').send({ action, ...credentials });
  await auth(a, 'register', cred).expect(200);
  await auth(b, 'login', cred).expect(200);
  await a.post('/api/store').send({ code: 'FRESH' }).expect(200);
  const original = await postOrder(a);
  const {
    body: { key },
  } = await a.post('/api/recovery').send({ action: 'issue', password: cred.password }).expect(200);
  assert.ok(key.length >= 32);
  const password = randomUUID();
  const reset = (key) =>
    request(app)
      .post('/api/recovery')
      .send({ action: 'reset', username: cred.username, password, key });
  await reset('incorrect').expect(401);
  await reset(key).expect(200);
  await reset(key).expect(401);
  for (const agent of [a, b]) await agent.get('/api/orders/' + original.id).expect(401);
  const c = await customer(app);
  await auth(c, 'login', cred).expect(401);
  await auth(c, 'login', { ...cred, password }).expect(200);
  await c.get('/api/orders/' + original.id).expect(200);
});

test('US3–5 • net transfer, late capture and ambiguous refund reconcile without resubmitting', async (t) => {
  let sent,
    receipt,
    refundPosts = 0,
    refundAmount = 3100;
  const account = 'acc_Test';
  const provider = createPayments({
    keyId: 'rzp_test_provider',
    keySecret: 'fixture',
    webhookSecret: 'fixture',
    async fetchImpl(url, opts) {
      const path = new URL(url).pathname;
      switch (path) {
        case '/v1/orders':
          sent = JSON.parse(opts.body);
          return Response.json({ ...sent, entity: 'order', id: 'order_Test', status: 'created' });
        case '/v1/orders/order_Test/payments':
          return Response.json({
            entity: 'collection',
            items: [
              {
                entity: 'payment',
                id: 'pay_Test',
                order_id: 'order_Test',
                amount: 3200,
                currency: 'INR',
                method: 'upi',
                status: 'captured',
                captured: true,
              },
            ],
          });
        case '/v1/payments/pay_Test/transfers':
          return Response.json({
            entity: 'collection',
            count: 1,
            items: [
              {
                entity: 'transfer',
                id: 'trf_Test',
                source: 'pay_Test',
                recipient: account,
                amount: 3120,
                currency: 'INR',
                amount_reversed: 0,
                status: 'processed',
                settlement_status: 'settled',
              },
            ],
          });
        case '/v1/payments/pay_Test/refund':
          refundPosts++;
          receipt = JSON.parse(opts.body);
          throw Error('Response lost after submission');
        case '/v1/payments/pay_Test/refunds':
          return Response.json({
            entity: 'collection',
            items: [
              {
                entity: 'refund',
                id: 'rfnd_Test',
                payment_id: 'pay_Test',
                receipt: receipt.receipt,
                amount: refundAmount,
                currency: 'INR',
                status: 'processed',
              },
            ],
          });
        default:
          throw Error('Unexpected provider request');
      }
    },
  });
  const app = setup(t, {
    demo: false,
    allowRefunds: true,
    payments: provider,
    routeAccounts: { FRESH: account },
  });
  const db = app.locals.db;
  const fresh = stores[0];
  saveStore(db, fresh);
  saveStaff(db, 'FRESH', 'manager', 'admin', 'swiftcart');
  db.prepare('INSERT INTO policies VALUES(?,?,?)').run('FRESH', 0, 250);
  const manager = await login(app, 'manager');
  const a = request.agent(app);
  const position = { latitude: fresh.latitude, longitude: fresh.longitude, accuracy: 5 };
  await a.get('/api/session').expect(200);
  await a
    .post('/api/shopper')
    .send({ action: 'register', username: 'buyer', password: randomUUID() })
    .expect(200);
  await a.post('/api/store').send({ code: 'FRESH', position }).expect(200);
  const stock = () =>
    db.prepare("SELECT units FROM stock WHERE code='FRESH' AND barcode=?").get(pack).units;
  const opening = stock();
  const { id } = await postOrder(a, { ...order(), position });
  assert.equal(stock(), opening - 1);
  assert.equal(sent.amount, 3200);
  assert.deepEqual(sent.transfers, [{ account, amount: 3120, currency: 'INR' }]);
  await action(a, id, 'cancel').expect(200);
  const late = (await a.get('/api/orders/' + id).expect(200)).body;
  assert.equal(late.status, 'requested');
  assert.equal(late.token, null);
  assert.equal(stock(), opening);
  assert.deepEqual(await reconcile(db, provider), [{ id, status: 'settled' }]);
  await action(manager, id, 'decline').expect(409);
  await action(manager, id, 'approve').expect(200, { status: 'review' });
  assert.deepEqual(receipt, { amount: 3200, receipt: id, reverse_all: true });
  await action(manager, id, 'approve').expect(409);
  await action(manager, id, 'check').expect(200, { status: 'review' });
  refundAmount = 3200;
  await action(manager, id, 'check').expect(200, { status: 'refunded' });
  await action(manager, id, 'check').expect(409);
  assert.equal(refundPosts, 1);
  assert.equal(stock(), opening);
  const returned = (await a.get('/api/orders/' + id)).body;
  assert.equal(returned.refundId, 'rfnd_Test');
  assert.equal(returned.token, null);
});

test('US5 • an upgrade retires unreserved legacy checkouts and preserves old paid bills and new counts', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'swiftcart-upgrade-'));
  const dbPath = join(directory, 'legacy.sqlite');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const old = createApp({ dbPath });
  const a = await customer(old);
  const paid = await postOrder(a);
  const {
    body: { token },
  } = await pay(a, paid.id).expect(200);
  const pending = await postOrder(a);
  // Recreate the pre-inventory schema while retaining order and guest records.
  const db = old.locals.db;
  const owner = db.prepare('SELECT guest FROM orders WHERE id=?').get(paid.id).guest;
  db.exec('DROP TABLE terms; DROP TABLE movements; DROP TABLE stock;');
  db.close();
  const upgraded = createApp({ dbPath });
  const bills = history(upgraded.locals.db, owner);
  const legacy = bills.find((b) => b.id === paid.id);
  assert.equal(legacy.token, token);
  assert.equal(legacy.refundEligible, false);
  assert.equal(bills.find((b) => b.id === pending.id).status, 'cancelled');
  const manager = await login(upgraded);
  await manager
    .put('/api/stock/' + pack)
    .send({ expected: 100, units: 5, reason: 'Opening count' })
    .expect(200);
  const current = await postOrder(await customer(upgraded));
  upgraded.locals.db.close();
  const restarted = setup(t, { dbPath });
  assert.equal(
    restarted.locals.db
      .prepare("SELECT units FROM stock WHERE code='FRESH' AND barcode=?")
      .get(pack).units,
    4,
  );
  assert.equal(
    restarted.locals.db.prepare('SELECT state FROM terms WHERE orderId=?').get(current.id).state,
    'open',
  );
  const guard = await login(restarted, 'exit');
  await guard.post('/api/exit').send({ token, confirm: true }).expect(200);
});

test('US6 • recovery guesses are rate limited independently of staff login', async (t) => {
  const app = setup(t);
  const attempt = () =>
    request(app)
      .post('/api/recovery')
      .send({
        action: 'reset',
        username: 'unknown',
        password: 'forgotten-password',
        key: randomUUID(),
      });
  for (let i = 0; i < 10; i++) await attempt().expect(401);
  await attempt().expect(429);
  await operator(app);
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 61_000);
  await attempt().expect(401);
});
