import { requireThat } from './validation.js';

export function destination(accounts, code) {
  const account = accounts?.[code];
  requireThat(
    typeof account === 'string' && /^acc_[a-zA-Z0-9]{1,64}$/.test(account),
    503,
    'Payments are unavailable for this mart. Ask the store manager for help.',
  );
  return account;
}

export function report(db, code) {
  return db
    .prepare(
      `SELECT o.id, o.total, o.paidAt, COALESCE(t.bps,0) bps, COALESCE(t.commission,0) commission,
      COALESCE(t.martAmount,o.total) martAmount, COALESCE(t.state,'open') resolution, COALESCE(r.status,'legacy') AS status,
      r.transferId, r.checkedAt FROM orders o LEFT JOIN order_routes r ON o.id=r.orderId LEFT JOIN terms t ON t.orderId=o.id
      WHERE o.code=? AND o.paidAt IS NOT NULL ORDER BY o.paidAt DESC, o.rowid DESC LIMIT 50`,
    )
    .all(code);
}

function classify(route, transfers) {
  // A platform order has exactly one beneficiary. Never infer settlement from capture.
  if (transfers.length === 0 && !route.transferId) return { status: 'pending' };
  const [t] = transfers;
  if (
    transfers.length !== 1 ||
    t?.entity !== 'transfer' ||
    !/^trf_[a-zA-Z0-9]+$/.test(t.id) ||
    (route.transferId && t.id !== route.transferId) ||
    t.recipient !== route.account ||
    (t.source !== route.paymentId && t.source !== route.providerOrderId) ||
    t.currency !== 'INR' ||
    t.amount !== route.total
  )
    return { status: 'review' };
  let status = 'review';
  if (t.amount_reversed > 0 || ['reversed', 'partially_reversed'].includes(t.status))
    status = 'reversed';
  else if (t.status === 'failed') status = 'failed';
  else if (['created', 'pending'].includes(t.status)) status = 'pending';
  else if (t.status === 'processed' && t.amount_reversed === 0) {
    if (t.settlement_status === 'on_hold' || t.on_hold) status = 'held';
    else status = t.settlement_status === 'settled' ? 'settled' : 'processed';
  }
  return { status, transferId: t.id };
}

// This job only reads provider state. Unknown responses and network failures never send funds.
export async function reconcile(db, payments, limit = 100) {
  const rows = db
    .prepare(
      `SELECT r.*, o.paymentId, o.providerOrderId, COALESCE(t.martAmount,o.total) AS total
    FROM order_routes r JOIN orders o ON o.id=r.orderId LEFT JOIN terms t ON t.orderId=o.id
    WHERE o.paidAt IS NOT NULL AND o.keyId=? AND o.providerOrderId IS NOT NULL
    ORDER BY r.checkedAt, o.paidAt LIMIT ?`,
    )
    .all(payments.keyId, limit);
  const save =
    db.prepare(`UPDATE order_routes SET status=?, transferId=COALESCE(?,transferId), checkedAt=?
    WHERE orderId=? AND checkedAt IS ?`);
  const results = [];
  for (const row of rows) {
    const now = new Date().toISOString();
    try {
      const { status, transferId } = classify(row, await payments.transfers(row.paymentId));
      const updated = save.run(status, transferId ?? null, now, row.orderId, row.checkedAt);
      if (updated.changes) results.push({ id: row.orderId, status });
    } catch {
      // Rotate through the queue even during an outage. Preserve the last confirmed state.
      db.prepare('UPDATE order_routes SET checkedAt=? WHERE orderId=? AND checkedAt IS ?').run(
        now,
        row.orderId,
        row.checkedAt,
      );
      results.push({ id: row.orderId, status: 'lookup_error' });
    }
  }
  return results;
}
