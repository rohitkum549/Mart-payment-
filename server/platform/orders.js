import { randomUUID } from 'node:crypto';
import { destination } from '../settlements.js';
import { RequestError, requireThat, storeCode, text } from '../validation.js';
import { authorize } from './access.js';
import { readCart } from './stores.js';
import {
  audit,
  cancel,
  capture,
  checkActor,
  confirmVisit,
  expired,
  expireOrders,
  orderQuery,
  ownedOrder,
  receipt,
  scope,
  stock,
  uuid,
} from './order-state.js';
import { receiveRefund, registerReturns } from './returns.js';

export { expireOrders };

function checkoutInput(body) {
  const { version, total, position } = body;
  requireThat(
    Number.isInteger(version) && version >= 0 && version <= 2147483647,
    400,
    'Invalid cart version.',
  );
  requireThat(
    Number.isInteger(total) && total > 0 && total <= 2147483647,
    400,
    'Invalid total in paise.',
  );
  return { code: storeCode(body.code), requestId: uuid(body.requestId), version, total, position };
}

async function reserve(db, ctx, user, { code, requestId, version, total, position }) {
  await checkActor(db, user);
  // Serialize retries across API replicas without holding a lock during payment setup.
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [user.id + requestId]);
  const {
    rows: [prior],
  } = await db.query(orderQuery + ' AND o.user_id=$3 AND o.request_id=$4 FOR UPDATE OF o', [
    ...scope(ctx),
    user.id,
    requestId,
  ]);
  if (prior) {
    requireThat(
      prior.code === code && prior.cart_version === version && prior.total === total,
      409,
      'This request ID already belongs to another cart.',
    );
    if (prior.status === 'pending') {
      if (await expired(db, prior.id)) {
        await cancel(db, prior);
        return { order: { ...prior, status: 'cancelled' } };
      }
      await confirmVisit(db, user, code, position);
    }
    return { order: prior };
  }

  const cart = await readCart(db, user, code, position, true);
  requireThat(
    cart.items.length &&
      cart.items.length <= 100 &&
      cart.version === version &&
      cart.total === total,
    409,
    'Your cart changed. Review the latest prices and quantities.',
  );
  const account = ctx.demo ? null : destination(ctx.routeAccounts, code);
  const items = cart.items.map(({ stock, offer, ...line }) => line);
  const {
    rows: [order],
  } = await db.query(
    `INSERT INTO orders(id,user_id,request_id,cart_version,total,items,demo,key_id,code,store_name,address)
     SELECT $1,$2,$3,$4,$5,$6,$7,$8,code,name,address FROM marts WHERE code=$9 AND status='active'
     RETURNING *`,
    [
      randomUUID(),
      user.id,
      requestId,
      version,
      cart.total,
      JSON.stringify(items),
      ...scope(ctx),
      code,
    ],
  );
  requireThat(order, 409, 'Mart unavailable.');
  // Keep the exact Route instruction sent to Razorpay even if staff later change the mapping.
  if (account)
    await db.query('INSERT INTO order_settlements(order_id,destination,amount) VALUES ($1,$2,$3)', [
      order.id,
      account,
      order.total,
    ]);
  await stock(db, order, true);
  await db.query('DELETE FROM cart_items WHERE user_id=$1 AND code=$2', [user.id, code]);
  await db.query('UPDATE carts SET version=version+1 WHERE user_id=$1 AND code=$2', [
    user.id,
    code,
  ]);
  await audit(db, user.id, 'order.reserved', order.id);
  return { order, account };
}

async function preparePayment(ctx, order, account) {
  let providerId;
  try {
    providerId = await ctx.payments.createOrder({ id: order.id, total: order.total, account });
  } catch {
    // No provider ID was handed to a shopper. Release the packs and keep the
    // cancelled order for the request ID instead of resubmitting it.
    await ctx.tx(null, async (db) => {
      const { rows } = await db.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [order.id]);
      if (rows[0].status === 'pending') await cancel(db, rows[0]);
    });
    throw new RequestError(502, 'UPI setup failed. Check your bills before starting a new cart.');
  }
  return ctx.tx(null, async (db) => {
    const { rows } = await db.query(
      'UPDATE orders SET provider_order_id=$2 WHERE id=$1 RETURNING *',
      [order.id, providerId],
    );
    return rows[0];
  });
}

async function receiveCapture(db, ctx, event) {
  const {
    rows: [order],
  } = await db.query(
    'SELECT * FROM orders WHERE demo=$1 AND key_id=$2 AND provider_order_id=$3 FOR UPDATE',
    [...scope(ctx), event.providerOrderId],
  );
  requireThat(order, 404, 'Payment order not found.');
  requireThat(order.total === event.total, 409, 'Payment amount does not match.');
  await capture(db, order, event.paymentId);
}

export function paymentEvent(ctx) {
  return async (req, res) => {
    requireThat(!ctx.demo, 404, 'Payment notifications disabled.');
    let event;
    try {
      event = ctx.payments.verifyWebhook(req.body, req.get('X-Razorpay-Signature'));
    } catch {
      throw new RequestError(400, 'Invalid payment notification.');
    }
    if (event) {
      const receive = event.kind === 'refund' ? receiveRefund : receiveCapture;
      await ctx.tx(null, (db) => receive(db, ctx, event));
    }
    res.json({ ok: true });
  };
}

async function refresh(ctx, user, id) {
  const read = () => ctx.tx(user, (db) => ownedOrder(db, ctx, user, id));
  const order = await read();
  if (!ctx.demo && order.provider_order_id && ['pending', 'cancelled'].includes(order.status)) {
    let paymentId;
    try {
      paymentId = await ctx.payments.findCapture(order.provider_order_id, order.total);
    } catch {
      throw new RequestError(502, 'Cannot verify payment yet. Retry without paying again.');
    }
    if (paymentId) {
      await ctx.tx(null, (db) =>
        receiveCapture(db, ctx, {
          paymentId,
          total: order.total,
          providerOrderId: order.provider_order_id,
        }),
      );
      return read();
    }
  }
  if (order.status === 'pending') {
    await expireOrders(ctx, user.id);
    return read();
  }
  return order;
}

async function simulate(ctx, user, id, position) {
  requireThat(ctx.demo, 404, 'Simulation is disabled.');
  const result = await ctx.tx(null, async (db) => {
    await checkActor(db, user);
    const order = await ownedOrder(db, ctx, user, id, true);
    if (order.status === 'paid') return order;
    requireThat(order.status === 'pending', 409, 'Checkout is closed.');
    await confirmVisit(db, user, order.code, position);
    if (await expired(db, id)) {
      await cancel(db, order);
      return null;
    }
    await capture(db, order, 'demo_' + id);
    return ownedOrder(db, ctx, user, id);
  });
  requireThat(result, 409, 'Checkout expired. Start a new cart.');
  return result;
}

async function inspect(db, ctx, user, body) {
  const token = text(body.token, 32, 'bill code').toUpperCase();
  requireThat(typeof body.confirm === 'boolean', 400, 'Specify whether to confirm exit.');
  await checkActor(db, user);
  const {
    rows: [order],
  } = await db.query(
    `SELECT id,code,items,total,status FROM orders WHERE demo=$1 AND key_id IS NOT DISTINCT FROM $2
     AND code=$3 AND token=$4 AND user_id<>$5 FOR UPDATE`,
    [...scope(ctx), user.code, token, user.id],
  );
  requireThat(order, 404, 'Paid bill not found for this mart.');
  requireThat(order.status === 'paid', 409, 'This bill is no longer valid for exit.');
  if (body.confirm) {
    await db.query("UPDATE orders SET status='exited', exited_at=now() WHERE id=$1", [order.id]);
    await audit(db, user.id, 'exit.confirmed', order.id);
    order.status = 'exited';
  }
  // Never expose a shopper identity, payment reference or QR token at the gate.
  return order;
}

export function registerOrders(app, ctx) {
  registerReturns(app, ctx);

  app.post('/api/orders', async (req, res) => {
    const user = authorize(req, 'shopper');
    const input = checkoutInput(req.body);
    const { order, account } = await ctx.tx(null, (db) => reserve(db, ctx, user, input));
    res.json(receipt(account ? await preparePayment(ctx, order, account) : order));
  });

  app.get('/api/orders', async (req, res) => {
    const user = authorize(req, 'shopper');
    await expireOrders(ctx, user.id);
    const { rows } = await ctx.tx(user, (db) =>
      db.query(orderQuery + ' AND o.user_id=$3 ORDER BY o.created_at DESC,o.id DESC LIMIT 30', [
        ...scope(ctx),
        user.id,
      ]),
    );
    res.json(rows.map(receipt));
  });

  app.get('/api/orders/:id', async (req, res) => {
    const user = authorize(req, 'shopper');
    res.json(receipt(await refresh(ctx, user, uuid(req.params.id))));
  });

  app.post('/api/orders/:id/simulate', async (req, res) => {
    const user = authorize(req, 'shopper');
    res.json(receipt(await simulate(ctx, user, uuid(req.params.id), req.body.position)));
  });

  app.post('/api/exit', async (req, res) => {
    const user = authorize(req, 'exit');
    res.json(await ctx.tx(null, (db) => inspect(db, ctx, user, req.body)));
  });
}
