import { postSale } from './pos.js';
import { guest, staff } from './auth.js';
import { transaction } from './db.js';
import { audit } from './operations-db.js';
import { release } from './stock.js';
import { requireThat, text } from './validation.js';

export function terms(db, id) {
  return db.prepare('SELECT * FROM terms WHERE orderId=?').get(id);
}

export function resolved(db, order) {
  const t = terms(db, order.id);
  if (!t)
    return { ...order, token: order.status === 'paid' ? order.token : null, refundEligible: false };
  const status = ['open', 'declined'].includes(t.state) ? order.status : t.state;
  return {
    ...order,
    status,
    refundEligible: status === 'paid',
    token: status === 'paid' ? order.token : null,
    reason: t.reason,
    expiresAt: t.expires ? new Date(t.expires).toISOString() : null,
    refundId: t.refundId,
  };
}

function decide(db, order, action, reason, actor) {
  const id = order.id,
    t = terms(db, id);
  requireThat(t, 409, 'Older orders require manual review.');
  let next;
  switch (action) {
    case 'cancel':
      requireThat(
        order.status === 'pending' && t.state === 'open',
        409,
        'Only pending orders can be cancelled.',
      );
      next = 'cancelled';
      release(db, id);
      break;
    case 'request':
      requireThat(
        order.status === 'paid' && ['open', 'declined'].includes(t.state),
        409,
        'This bill cannot be refunded here.',
      );
      next = 'requested';
      break;
    case 'decline':
      requireThat(t.state === 'requested' && !t.late, 409, 'This request cannot be declined.');
      next = 'declined';
      break;
    case 'approve':
      requireThat(t.state === 'requested', 409, 'This request was already handled.');
      next = 'processing';
      break;
    case 'check':
      requireThat(['review', 'processing'].includes(t.state), 409, 'No provider refund to check.');
      return;
    default:
      requireThat(false, 400, 'Invalid order action.');
  }
  const note =
    action === 'cancel'
      ? 'Cancelled by shopper'
      : action === 'approve'
        ? t.reason
        : text(reason, 200, 'reason');
  db.prepare('UPDATE terms SET state=?,reason=?,expires=NULL WHERE orderId=?').run(next, note, id);
  audit(db, actor, next, id);
}

// HTTP decisions, verified callbacks and the read-only worker converge here.
// A later stale response must never reopen a completed refund or double-restock.
export function finishRefund(db, id, result, actor) {
  return transaction(db, () => {
    const current = terms(db, id);
    if (!current || !['processing', 'review'].includes(current.state)) return current?.state;
    if (db.prepare('SELECT 1 FROM refund_exceptions WHERE orderId=?').get(id)) return 'review';
    const matches = result && (!current.refundId || current.refundId === result.id);
    const state = !matches
      ? 'review'
      : result.status === 'processed'
        ? 'refunded'
        : result.status === 'pending'
          ? 'processing'
          : 'review';
    if (state === 'refunded') {
      release(db, id);
      postSale(db, id, 'return');
    }
    const refundId = matches ? result.id : null;
    if (current.state !== state || (refundId && !current.refundId)) {
      db.prepare('UPDATE terms SET state=?,refundId=COALESCE(refundId,?) WHERE orderId=?').run(
        state,
        refundId,
        id,
      );
      audit(db, actor, state, id);
    }
    return state;
  });
}

export function receiveRefund(db, event, keyId) {
  const o = db
    .prepare('SELECT * FROM orders WHERE paymentId=? AND keyId=?')
    .get(event.paymentId, keyId);
  requireThat(o, 409, 'Wait for the matching payment capture.');
  const t = terms(db, o.id);
  if (t?.state === 'refunded' && t.refundId === event.id) return;
  if (
    t &&
    ['review', 'processing'].includes(t.state) &&
    event.receipt === o.id &&
    event.total === o.total &&
    (!t.refundId || t.refundId === event.id)
  ) {
    finishRefund(db, o.id, event, 'webhook');
    return;
  }
  // An external or partial refund has no confirmed goods return. Freeze an
  // unused bill, but never assume the returned units can go back on sale.
  transaction(db, () => {
    const mark = db
      .prepare('INSERT OR IGNORE INTO refund_exceptions VALUES(?,?)')
      .run(o.id, event.id);
    if (!mark.changes) return;
    if (o.status === 'paid' && t?.state !== 'refunded')
      db.prepare(
        `INSERT INTO terms(orderId,bps,commission,martAmount,state,reason)
        VALUES(?,0,0,?,'review','External refund. Contact payment support.')
        ON CONFLICT(orderId) DO UPDATE SET state='review',reason=excluded.reason`,
      ).run(o.id, o.total);
    audit(db, 'webhook', 'External refund requires review', o.id);
  });
}

export function registerActions(app, { db, demo, payments, allowRefunds }) {
  app.get('/api/refunds', (req, res) => {
    const { code } = staff(req, 'admin');
    const cases = db
      .prepare(
        `SELECT o.id,o.total,o.items,o.paidAt,t.state,t.reason,t.late,t.refundId FROM orders o
    JOIN terms t ON t.orderId=o.id WHERE o.code=? AND t.state IN ('requested','processing','review') ORDER BY o.paidAt`,
      )
      .all(code)
      .map((row) => ({ ...row, items: JSON.parse(row.items), late: !!row.late }));
    res.json(cases);
  });
  app.post('/api/orders/:id/action', async (req, res) => {
    const { action, reason } = req.body;
    const id = req.params.id;
    const shopper = ['cancel', 'request'].includes(action);
    const actor = shopper ? guest(req) : staff(req, 'admin');
    const remote = ['approve', 'check'].includes(action);
    const order = transaction(db, () => {
      const order = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
      requireThat(
        order && (shopper ? order.guest === actor.owner : order.code === actor.code),
        404,
        'Order not found.',
      );
      if (remote)
        requireThat(
          !db.prepare('SELECT 1 FROM refund_exceptions WHERE orderId=?').get(id),
          409,
          'External refund requires provider support.',
        );
      if (remote && !demo)
        requireThat(
          allowRefunds && order.keyId === payments.keyId,
          503,
          'Provider refunds are disabled for this deployment.',
        );
      decide(db, order, action, reason, shopper ? 'shopper' : actor.username);
      return order;
    });
    if (remote) {
      // The durable processing state is committed before any outbound request.
      // A retry only looks up the original receipt and cannot submit a second refund.
      let result;
      try {
        result = demo
          ? { id: 'demo_' + id, status: 'processed' }
          : await payments.refund(order, action === 'check');
      } catch {
        result = null;
      }
      finishRefund(db, id, result, actor.username);
    }
    res.json({ status: terms(db, id).state });
  });
}
