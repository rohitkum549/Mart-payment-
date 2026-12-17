import { randomBytes } from 'node:crypto';
import { checkRadius, requireThat } from '../validation.js';

// Keep demo, Razorpay test and live records separate even in a shared database.
export function scope(ctx) {
  return [ctx.demo, ctx.demo ? null : ctx.payments.keyId];
}

export const orderQuery = `SELECT o.*, r.reason, r.decision, r.refund_id, r.external
  FROM orders o LEFT JOIN returns r ON r.order_id=o.id
  WHERE o.demo=$1 AND o.key_id IS NOT DISTINCT FROM $2`;

export function uuid(value) {
  requireThat(
    typeof value === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value),
    400,
    'Expected a UUID.',
  );
  return value.toLowerCase();
}

// System transactions can lock inventory and orders. Bind them to a still-active
// caller inside that transaction, including the staff assignment and branch.
export async function checkActor(db, user) {
  const result = await db.query(
    `SELECT 1 FROM profiles WHERE id=$1 AND NOT disabled AND
       ($2='shopper' OR (role=$2 AND area IS NOT DISTINCT FROM $3 AND code IS NOT DISTINCT FROM $4))
       FOR SHARE`,
    [user.id, user.role, user.area, user.code],
  );
  requireThat(result.rowCount, 403, 'Sign in again to access this portal.');
}

export function audit(db, actor, event, id) {
  return db.query('INSERT INTO audit(actor,event,subject) VALUES ($1,$2,$3)', [actor, event, id]);
}

export function exitToken() {
  return randomBytes(16).toString('hex').toUpperCase();
}

export async function confirmVisit(db, user, code, position) {
  const { rows } = await db.query(
    `SELECT m.latitude,m.longitude,m.radius FROM marts m JOIN visits v ON v.code=m.code
     WHERE v.user_id=$1 AND m.code=$2 AND m.status='active' AND v.expires_at>clock_timestamp()
     FOR SHARE OF m,v`,
    [user.id, code],
  );
  requireThat(rows[0], 403, 'Re-enter this mart before payment.');
  checkRadius(rows[0], position, true);
}

export function receipt(o) {
  return {
    id: o.id,
    code: o.code,
    items: o.items,
    total: o.total,
    status: o.status,
    requestId: o.request_id,
    cartVersion: o.cart_version,
    storeName: o.store_name,
    address: o.address,
    createdAt: o.created_at,
    paidAt: o.paid_at,
    exitedAt: o.exited_at,
    expiresAt: o.status === 'pending' ? o.expires_at : null,
    refundEligible: o.status === 'paid',
    reason: o.status === 'paid' ? o.decision : o.reason,
    refundId: o.refund_id,
    demo: o.demo,
    providerOrderId: o.provider_order_id,
    keyId: o.key_id,
    paymentId: o.payment_id,
    token: o.status === 'paid' ? o.token : null,
  };
}

export async function ownedOrder(db, ctx, user, id, lock = false) {
  const { rows } = await db.query(
    orderQuery + ' AND o.user_id=$3 AND o.id=$4' + (lock ? ' FOR UPDATE OF o' : ''),
    [...scope(ctx), user.id, id],
  );
  requireThat(rows.length, 404, 'Order not found.');
  return rows[0];
}

// Always lock inventory in the same order. A cancelled order can also
// receive a late capture and refund, so release must be idempotent.
export async function stock(db, order, reserve) {
  if (!reserve) {
    const updated = await db.query(
      'UPDATE orders SET released_at=now() WHERE id=$1 AND released_at IS NULL',
      [order.id],
    );
    if (!updated.rowCount) return;
  }
  for (const item of order.items.toSorted((a, b) => a.barcode.localeCompare(b.barcode))) {
    const delta = reserve ? -item.quantity : item.quantity;
    const updated = await db.query(
      `UPDATE products SET stock=stock+$3 WHERE code=$1 AND barcode=$2 AND stock+$3>=0`,
      [order.code, item.barcode, delta],
    );
    requireThat(updated.rowCount, 409, 'Stock changed. Review your cart.');
  }
}

export async function cancel(db, order, actor = null) {
  requireThat(order.status === 'pending', 409, 'Only pending orders can be cancelled.');
  await db.query("UPDATE orders SET status='cancelled' WHERE id=$1", [order.id]);
  await stock(db, order, false);
  await audit(db, actor, 'order.cancelled', order.id);
}

export async function expired(db, id) {
  const { rows } = await db.query(
    'SELECT expires_at<=clock_timestamp() AS expired FROM orders WHERE id=$1',
    [id],
  );
  return rows[0].expired;
}

// Recheck after locking. A webhook or shopper may have resolved a hold
// since the batch was selected. Keep individual transactions short.
export async function expireOrders(ctx, userId = null) {
  const { rows } = await ctx.tx(null, (db) =>
    db.query(
      `SELECT id FROM orders WHERE status='pending' AND expires_at<=now()
       AND demo=$1 AND key_id IS NOT DISTINCT FROM $2 AND ($3::uuid IS NULL OR user_id=$3)
       ORDER BY expires_at LIMIT 50`,
      [...scope(ctx), userId],
    ),
  );
  for (const { id } of rows) {
    await ctx.tx(null, async (db) => {
      const result = await db.query(
        "SELECT * FROM orders WHERE id=$1 AND status='pending' AND expires_at<=now() FOR UPDATE SKIP LOCKED",
        [id],
      );
      if (result.rowCount) await cancel(db, result.rows[0]);
    });
  }
}

// Only a verified provider result or a local demo payment can call this
// transition. All callers hold the order row lock for the whole update.
export async function capture(db, order, paymentId) {
  if (order.payment_id) {
    requireThat(order.payment_id === paymentId, 409, 'This bill already has a different payment.');
    return;
  }
  requireThat(['pending', 'cancelled'].includes(order.status), 409, 'Payment needs review.');
  const late = order.status === 'cancelled' || (await expired(db, order.id));
  if (late) {
    await stock(db, order, false);
    await db.query('INSERT INTO returns(order_id,reason) VALUES ($1,$2)', [
      order.id,
      'Payment received after cancellation or expiry. Refund required.',
    ]);
  }
  await db.query(
    'UPDATE orders SET payment_id=$2, paid_at=clock_timestamp(), status=$3, token=$4 WHERE id=$1',
    [order.id, paymentId, late ? 'requested' : 'paid', late ? null : exitToken()],
  );
  await audit(db, null, late ? 'payment.late' : 'payment.captured', order.id);
}
