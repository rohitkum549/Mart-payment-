import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { createPayments } from '../../server/payments.js';
import { reconcileSettlements } from '../../server/platform/settlements.js';
import { fixture, position } from './fixture.js';

async function purchase(t) {
  const code = 'KOL1';
  const account = 'acc_route1';
  const routeAccounts = { [code]: account };
  const orderId = 'order_' + randomUUID();
  const paymentId = 'pay_' + randomUUID();
  const transferId = 'trf_' + randomUUID().replaceAll('-', '');
  const calls = [];
  const provider = {};
  const payments = createPayments({
    keyId: 'rzp_test_' + randomUUID(),
    keySecret: randomUUID(),
    webhookSecret: randomUUID(),
    async fetchImpl(url, { method, body }) {
      const path = new URL(url).pathname;
      calls.push(method + ' ' + path);
      if (path === '/v1/orders' && method === 'POST') {
        const input = JSON.parse(body);
        provider.instruction = input.transfers[0];
        return Response.json({ ...input, entity: 'order', id: orderId, status: 'created' });
      }
      if (path === '/v1/orders/' + orderId + '/payments' && method === 'GET') {
        const capture = {
          entity: 'payment',
          method: 'upi',
          id: paymentId,
          order_id: orderId,
          amount: provider.instruction.amount,
          currency: 'INR',
          status: 'captured',
          captured: true,
        };
        return Response.json({ entity: 'collection', count: 1, items: [capture] });
      }
      if (path === '/v1/payments/' + paymentId + '/transfers' && method === 'GET') {
        const items = await provider.read();
        return Response.json({ entity: 'collection', count: items.length, items });
      }
      throw Error('Unexpected endpoint.');
    },
  });
  const { tx, register, owner } = await fixture(t, { demo: false, payments, routeAccounts });
  const customer = await register();
  const {
    body: { cart },
  } = await customer.post('/api/visit').send({ code, position }).expect(200);
  const {
    body: { version, total },
  } = await customer
    .put('/api/cart')
    .send({ code, position, version: cart.version, scan: '2000000000039' })
    .expect(200);
  const {
    body: { id },
  } = await customer
    .post('/api/orders')
    .send({ code, position, total, version, requestId: randomUUID() })
    .expect(200);
  assert.deepEqual(provider.instruction, { account, amount: total, currency: 'INR' });
  assert.deepEqual((await reconcileSettlements(tx, payments)).checks, []);
  const { body: paid } = await customer.get('/api/orders/' + id).expect(200);
  assert.equal(paid.status, 'paid');
  assert.ok(!JSON.stringify(paid).includes(account));
  calls.length = 0;

  // A later merchant configuration change must not redirect an earlier sale.
  routeAccounts[code] = 'acc_replacement';
  const transfer = {
    entity: 'transfer',
    id: transferId,
    recipient: account,
    source: paymentId,
    amount: total,
    currency: 'INR',
    status: 'processed',
    amount_reversed: 0,
    on_hold: false,
    settlement_status: 'settled',
  };
  provider.read = () => [transfer];
  const snapshot = async () =>
    (await owner.query('SELECT * FROM mart_management.order_settlements WHERE order_id=$1', [id]))
      .rows[0];
  const run = () => reconcileSettlements(tx, payments, 1);
  t.after(() =>
    assert.ok(calls.every((call) => call === 'GET /v1/payments/' + paymentId + '/transfers')),
  );
  return { tx, customer, calls, id, transfer, provider, payments, run, snapshot };
}

test('Route observations use the immutable snapshot, remain private and require exact merchant scope', async (t) => {
  const { tx, customer, calls, id, transfer, payments, run, snapshot } = await purchase(t);
  assert.deepEqual(
    (await reconcileSettlements(tx, { ...payments, keyId: 'rzp_test_different' })).checks,
    [],
  );
  assert.equal(calls.length, 0);
  const report = await run();
  assert.deepEqual(report.checks, [{ orderId: id, code: 'KOL1', status: 'settled', alert: false }]);
  const row = await snapshot();
  assert.equal(row.transfer_id, transfer.id);
  assert.equal(row.destination, transfer.recipient);
  assert.equal(row.amount, transfer.amount);
  assert.equal(row.status, 'settled');
  await tx({ id: customer.identity.id, role: 'shopper' }, async (db) => {
    assert.equal((await db.query('SELECT * FROM order_settlements')).rowCount, 0);
  });
  await assert.rejects(
    tx(null, (db) =>
      db.query("UPDATE order_settlements SET destination='acc_other' WHERE order_id=$1", [id]),
    ),
    { code: '42501' },
  );
});

test('Unverified, held, failed and reversed Route responses stay distinct from settlement', async (t) => {
  const { transfer, provider, run, snapshot } = await purchase(t);
  provider.read = () => [];
  assert.equal((await run()).checks[0].status, 'pending');
  for (const [changes, status] of [
    [{ recipient: 'acc_replacement' }, 'review'],
    [{ amount: transfer.amount - 1 }, 'review'],
    [{ source: 'pay_wrong' }, 'review'],
    [{ currency: 'USD' }, 'review'],
    [{ settlement_status: 'unrecognised' }, 'unknown'],
    [{ on_hold: true }, 'held'],
    [{ status: 'failed' }, 'failed'],
    [{ id: 'trf_other' }, 'review'],
    [{ status: 'partially_reversed', amount_reversed: 1 }, 'partially_reversed'],
    [{ status: 'reversed', amount_reversed: transfer.amount }, 'reversed'],
  ]) {
    provider.read = () => [{ ...transfer, ...changes }];
    const report = await run();
    assert.equal(report.checks[0].status, status);
    assert.equal(report.alert, true);
  }
  const before = await snapshot();
  provider.read = () => {
    throw Error('Network error');
  };
  assert.equal((await run()).checks[0].status, 'lookup_error');
  const after = await snapshot();
  assert.equal(after.lookup_failed, true);
  assert.equal(after.status, 'reversed');
  assert.deepEqual(after.checked_at, before.checked_at);
  assert.equal(after.transfer_id, transfer.id);
  provider.read = () => [transfer];
  assert.equal((await run()).checks[0].status, 'review');
  assert.equal((await snapshot()).amount_reversed, transfer.amount);
});

test('A concurrent slow settlement check cannot undo a newer reversal observation', async (t) => {
  const { transfer, provider, run, snapshot } = await purchase(t);
  const started = Promise.withResolvers(),
    release = Promise.withResolvers();
  provider.read = () => {
    started.resolve();
    return release.promise;
  };
  const first = run();
  await started.promise;
  provider.read = () => [{ ...transfer, status: 'reversed', amount_reversed: transfer.amount }];
  try {
    assert.equal((await run()).checks[0].status, 'reversed');
  } finally {
    release.resolve([transfer]);
  }
  assert.equal((await first).checks[0].status, 'superseded');
  assert.equal((await snapshot()).status, 'reversed');
});
