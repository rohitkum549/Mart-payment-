import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { fixture, position } from './fixture.js';

const enter = (agent) => agent.post('/api/visit').send({ position, code: 'KOL1' }).expect(200);
const scan = (agent, version, value = '2000000000015') =>
  agent.put('/api/cart').send({ position, code: 'KOL1', version, scan: value });
const login = (agent, role = 'shopper') =>
  agent.post('/api/session').send({ ...agent.identity, action: 'login', role });
const inspect = (agent, token, confirm = true) => agent.post('/api/exit').send({ token, confirm });
const decide = (agent, id, action) =>
  agent.post('/api/orders/' + id + '/action').send({ action, reason: 'Pack returned unopened' });
const orderInput = (cart) => ({
  version: cart.version,
  total: cart.total,
  code: 'KOL1',
  requestId: randomUUID(),
  position,
});

test('only the first verified shopper can bootstrap, and an outdated email cannot receive staff grants', async (t) => {
  const { register, owner } = await fixture(t);
  const first = await register(),
    second = await register();
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const promote = (agent) =>
    promisify(execFile)(process.execPath, ['scripts/platform-bootstrap.js', agent.identity.email]);
  // Isolate the bootstrap test in this suite's fresh stack before any super admin is assigned.
  const existing = await owner.query(
    "select id from mart_management.profiles where role='super_admin'",
  );
  if (!existing.rowCount) await promote(first);
  await assert.rejects(promote(second), /super admin already exists/);
  const root = await register('super_admin');
  await owner.query('UPDATE auth.users SET email=$2 WHERE id=$1', [
    second.identity.id,
    randomUUID() + '@example.org',
  ]);
  await root
    .put('/api/staff')
    .send({ email: second.identity.email, role: 'admin', area: 'Kolkata' })
    .expect(403);
  assert.equal(
    (
      await owner.query('SELECT role FROM mart_management.profiles WHERE id=$1', [
        second.identity.id,
      ])
    ).rows[0].role,
    'shopper',
  );
});

test('GoTrue authenticates the requested portal, ignores forged grants and revokes sessions', async (t) => {
  const { app, register, tx } = await fixture(t);
  await request(app).post('/api/visit').send({ position, code: 'KOL1' }).expect(401);
  await request(app)
    .post('/api/session')
    .send({ action: 'register', role: 'super_admin' })
    .expect(403);
  const a = await register();
  await login(a, 'admin').expect(403);
  await a.get('/api/console').expect(403);
  await a.put('/api/staff').send({ role: 'super_admin' }).expect(403);
  await a
    .post('/api/visit')
    .set('Origin', 'https://attacker.invalid')
    .send({ code: 'KOL1', position })
    .expect(403);
  const { headers } = await login(a).expect(200);
  const cookie = headers['set-cookie'][0];
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  await a.delete('/api/session').expect(200);
  await request(app).get('/api/orders').set('Cookie', cookie.split(';')[0]).expect(401);
  await login(a).expect(200);
  await tx(null, (db) =>
    db.query('UPDATE profiles SET disabled=true WHERE id=$1', [a.identity.id]),
  );
  await a.get('/api/orders').expect(401);
});

test('Kolkata discovery, geofence, three shoppers, scan, cart persistence and single-use exit', async (t) => {
  const { register, tx } = await fixture(t);
  const a = await register(),
    b = await register(),
    c = await register();
  const { body: nearby } = await a.post('/api/nearby').send({ position }).expect(200);
  assert.deepEqual(
    nearby.slice(0, 3).map((m) => m.code),
    ['KOL1', 'KOL2', 'KOL3'],
  );
  const far = { ...position, latitude: 20 };
  assert.deepEqual((await a.post('/api/nearby').send({ position: far }).expect(200)).body, []);
  await a.post('/api/visit').send({ code: 'KOL2', position }).expect(403);
  await a
    .post('/api/visit')
    .send({ code: 'KOL1', position: { ...position, accuracy: 180 } })
    .expect(403);
  await enter(a);
  await scan(a, 0, 'SC1:ITEM:KOL2:2000000000015').expect(403);
  await scan(a, 0, '12345678').expect(404);
  const two = await Promise.all([scan(a, 0), scan(a, 0)]);
  assert.deepEqual(two.map((r) => r.status).sort(), [200, 409]);
  const offer = (await scan(a, 1, 'SC1:OFFER:KOL1:2000000000015:SAVE8').expect(200)).body;
  assert.equal(offer.total, 4000);
  const cart = (await scan(a, 2, '2000000000022').expect(200)).body;
  assert.equal(cart.total, 7200);
  await a.delete('/api/session').expect(200);
  for (const other of [b, c]) {
    assert.equal((await enter(other)).body.cart.total, 0);
    await tx({ id: other.identity.id, role: 'shopper' }, async (db) => {
      assert.equal((await db.query('SELECT * FROM cart_items')).rowCount, 0);
      assert.equal(
        (await db.query('UPDATE carts SET version=7 WHERE user_id=$1', [a.identity.id])).rowCount,
        0,
      );
      assert.equal((await db.query('SELECT * FROM portal_sessions')).rowCount, 0);
    });
  }
  await login(a).expect(200);
  assert.equal((await enter(a)).body.cart.total, 7200);
  const input = orderInput(cart);
  await a
    .post('/api/orders')
    .send({ ...input, total: 1 })
    .expect(409);
  await a
    .post('/api/orders')
    .send({ ...input, position: far })
    .expect(403);
  const submit = () => a.post('/api/orders').send(input).expect(200);
  const [first, retry] = await Promise.all([submit(), submit()]);
  const { id, status } = first.body;
  assert.equal(id, retry.body.id);
  assert.equal(status, 'pending');
  assert.equal(first.body.token, null);
  await b.get('/api/orders/' + id).expect(404);
  await c
    .post('/api/orders/' + id + '/simulate')
    .send({ position })
    .expect(404);
  const paid = (
    await a
      .post('/api/orders/' + id + '/simulate')
      .send({ position })
      .expect(200)
  ).body;
  assert.equal(paid.status, 'paid');
  assert.equal(paid.items.length, 2);
  assert.equal((await enter(a)).body.cart.total, 0);
  const exit = await register('exit');
  const wrong = await register('exit', 'KOL2');
  await inspect(wrong, paid.token).expect(404);
  const ticket = await inspect(exit, paid.token, false).expect(200);
  assert.deepEqual(Object.keys(ticket.body).sort(), ['code', 'id', 'items', 'status', 'total']);
  const results = await Promise.all([inspect(exit, paid.token), inspect(exit, paid.token)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  await decide(a, id, 'request').expect(409);
  assert.equal((await a.get('/api/orders/' + id)).body.status, 'exited');
});

test('admins propose marts, super admins approve and revoke, only catalogue operators change products', async (t) => {
  const { register, tx } = await fixture(t);
  const root = await register('super_admin'),
    a = await register(),
    other = await register('admin', 'Howrah');
  const email = a.identity.email;
  await root.put('/api/staff').send({ email, role: 'super_admin' }).expect(400);
  await root.put('/api/staff').send({ email, role: 'admin', area: 'Kolkata' }).expect(200);
  await login(a, 'admin').expect(200);
  const code = 'T' + randomUUID().slice(0, 6).toUpperCase();
  const proposal = { code, name: 'New market', address: 'Park Street', radius: 90, ...position };
  await a
    .post('/api/marts')
    .send({ ...proposal, area: 'Howrah' })
    .expect(403);
  await a
    .post('/api/marts')
    .send({ ...proposal, products: [] })
    .expect(403);
  await a.post('/api/marts').send(proposal).expect(200);
  await a
    .put('/api/marts/' + code)
    .send({ status: 'active' })
    .expect(403);
  assert.ok(!(await other.get('/api/console').expect(200)).body.marts.some((m) => m.code === code));
  await root
    .put('/api/marts/' + code)
    .send({ status: 'active' })
    .expect(200);
  const path = '/api/products/2000000000015';
  await a.put(path).send({}).expect(403);
  await root.put(path).send({}).expect(403);
  await tx({ id: a.identity.id, role: 'admin' }, async (db) => {
    assert.equal((await db.query('UPDATE products SET price=1')).rowCount, 0);
    assert.equal((await db.query("UPDATE profiles SET role='super_admin', area=null")).rowCount, 0);
  });
  await root.put('/api/staff').send({ email, role: 'catalogue', code }).expect(200);
  await a.get('/api/console').expect(401);
  await login(a, 'catalogue').expect(200);
  const product = {
    name: 'Milk',
    barcode: '2000000000015',
    category: 'Dairy',
    stock: 8,
    price: 1000,
    pack: '1 L',
    active: true,
  };
  await a.put(path).send(product).expect(200);
  const current = (await a.get('/api/console').expect(200)).body.products[0];
  await a
    .put(path)
    .send({ ...current, price: 1500 })
    .expect(200);
  await a
    .put(path)
    .send({ ...current, price: 3000 })
    .expect(409);
  await root.put('/api/staff').send({ email, role: 'shopper' }).expect(200);
  await a.get('/api/console').expect(401);
  await login(a, 'catalogue').expect(403);
  await root
    .put('/api/marts/' + code)
    .send({ status: 'suspended' })
    .expect(200);
});

async function buy(a) {
  const {
    body: { cart },
  } = await enter(a);
  const { body: scanned } = await scan(a, cart.version, '2000000000046').expect(200);
  const {
    body: { id },
  } = await a.post('/api/orders').send(orderInput(scanned)).expect(200);
  return (
    await a
      .post('/api/orders/' + id + '/simulate')
      .send({ position })
      .expect(200)
  ).body;
}

test('return review is scoped, invalidates the QR and releases stock only once', async (t) => {
  const { register, owner } = await fixture(t);
  const a = await register(),
    admin = await register('admin'),
    wrong = await register('admin', 'Howrah'),
    gate = await register('exit');
  const stock = async () =>
    (
      await owner.query(
        "SELECT stock FROM mart_management.products WHERE code='KOL1' AND barcode='2000000000046'",
      )
    ).rows[0].stock;
  const before = await stock();
  const { id, token } = await buy(a);
  await decide(a, id, 'request').expect(200);
  await inspect(gate, token).expect(404);
  assert.ok((await admin.get('/api/refunds').expect(200)).body.some((r) => r.id === id));
  assert.ok(!(await wrong.get('/api/refunds').expect(200)).body.some((r) => r.id === id));
  await decide(wrong, id, 'approve').expect(404);
  await decide(admin, id, 'decline').expect(200);
  assert.notEqual((await a.get('/api/orders/' + id)).body.token, token);
  await decide(a, id, 'request').expect(200);
  const race = await Promise.all([decide(admin, id, 'approve'), decide(admin, id, 'approve')]);
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await a.get('/api/orders/' + id)).body.status, 'refunded');
  assert.equal(await stock(), before);
});

test('simultaneous exit and return lock the same bill and cannot both succeed', async (t) => {
  const { register } = await fixture(t);
  const user = await register(),
    gate = await register('exit');
  const { id, token } = await buy(user);
  const results = await Promise.all([inspect(gate, token), decide(user, id, 'request')]);
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.ok([404, 409].includes(results.find((r) => r.status !== 200).status));
  assert.ok(['exited', 'requested'].includes((await user.get('/api/orders/' + id)).body.status));
});
