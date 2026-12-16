import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import { createApp } from '../server/app.js';
import { openDatabase, saveProduct, saveStore, saveStaff } from '../server/db.js';
import { stores } from '../server/seed.js';
import { createPayments } from '../server/payments.js';
import { reconcile } from '../server/settlements.js';

const [fresh, daily] = stores;
const [banana, milk] = fresh.products;
const line = (product, extra = {}) => ({
  barcode: product.barcode,
  price: product.price,
  quantity: 1,
  ...extra,
});
const basket = (items, code = 'FRESH') => ({ items, code, requestId: randomUUID() });
const credentials = { username: 'Ananya', password: randomUUID() };
function setup(t, options = {}) {
  const app = createApp({ dbPath: ':memory:', secureCookies: false, ...options });
  t.after(() => app.locals.db.close());
  return app;
}
async function session(app) {
  const agent = request.agent(app);
  await agent.get('/api/session').expect(200);
  return agent;
}
async function staff(app, username) {
  const admin = request.agent(app);
  await admin.post('/api/staff').send({ username, password: 'swiftcart' }).expect(200);
  return admin;
}
test('shopper session rotates, orders follow the account and remain private after logout', async (t) => {
  const app = setup(t);
  const a = request.agent(app);
  const start = await a.get('/api/session').expect(200);
  assert.equal(start.body.stores.length, 2);
  assert.deepEqual(Object.keys(start.body.stores[0]).sort(), ['address', 'code', 'name']);
  const original = start.headers['set-cookie'][0].split(';')[0];
  const login = await a
    .post('/api/shopper')
    .send({ action: 'register', ...credentials })
    .expect(200);
  const signed = login.headers['set-cookie'][0].split(';')[0];
  assert.notEqual(original, signed);
  await request(app).post('/api/store').set('Cookie', original).send({ code: 'FRESH' }).expect(401);
  await a.post('/api/store').send({ code: 'FRESH' }).expect(200);
  const { body: order } = await a
    .post('/api/orders')
    .send(basket([line(milk)]))
    .expect(200);
  const path = '/api/orders/' + order.id;
  await a
    .post(path + '/simulate')
    .send({})
    .expect(200);
  await a.delete('/api/shopper').expect(200);
  await request(app).get(path).set('Cookie', signed).expect(401);
  const b = await session(app);
  await b
    .post('/api/shopper')
    .send({ action: 'register', ...credentials, username: 'ananya' })
    .expect(409);
  await b
    .post('/api/shopper')
    .send({ action: 'login', ...credentials, password: randomUUID() })
    .expect(401);
  await b.get(path).expect(404);
  await b
    .post('/api/shopper')
    .send({ action: 'login', ...credentials })
    .expect(200);
  const { body: history } = await b.get('/api/session').expect(200);
  assert.equal(history.shopper, 'ananya');
  assert.equal(history.orders[0].id, order.id);
  assert.equal(history.orders[0].status, 'paid');
  await b
    .post('/api/orders')
    .send(basket([line(milk)]))
    .expect(403);
  const c = await session(app);
  await c
    .post('/api/shopper')
    .send({ action: 'register', ...credentials, username: 'another' })
    .expect(200);
  await c.get(path).expect(404);
  await c.post(path + '/simulate').expect(404);
});

test('offers require matching branch, product, price and expiry, then freeze on the bill', async (t) => {
  const app = setup(t);
  const agent = await session(app);
  const admin = await staff(app, 'admin');
  const offer = { offerCode: 'SAVE8', price: 4000 };
  const put = (changes) =>
    admin
      .put('/api/products/' + banana.barcode)
      .send({ ...banana, offer: { ...banana.offer, ...changes } });
  await put({ price: banana.price }).expect(400);
  await put({ expiresAt: 'nonsense' }).expect(400);
  await put({ code: 'bad:code' }).expect(400);
  await agent.post('/api/store').send({ code: daily.code }).expect(200);
  const attempt = (items, code) => agent.post('/api/orders').send(basket(items, code));
  await attempt([line(banana, offer)], daily.code).expect(409);
  await agent.post('/api/store').send({ code: fresh.code }).expect(200);
  await attempt([line(banana, { price: 4000 })]).expect(409);
  await attempt([line(banana, { ...offer, price: 1 })]).expect(409);
  await attempt([line(banana, { ...offer, offerCode: 'SAVE9' })]).expect(409);
  await attempt([line(milk, offer)]).expect(409);
  const selected = [line(banana, offer), line(milk)];
  const { body: order } = await attempt(selected).expect(200);
  assert.equal(order.total, 7200);
  assert.equal(order.items[0].regularPrice, 4800);
  assert.equal(order.items[0].offerCode, 'SAVE8');
  await put({ expiresAt: '2020-01-01T00:00:00Z' }).expect(200);
  await attempt(selected).expect(409);
  await agent
    .post('/api/orders')
    .send({ ...basket(selected), requestId: order.requestId })
    .expect(409);
  await agent.post('/api/orders/' + order.id + '/simulate').expect(409);
  const bill = (await agent.get('/api/orders/' + order.id).expect(200)).body;
  assert.equal(bill.total, 7200);
});

test('branch report counts one captured order across retries and denies other roles', async (t) => {
  const app = setup(t);
  const shopper = await session(app);
  const admin = await staff(app, 'admin');
  const other = await staff(app, 'admin2');
  const guard = await staff(app, 'exit');
  const report = '/api/settlements';
  await shopper.get(report).expect(401);
  await guard.get(report).expect(403);
  await shopper.post('/api/store').send({ code: 'FRESH' }).expect(200);
  const { body } = await shopper
    .post('/api/orders')
    .send(basket([line(milk)]))
    .expect(200);
  await admin.get(report).expect(200, []);
  for (let i = 0; i < 2; i++)
    await shopper.post('/api/orders/' + body.id + '/simulate').expect(200);
  await other.get(report).expect(200, []);
  const rows = (await admin.get(report).expect(200)).body;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].total, milk.price);
  assert.equal(rows[0].status, 'simulated');
  assert.ok(!('token' in rows[0]) && !('account' in rows[0]));
});

test('Route uses only the configured beneficiary and reconciles capture, holds, exceptions and reversals', async (t) => {
  const mappings = {};
  let transfers = [];
  const calls = [];
  const provider = createPayments({
    keyId: 'rzp_test_market',
    keySecret: 'fixture',
    webhookSecret: 'fixture',
    fetchImpl: async (url, init) => {
      calls.push([url, init.method]);
      if (url.endsWith('/orders')) {
        const payload = JSON.parse(init.body);
        assert.deepEqual(payload.transfers, [
          { account: 'acc_MartA', currency: 'INR', amount: 3200 },
        ]);
        return Response.json({ ...payload, id: 'order_route', status: 'created', entity: 'order' });
      }
      if (url.endsWith('/orders/order_route/payments'))
        return Response.json({
          entity: 'collection',
          items: [
            {
              id: 'pay_route',
              order_id: 'order_route',
              entity: 'payment',
              amount: 3200,
              status: 'captured',
              captured: true,
              currency: 'INR',
              method: 'upi',
            },
          ],
        });
      assert.ok(url.endsWith('/payments/pay_route/transfers'));
      if (!transfers) throw Error('offline');
      return Response.json({ entity: 'collection', items: transfers, count: transfers.length });
    },
  });
  const app = setup(t, { demo: false, payments: provider, routeAccounts: mappings });
  const db = app.locals.db;
  saveStore(db, fresh);
  saveStaff(db, 'FRESH', 'manager', 'admin', 'swiftcart');
  const shopper = await session(app);
  await shopper
    .post('/api/shopper')
    .send({ ...credentials, action: 'register' })
    .expect(200);
  const position = { latitude: fresh.latitude, longitude: fresh.longitude, accuracy: 5 };
  await shopper.post('/api/store').send({ code: 'FRESH', position }).expect(200);
  const input = { ...basket([line(milk)]), account: 'acc_Unexpected', position };
  const submit = () => shopper.post('/api/orders').send(input);
  await submit().expect(503);
  assert.equal(calls.length, 0);
  mappings.FRESH = 'acc_MartA';
  const { body } = await submit().expect(200);
  assert.ok(!JSON.stringify(body).includes('acc_MartA'));
  mappings.FRESH = 'acc_MartB';
  assert.equal((await submit().expect(200)).body.id, body.id);
  assert.deepEqual(await reconcile(db, provider), []);
  await shopper.get('/api/orders/' + body.id).expect(200);
  const transfer = {
    entity: 'transfer',
    id: 'trf_123',
    source: 'pay_route',
    recipient: 'acc_MartA',
    amount: 3200,
    currency: 'INR',
    status: 'processed',
    amount_reversed: 0,
    settlement_status: 'settled',
  };
  const check = async (expected, items) => {
    transfers = items;
    const results = await reconcile(db, provider);
    assert.equal(results[0].status, expected);
  };
  await check('pending', []);
  await check('review', [{ ...transfer, recipient: 'acc_MartB' }]);
  await check('review', [{ ...transfer, amount: 10 }]);
  await check('review', [transfer, transfer]);
  await check('failed', [{ ...transfer, status: 'failed' }]);
  await check('held', [{ ...transfer, settlement_status: 'on_hold' }]);
  await check('processed', [{ ...transfer, settlement_status: 'pending' }]);
  await check('settled', [transfer]);
  await check('lookup_error', null);
  const manager = await staff(app, 'manager');
  const [row] = (await manager.get('/api/settlements').expect(200)).body;
  assert.equal(row.status, 'settled');
  assert.equal(row.transferId, transfer.id);
  await check('reversed', [{ ...transfer, amount_reversed: 100 }]);
  assert.equal(calls.filter(([, method]) => method === 'POST').length, 1);
});

test('upgrade preserves stored bills, edited prices and explicit offer removal in a legacy demo', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'swiftcart-upgrade-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, 'demo.sqlite');
  const app = createApp({ dbPath: path });
  const shopper = await session(app);
  await shopper.post('/api/store').send({ code: 'FRESH' }).expect(200);
  const { body: order } = await shopper
    .post('/api/orders')
    .send(basket([line(banana)]))
    .expect(200);
  await shopper.post('/api/orders/' + order.id + '/simulate').expect(200);
  let db = app.locals.db;
  // Before the marketplace migration, products had no offer key or route table.
  db.exec(`DROP TABLE order_routes; DROP TABLE shopper_sessions; DROP TABLE shoppers;
    UPDATE products SET data=json_remove(data,'$.offer')`);
  const read = () =>
    JSON.parse(
      db
        .prepare('SELECT data FROM products WHERE code=? AND barcode=?')
        .get('FRESH', banana.barcode).data,
    );
  const legacy = read();
  const restart = () => {
    db.close();
    db = openDatabase('demo', path);
  };
  try {
    db.prepare('UPDATE products SET data=? WHERE code=? AND barcode=?').run(
      JSON.stringify({ ...legacy, price: 5100 }),
      'FRESH',
      banana.barcode,
    );
    restart();
    assert.equal(read().price, 5100);
    assert.equal(read().offer, undefined);
    db.prepare('UPDATE products SET data=? WHERE code=? AND barcode=?').run(
      JSON.stringify(legacy),
      'FRESH',
      banana.barcode,
    );
    restart();
    assert.deepEqual(read().offer, banana.offer);
    saveProduct(db, 'FRESH', { ...banana, offer: null });
    restart();
    assert.equal(read().offer, null);
    const bill = db.prepare('SELECT * FROM orders WHERE id=?').get(order.id);
    assert.equal(bill.status, 'paid');
    assert.equal(bill.total, 4800);
  } finally {
    db.close();
  }
});
