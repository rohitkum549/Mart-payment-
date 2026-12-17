import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../server/app.js';
import { posCredentials } from '../server/pos.js';
import { stores } from '../server/seed.js';

const keys = { FRESH: randomUUID(), DAILY: randomUUID() };
const milk = { ...stores[0].products[1], price: 3700, stock: 3 };
const banana = stores[0].products[0];
const batch = (revision, products = [milk], through = 0) => ({ revision, through, products });
function pilot(t) {
  const app = createApp({ dbPath: ':memory:', posKeys: keys });
  t.after(() => app.locals.db.close());
  const agent = request.agent(app);
  const put = (b) =>
    request(app).put('/api/pos/FRESH').auth(keys.FRESH, { type: 'bearer' }).send(b);
  const feed = (code = 'FRESH', after = 0) =>
    request(app)
      .get('/api/pos/' + code)
      .query({ after })
      .auth(keys[code], { type: 'bearer' });
  async function stock() {
    const { body } = await agent.post('/api/store').send({ code: 'FRESH' }).expect(200);
    return body.store.products.find((p) => p.barcode === milk.barcode);
  }
  const checkout = () =>
    agent
      .post('/api/orders')
      .send({
        code: 'FRESH',
        items: [{ barcode: milk.barcode, quantity: 1, price: milk.price }],
        requestId: randomUUID(),
      });
  return { app, agent, put, feed, stock, checkout };
}

test('POS • credentials isolate branches, a replay is harmless and batches are atomic', async (t) => {
  const { app, agent, put, feed, stock } = pilot(t);
  assert.throws(() => posCredentials({ ...keys, FRESH: keys.DAILY }), /unique/);
  assert.throws(() => posCredentials({ FRESH: 'short' }), /random/);
  await request(app).get('/api/pos/FRESH').expect(401);
  await request(app).get('/api/pos/FRESH').auth(keys.DAILY, { type: 'bearer' }).expect(401);
  await put({ ...batch(1), code: 'DAILY' }).expect(400);
  await put(batch(1, [milk, milk])).expect(400);
  await put(batch(1, [milk, { ...banana, stock: -1 }])).expect(400);
  await agent.get('/api/session');
  assert.equal((await stock()).price, 3200);
  await put(batch(1)).expect(200, { code: 'FRESH', revision: 1, replayed: false });
  await put(batch(1)).expect(200, { code: 'FRESH', revision: 1, replayed: true });
  await put(batch(1, [{ ...milk, stock: 8 }])).expect(409);
  await put(batch(3)).expect(409);
  assert.deepEqual(await stock(), milk);
  assert.equal((await feed('DAILY')).body.revision, 0);
});

test('POS • subtract holds, reject stale snapshots and publish a single sale and return without shopper data', async (t) => {
  const { app, agent, put, feed, stock, checkout } = pilot(t);
  await put(batch(1)).expect(200);
  await agent.get('/api/session');
  await stock();
  const {
    body: { id },
  } = await checkout().expect(200);
  await put(
    batch(2, [
      { ...banana, price: 4900 },
      { ...milk, stock: 0 },
    ]),
  ).expect(409);
  assert.equal(
    (await agent.post('/api/store').send({ code: 'FRESH' })).body.store.products[0].price,
    banana.price,
  );
  await put(batch(2)).expect(200);
  assert.equal((await stock()).stock, 2);
  for (let i = 0; i < 2; i++)
    await agent
      .post('/api/orders/' + id + '/simulate')
      .send({})
      .expect(200);
  await put(batch(3)).expect(409);
  const first = (await feed()).body;
  assert.equal(first.events.length, 1);
  assert.equal(first.events[0].kind, 'sale');
  assert.equal(first.events[0].orderId, id);
  assert.equal(first.events[0].total, 3700);
  assert.doesNotMatch(JSON.stringify(first), /guest|paymentId|token|user|account|secret/);
  await feed('DAILY', first.next).expect(409);
  await put(batch(3, [{ ...milk, stock: 2 }], first.next)).expect(200);
  assert.equal((await stock()).stock, 2);
  const manager = request.agent(app);
  await manager.post('/api/staff').send({ username: 'admin', password: 'swiftcart' }).expect(200);
  const action = '/api/orders/' + id + '/action';
  await agent.post(action).send({ action: 'request', reason: 'Wrong pack' }).expect(200);
  await manager.post(action).send({ action: 'approve' }).expect(200);
  await manager.post(action).send({ action: 'approve' }).expect(409);
  const returns = (await feed('FRESH', first.next)).body;
  assert.deepEqual(
    returns.events.map((e) => e.kind),
    ['return'],
  );
  assert.equal(returns.events[0].orderId, id);
  assert.equal((await stock()).stock, 3);
  await put(batch(4, [milk], returns.next)).expect(200);
  assert.equal((await feed('FRESH', returns.next)).body.events.length, 0);
});
