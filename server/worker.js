import { capture } from './orders.js';
import { finishRefund } from './actions.js';
import { expireHolds } from './stock.js';
import { reconcile } from './settlements.js';

// Each network operation is a GET. The oldest checks go first, even after failure.
export async function reviewPayments(db, payments, { refunds = false, limit = 50 } = {}) {
  expireHolds(db);
  const counts = {};
  function count(key) {
    counts[key] = (counts[key] || 0) + 1;
  }
  const rows = db
    .prepare(
      `SELECT o.*,t.state FROM orders o JOIN terms t ON o.id=t.orderId
    LEFT JOIN provider_checks c ON c.orderId=o.id
    WHERE o.keyId=? AND ((o.status='pending' AND (t.state='open' OR (t.state='cancelled' AND o.createdAt>?)))
    OR (?=1 AND t.state IN ('processing','review') AND NOT EXISTS(SELECT 1 FROM refund_exceptions WHERE orderId=o.id)))
    ORDER BY c.checkedAt, o.createdAt LIMIT ?`,
    )
    .all(payments.keyId, new Date(Date.now() - 24 * 3600000).toISOString(), Number(refunds), limit);
  for (const row of rows) {
    try {
      if (row.status === 'pending') {
        const paymentId = await payments.findCapture(row.providerOrderId, row.total);
        if (paymentId) {
          capture(db, row.id, paymentId);
          count('captured');
        } else count('uncaptured');
      } else {
        const result = await payments.refund(row, true);
        count(finishRefund(db, row.id, result, 'reconciliation'));
      }
    } catch {
      count('lookup_error');
    }
    db.prepare(
      'INSERT INTO provider_checks VALUES(?,?) ON CONFLICT(orderId) DO UPDATE SET checkedAt=excluded.checkedAt',
    ).run(row.id, Date.now());
  }
  for (const row of await reconcile(db, payments, limit)) count('transfer_' + row.status);
  const { exceptions } = db.prepare('SELECT COUNT(*) exceptions FROM refund_exceptions').get();
  if (exceptions) counts.external_refunds = exceptions;
  const alert = Object.keys(counts).some((key) =>
    /lookup_error|review|failed|reversed|external_refunds/.test(key),
  );
  return { counts, alert };
}
