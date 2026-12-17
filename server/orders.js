import { postSale } from './pos.js';
import { receiveRefund, resolved, terms } from './actions.js';
import { ensureOpen, priceSplit } from './operations-db.js';
import { expireHolds, reserve } from './stock.js';
import { randomBytes, randomUUID } from 'node:crypto';
import { destination, report } from './settlements.js';
import { guest, staff } from './auth.js';
import { getStore, transaction } from './db.js';
import { checkRadius, checkout, RequestError, requireThat, text } from './validation.js';

function publicOrder(db, row) {
  const { guest, basket, exitedBy, items, ...order } = resolved(db, row);
  return { ...order, demo: !order.providerOrderId, items: JSON.parse(items) };
}

export function history(db, guestId) {
  return db
    .prepare('SELECT * FROM orders WHERE guest=? ORDER BY createdAt DESC, rowid DESC')
    .all(guestId)
    .map((row) => publicOrder(db, row));
}

function freezeBasket(db, code, lines) {
  const lookup = db.prepare('SELECT data FROM products WHERE code=? AND barcode=?');
  const items = lines.map((line) => {
    const row = lookup.get(code, line.barcode);
    const item = row && JSON.parse(row.data);
    const offer = line.offerCode ? item?.offer : null;
    if (line.offerCode) {
      requireThat(
        offer && offer.code === line.offerCode && Date.parse(offer.expiresAt) > Date.now(),
        409,
        'Offer expired or changed. Review your cart before paying.',
      );
    }
    requireThat(
      item?.active && (offer?.price ?? item.price) === line.price,
      409,
      'Prices or availability changed. Refresh the store and review your cart.',
    );
    const { offer: unused, ...pack } = item;
    return {
      ...pack,
      quantity: line.quantity,
      ...(offer ? { offerCode: offer.code, regularPrice: item.price, price: offer.price } : {}),
    };
  });
  const total = items.reduce((sum, item) => sum + item.quantity * item.price, 0);
  return { items, total };
}

function ownedOrder(db, id, guestId) {
  const row = db.prepare('SELECT * FROM orders WHERE id=? AND guest=?').get(id, guestId);
  requireThat(row, 404, 'Order not found.');
  return row;
}

// Push (webhook) and pull (payment lookup) may arrive in any order.
// Only the first matching capture mints a token. Never reopen an exited bill.
export function capture(db, id, paymentId) {
  // An upstream lookup can finish after the deadline even if it started in time.
  expireHolds(db);
  return transaction(db, () => {
    const duplicate = db.prepare('SELECT id FROM orders WHERE paymentId=?').get(paymentId);
    requireThat(!duplicate || duplicate.id === id, 409, 'Payment already linked to another bill.');
    const recorded = db
      .prepare(
        `UPDATE orders SET status='paid', token=?, paymentId=?, paidAt=?
      WHERE id=? AND status='pending'`,
      )
      .run(randomBytes(12).toString('hex').toUpperCase(), paymentId, new Date().toISOString(), id);
    // If capture arrived after the hold ended, it is a refund case, never an exit.
    db.prepare(
      `UPDATE terms SET expires=NULL,
      late=CASE WHEN state='cancelled' THEN 1 ELSE late END,
      reason=CASE WHEN state='cancelled' THEN 'Payment arrived after cancellation' ELSE reason END,
      state=CASE WHEN state='cancelled' THEN 'requested' ELSE state END WHERE orderId=?`,
    ).run(id);
    const order = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
    requireThat(order.paymentId === paymentId, 409, 'Bill already has a different payment.');
    if (recorded.changes) postSale(db, id, 'sale');
    return order;
  });
}

async function providerRequest(operation) {
  try {
    return await operation();
  } catch {
    throw new RequestError(502, 'Payment provider unavailable. Check the order status and retry.');
  }
}

export function paymentEvent({ demo, db, payments }) {
  return (req, res) => {
    requireThat(!demo, 404, 'Payment notifications are disabled in the demo.');
    let event;
    try {
      event = payments.verifyWebhook(req.body, req.get('X-Razorpay-Signature'));
    } catch {
      throw new RequestError(400, 'Invalid payment notification.');
    }
    if (event?.kind === 'refund') receiveRefund(db, event, payments.keyId);
    else if (event) {
      const order = db
        .prepare('SELECT id, total FROM orders WHERE providerOrderId=? AND keyId=?')
        .get(event.providerOrderId, payments.keyId);
      requireThat(order, 404, 'Payment order not found.');
      requireThat(order.total === event.total, 409, 'Payment amount does not match.');
      capture(db, order.id, event.paymentId);
    }
    res.json({ ok: true });
  };
}

export function registerOrders(app, { demo, db, payments, requireLocation, routeAccounts }) {
  app.get('/api/settlements', (req, res) => res.json(report(db, staff(req, 'admin').code)));

  // This service runs one Node process. Coalesce simultaneous retries during
  // the network call, then rely on the durable unique key for later retries.
  const inFlight = new Map();
  app.post('/api/orders', async (req, res) => {
    const { owner: guestId, code: visit, visitExpires, shopper } = guest(req);
    requireThat(demo || shopper, 401, 'Sign in before checkout.');
    const { requestId, code, items } = checkout(req.body);
    requireThat(
      visit === code && visitExpires > Date.now(),
      403,
      'Re-enter the store to check out.',
    );
    const store = getStore(db, code);
    ensureOpen(db, code);
    checkRadius(store, req.body.position, requireLocation);
    const basket = JSON.stringify({ code, items });
    const key = guestId + ':' + requestId;
    const existing = db
      .prepare('SELECT * FROM orders WHERE guest=? AND requestId=?')
      .get(guestId, requestId);
    const active = inFlight.get(key);
    if (existing || active) {
      requireThat(
        (existing ?? active).basket === basket,
        409,
        'This request ID was used for a different cart.',
      );
      // An old pending payment must not bypass a price change or product withdrawal.
      if (existing?.status === 'pending') {
        requireThat(
          terms(db, existing.id)?.state === 'open',
          409,
          'Checkout expired. Start a new basket.',
        );
        freezeBasket(db, code, items);
      }
      return res.json(publicOrder(db, existing ?? (await active.result)));
    }

    const frozen = transaction(db, () => freezeBasket(db, code, items));
    const split = priceSplit(db, code, frozen.total);
    for (const line of items) {
      const row = db
        .prepare('SELECT units FROM stock WHERE code=? AND barcode=?')
        .get(code, line.barcode);
      requireThat(row && row.units >= line.quantity, 409, 'Insufficient stock. Review your cart.');
    }
    const account = demo ? 'demo:' + code : destination(routeAccounts, code);
    const id = randomUUID();
    const result = (async () => {
      const providerOrderId = demo
        ? null
        : await providerRequest(() =>
            payments.createOrder({
              id,
              total: frozen.total,
              account,
              martAmount: split.martAmount,
            }),
          );
      if (!demo) {
        requireThat(
          typeof providerOrderId === 'string' && /^order_[A-Za-z0-9_-]+$/.test(providerOrderId),
          502,
          'Payment provider did not issue an order ID.',
        );
      }
      return transaction(db, () => {
        db.prepare(
          `INSERT INTO orders
        (id, guest, requestId, basket, code, storeName, address, createdAt, items, total, providerOrderId, keyId)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          id,
          guestId,
          requestId,
          basket,
          code,
          store.name,
          store.address,
          new Date().toISOString(),
          JSON.stringify(frozen.items),
          frozen.total,
          providerOrderId,
          demo ? null : payments.keyId,
        );
        db.prepare('INSERT INTO order_routes (orderId,account,status) VALUES (?,?,?)').run(
          id,
          account,
          demo ? 'simulated' : 'pending',
        );
        ensureOpen(db, code);
        reserve(db, id, code, items, split);
        return ownedOrder(db, id, guestId);
      });
    })();
    inFlight.set(key, { result, basket });
    try {
      res.json(publicOrder(db, await result));
    } finally {
      inFlight.delete(key);
    }
  });

  app.get('/api/orders/:id', async (req, res) => {
    const guestId = guest(req).owner;
    const row = ownedOrder(db, req.params.id, guestId);
    if (row.status === 'pending' && !demo) {
      const paymentId = await providerRequest(() =>
        payments.findCapture(row.providerOrderId, row.total),
      );
      if (paymentId) capture(db, row.id, paymentId);
    }
    res.json(publicOrder(db, ownedOrder(db, row.id, guestId)));
  });

  app.post('/api/orders/:id/simulate', (req, res) => {
    requireThat(demo, 404, 'Simulation is disabled.');
    const order = ownedOrder(db, req.params.id, guest(req).owner);
    if (order.status === 'pending') {
      requireThat(terms(db, order.id)?.state === 'open', 409, 'Checkout expired or cancelled.');
      ensureOpen(db, order.code);
      freezeBasket(db, order.code, JSON.parse(order.basket).items);
    }
    if (requireLocation && order.status === 'pending') {
      const current = guest(req);
      requireThat(
        current.code === order.code && current.visitExpires > Date.now(),
        403,
        'Re-enter the store first.',
      );
      checkRadius(getStore(db, order.code), req.body.position, true);
    }
    res.json(publicOrder(db, capture(db, order.id, 'demo_' + order.id)));
  });

  app.post('/api/exit', (req, res) => {
    const user = staff(req, 'exit');
    const token = text(req.body.token, 64, 'bill code').toUpperCase();
    requireThat(typeof req.body.confirm === 'boolean', 400, 'Specify whether to confirm exit.');
    const order = transaction(db, () => {
      const lookup = db.prepare('SELECT * FROM orders WHERE token=? AND code=?');
      const row = lookup.get(token, user.code);
      requireThat(row, 404, 'Paid bill not found for this store.');
      requireThat(row.status === 'paid', 409, 'This bill has already been used for exit.');
      requireThat(resolved(db, row).status === 'paid', 409, 'Exit blocked for a refund.');
      if (!req.body.confirm) return row;
      db.prepare(
        `UPDATE orders SET status='exited', exitedAt=?, exitedBy=? WHERE id=? AND status='paid'`,
      ).run(new Date().toISOString(), user.username, row.id);
      return lookup.get(token, user.code);
    });
    res.json(publicOrder(db, order));
  });
}
