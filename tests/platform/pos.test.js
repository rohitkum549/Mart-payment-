import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import request from 'supertest';
import { capture } from '../../server/platform/order-state.js';
import { fixture } from './fixture.js';

const position = { latitude: 22.51, longitude: 88.35, accuracy: 4 };
const milk = {
  barcode: '2000000000022',
  stock: 7,
  name: 'Milk',
  pack: '500 ml',
  category: 'Dairy',
  active: true,
  price: 3300,
};
const batch = (revision, through = 0, products = [milk]) => ({ revision, through, products });

async function setup(t) {
  const code = 'P' + randomUUID().slice(0, 8).toUpperCase();
  const posKeys = { [code]: randomUUID(), KOL2: randomUUID() };
  const { app, register, tx, owner } = await fixture(t, { posKeys });
  await owner.query(
    `INSERT INTO mart_management.marts(code,name,address,area,latitude,longitude,radius,status)
    VALUES($1,'Test shop','Market','Kolkata',$2,$3,100,'active')`,
    [code, position.latitude, position.longitude],
  );
  const path = '/api/pos/' + code;
  const feed = (after = 0, branch = code) =>
    request(app)
      .get('/api/pos/' + branch)
      .query({ after })
      .auth(posKeys[branch], { type: 'bearer' });
  const put = (input) => request(app).put(path).auth(posKeys[code], { type: 'bearer' }).send(input);
  const shopper = await register();
  const visit = () => shopper.post('/api/visit').send({ code, position }).expect(200);
  const stock = async () =>
    (await visit()).body.products.find((p) => p.barcode === milk.barcode)?.stock;
  async function reserve() {
    const {
      body: { cart },
    } = await visit();
    const {
      body: { total, version },
    } = await shopper
      .put('/api/cart')
      .send({ position, code, version: cart.version, scan: milk.barcode })
      .expect(200);
    return (
      await shopper
        .post('/api/orders')
        .send({ code, position, version, total, requestId: randomUUID() })
        .expect(200)
    ).body.id;
  }
  const pay = (id) =>
    shopper
      .post('/api/orders/' + id + '/simulate')
      .send({ position })
      .expect(200);
  const action = (agent, id, action) =>
    agent.post('/api/orders/' + id + '/action').send({ action, reason: 'Goods received' });
  return {
    path,
    owner,
    app,
    shopper,
    feed,
    put,
    register,
    code,
    stock,
    reserve,
    pay,
    action,
    tx,
    posKeys,
    visit,
  };
}

test('retailer bearer credentials isolate branches, reject invalid snapshots and serialize retries', async (t) => {
  const { path, app, shopper, feed, put, code, stock, tx, posKeys } = await setup(t);
  await shopper.get(path).expect(401);
  await request(app).get(path).auth(posKeys.KOL2, { type: 'bearer' }).expect(401);
  await feed(-1).expect(400);
  await feed(1).expect(409);
  await put({ ...batch(1), code: 'KOL2' }).expect(400);
  await put(batch(1, 0, [milk, milk])).expect(400);
  await put(batch(1, 0, [milk, { ...milk, barcode: '9234', stock: -1 }])).expect(400);
  await feed().expect(200, { code, revision: 0, next: 0, events: [], more: false });
  const concurrent = await Promise.all([put(batch(1)).expect(200), put(batch(1)).expect(200)]);
  assert.deepEqual(concurrent.map((r) => r.body.replayed).sort(), [false, true]);
  await put(batch(1, 0, [{ ...milk, stock: 0 }])).expect(409);
  await put(batch(3)).expect(409);
  assert.equal(await stock(), 7);
  await tx({ id: shopper.identity.id, role: 'shopper' }, async (db) => {
    assert.equal((await db.query('SELECT * FROM pos_sync')).rowCount, 0);
    assert.equal((await db.query('SELECT * FROM pos_events')).rowCount, 0);
  });
});

test('pending holds survive recounts, stale snapshots fail and only verified sales and returns appear', async (t) => {
  const { shopper, feed, put, register, code, stock, reserve, pay, action, visit } = await setup(t);
  await put(batch(1)).expect(200);
  const id = await reserve();
  await put(
    batch(2, 0, [
      { ...milk, stock: 0 },
      { ...milk, barcode: '1001' },
    ]),
  ).expect(409);
  assert.equal((await visit()).body.products.length, 1);
  assert.equal(await stock(), 6);
  await put(batch(2, 0, [{ ...milk, stock: 8, price: 3500 }])).expect(200);
  assert.equal(await stock(), 7);
  await pay(id);
  await pay(id);
  await put(batch(3)).expect(409);
  const { body: first } = await feed().expect(200);
  assert.equal(first.events.length, 1);
  const [{ createdAt }] = first.events;
  assert.deepEqual(first.events[0], {
    cursor: first.next,
    orderId: id,
    createdAt,
    kind: 'sale',
    total: 3300,
    items: [{ barcode: milk.barcode, price: 3300, quantity: 1 }],
  });
  await feed(first.next, 'KOL2').expect(409);
  await put(batch(3, first.next)).expect(200);
  const admin = await register('admin');
  await action(shopper, id, 'request').expect(200);
  await action(admin, id, 'decline').expect(200);
  await feed(first.next).expect(200, {
    code,
    revision: 3,
    next: first.next,
    events: [],
    more: false,
  });
  await action(shopper, id, 'request').expect(200);
  await action(admin, id, 'approve').expect(200);
  await action(admin, id, 'approve').expect(409);
  assert.equal(await stock(), 8);
  await put(batch(3, first.next)).expect(200, { code, revision: 3, replayed: true });
  assert.equal(await stock(), 8);
  await put(batch(4, first.next)).expect(409);
  const { body: returns } = await feed(first.next).expect(200);
  assert.deepEqual(
    returns.events.map((e) => [e.kind, e.orderId, e.total]),
    [['return', id, 3300]],
  );
  assert.ok(returns.next > first.next);
});

test('a cancelled reservation captured late creates neither a POS sale nor an unmatched return', async (t) => {
  const { shopper, feed, put, register, stock, reserve, action, tx } = await setup(t);
  await put(batch(1)).expect(200);
  const id = await reserve();
  await action(shopper, id, 'cancel').expect(200);
  await tx(null, async (db) => {
    const {
      rows: [order],
    } = await db.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [id]);
    await capture(db, order, 'demo_' + id);
  });
  const admin = await register('admin');
  await action(admin, id, 'approve').expect(200);
  assert.equal((await feed().expect(200)).body.events.length, 0);
  assert.equal(await stock(), 7);
});

test('a second capture cannot publish a higher cursor while the first sale is uncommitted', async (t) => {
  const { feed, put, owner, reserve, tx } = await setup(t);
  await put(batch(1)).expect(200);
  const first = await reserve(),
    second = await reserve();
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const processPayment = async (db, id) => {
    const {
      rows: [order],
    } = await db.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [id]);
    await capture(db, order, 'demo_' + id);
  };
  const firstTxn = tx(null, async (db) => {
    await processPayment(db, first);
    started.resolve();
    await release.promise;
  });
  await Promise.race([started.promise, firstTxn]);
  const attempting = Promise.withResolvers();
  const secondTxn = tx(null, async (db) => {
    attempting.resolve(db.processID);
    await processPayment(db, second);
  });
  try {
    const pid = await Promise.race([attempting.promise, secondTxn]);
    // Check the actual database lock instead of relying on a timing delay.
    await assertWaiter(owner, pid);
    assert.equal((await feed().expect(200)).body.events.length, 0);
  } finally {
    release.resolve();
    await Promise.all([firstTxn, secondTxn]);
  }
  const {
    body: { events },
  } = await feed().expect(200);
  assert.deepEqual(
    events.map((e) => e.orderId),
    [first, second],
  );
  assert.ok(events[0].cursor < events[1].cursor);
});

async function assertWaiter(owner, pid) {
  const until = Date.now() + 2000;
  while (Date.now() < until) {
    const {
      rows: [{ blocked }],
    } = await owner.query('SELECT cardinality(pg_blocking_pids($1)) > 0 blocked', [pid]);
    if (blocked) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail('The second sale did not wait for the first.');
}
