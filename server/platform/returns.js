import { requireThat, text } from '../validation.js';
import { authorize } from './access.js';
import {
  audit,
  cancel,
  checkActor,
  exitToken,
  orderQuery,
  ownedOrder,
  scope,
  stock,
  uuid,
} from './order-state.js';

async function requestReturn(db, order, reason, user) {
  requireThat(order.status === 'paid', 409, 'Only a paid bill before exit can be returned.');
  await db.query(
    `INSERT INTO returns(order_id,reason) VALUES ($1,$2)
     ON CONFLICT (order_id) DO UPDATE SET reason=$2, decision=NULL, reviewed_by=NULL, created_at=now()`,
    [order.id, text(reason, 200, 'return reason')],
  );
  await db.query("UPDATE orders SET status='requested', token=NULL WHERE id=$1", [order.id]);
  await audit(db, user.id, 'return.requested', order.id);
}

async function review(db, ctx, user, id, action, reason) {
  const { rows } = await db.query(
    orderQuery +
      ` AND o.id=$3 AND o.user_id<>$4 AND EXISTS
       (SELECT 1 FROM marts WHERE code=o.code AND area=$5)
       AND EXISTS (SELECT 1 FROM returns WHERE order_id=o.id) FOR UPDATE OF o`,
    [...scope(ctx), id, user.id, user.area],
  );
  const order = rows[0];
  requireThat(order, 404, 'Return not found.');
  // Reload after acquiring the order lock so a concurrent webhook's hold is visible.
  const {
    rows: [info],
  } = await db.query('SELECT * FROM returns WHERE order_id=$1', [id]);
  requireThat(!info.external, 409, 'External refund. Contact payment support.');

  const decline = action === 'decline';
  if (action === 'check') {
    requireThat(['processing', 'review'].includes(order.status), 409, 'No refund to check.');
  } else {
    requireThat(order.status === 'requested', 409, 'This return is no longer awaiting approval.');
    requireThat(!decline || !order.released_at, 409, 'Late payments must be refunded.');
    await db.query('UPDATE returns SET decision=$2, reviewed_by=$3 WHERE order_id=$1', [
      id,
      text(reason, 200, 'review reason'),
      user.id,
    ]);
    // A declined request gets a fresh token. Never reactivate a previously shared QR.
    await db.query('UPDATE orders SET status=$2, token=$3 WHERE id=$1', [
      id,
      decline ? 'paid' : 'processing',
      decline ? exitToken() : null,
    ]);
    await audit(db, user.id, decline ? 'return.declined' : 'return.approved', id);
  }
  if (decline) return { status: 'paid' };
  requireThat(ctx.demo || ctx.allowRefunds, 503, 'Provider refunds are disabled.');
  return { order };
}

// Called after locking the order. Only a matching, completed, full refund
// releases the packs. A failed provider lookup never issues a new refund.
async function finish(db, order, result) {
  if (!['processing', 'review'].includes(order.status)) return order.status;
  const {
    rows: [info],
  } = await db.query('SELECT * FROM returns WHERE order_id=$1', [order.id]);
  if (info.external) return 'review';
  const matches = result?.id && (!info.refund_id || info.refund_id === result.id);
  let status = 'review';
  if (matches && result.status === 'processed') status = 'refunded';
  if (matches && result.status === 'pending') status = 'processing';
  if (matches && !info.refund_id) {
    await db.query('UPDATE returns SET refund_id=$2 WHERE order_id=$1', [order.id, result.id]);
  }
  if (status !== order.status) {
    await db.query('UPDATE orders SET status=$2 WHERE id=$1', [order.id, status]);
    if (status === 'refunded') await stock(db, order, false);
    await audit(db, null, 'refund.' + status, order.id);
  }
  return status;
}

async function refund(ctx, order, lookup) {
  const { id, payment_id: paymentId, total } = order;
  let result;
  try {
    result = ctx.demo
      ? { id: 'demo_' + id, status: 'processed' }
      : await ctx.payments.refund({ id, paymentId, total }, lookup);
  } catch {
    // A timeout can occur after acceptance. Keep the order in review.
    result = null;
  }
  return ctx.tx(null, async (db) => {
    const { rows } = await db.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [id]);
    return finish(db, rows[0], result);
  });
}

export async function receiveRefund(db, ctx, event) {
  const { rows } = await db.query(
    'SELECT * FROM orders WHERE demo=$1 AND key_id=$2 AND payment_id=$3 FOR UPDATE',
    [...scope(ctx), event.paymentId],
  );
  const order = rows[0];
  requireThat(order, 409, 'Wait for the matching payment.');
  const {
    rows: [info],
  } = await db.query('SELECT * FROM returns WHERE order_id=$1', [order.id]);
  if (info?.external) return;
  if (order.status === 'refunded' && info?.refund_id === event.id) return;
  if (
    ['processing', 'review'].includes(order.status) &&
    event.receipt === order.id &&
    event.total === order.total &&
    (!info.refund_id || info.refund_id === event.id)
  ) {
    await finish(db, order, event);
    return;
  }

  // A refund outside this workflow gives no proof the goods came back.
  // Freeze an unused bill and retain the original reason for investigation.
  await db.query(
    `INSERT INTO returns(order_id,reason,external) VALUES ($1,$2,true)
     ON CONFLICT (order_id) DO UPDATE SET external=true`,
    [order.id, 'External refund. Contact payment support.'],
  );
  if (!['exited', 'refunded'].includes(order.status)) {
    await db.query("UPDATE orders SET status='review', token=NULL WHERE id=$1", [order.id]);
  }
  await audit(db, null, 'refund.external', order.id);
}

export function registerReturns(app, ctx) {
  app.get('/api/refunds', async (req, res) => {
    const user = authorize(req, 'admin');
    const { rows } = await ctx.tx(user, (db) =>
      db.query(
        `SELECT o.id,o.code,o.items,o.total,o.status,r.reason,r.external,
       o.released_at IS NOT NULL AS late FROM orders o
       JOIN returns r ON r.order_id=o.id JOIN marts m ON m.code=o.code
       WHERE o.demo=$1 AND o.key_id IS NOT DISTINCT FROM $2 AND m.area=$3 AND o.user_id<>$4
       AND o.status IN ('requested','processing','review')
       ORDER BY r.created_at,o.id LIMIT 100`,
        [...scope(ctx), user.area, user.id],
      ),
    );
    res.json(rows);
  });

  app.post('/api/orders/:id/action', async (req, res) => {
    const { action, reason } = req.body;
    const shopper = ['cancel', 'request'].includes(action);
    const user = authorize(req, shopper ? 'shopper' : 'admin');
    requireThat(
      shopper || ['approve', 'decline', 'check'].includes(action),
      400,
      'Invalid order action.',
    );
    const id = uuid(req.params.id);
    const result = await ctx.tx(null, async (db) => {
      await checkActor(db, user);
      if (!shopper) return review(db, ctx, user, id, action, reason);
      const order = await ownedOrder(db, ctx, user, id, true);
      if (action === 'cancel') {
        await cancel(db, order, user.id);
        return { status: 'cancelled' };
      }
      await requestReturn(db, order, reason, user);
      return { status: 'requested' };
    });
    // Approval commits the processing state before any outbound call.
    const status = result.order
      ? await refund(ctx, result.order, action === 'check')
      : result.status;
    res.json({ status });
  });
}
