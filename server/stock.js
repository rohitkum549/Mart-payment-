import { transaction } from './db.js';
import { requireThat, text } from './validation.js';
import { audit } from './operations-db.js';

function move(db, code, barcode, delta, actor, reason, orderId = null) {
  const updated = db
    .prepare('UPDATE stock SET units=units+? WHERE code=? AND barcode=? AND units+?>=0')
    .run(delta, code, barcode, delta);
  requireThat(updated.changes === 1, 409, 'Insufficient stock. Review your cart.');
  db.prepare(
    'INSERT INTO movements(code,barcode,delta,actor,reason,orderId,createdAt) VALUES(?,?,?,?,?,?,?)',
  ).run(code, barcode, delta, actor, reason, orderId, new Date().toISOString());
}

export function setStock(db, user, barcode, input) {
  const { units, expected } = input;
  const reason = text(input.reason, 100, 'stock adjustment reason');
  requireThat(
    Number.isSafeInteger(units) && units >= 0 && units <= 10000000,
    400,
    'Enter 0–10,000,000 whole packs.',
  );
  transaction(db, () => {
    const { code, username } = user;
    const row = db.prepare('SELECT units FROM stock WHERE code=? AND barcode=?').get(code, barcode);
    requireThat(row, 404, 'Product not found.');
    requireThat(expected === row.units, 409, 'Stock changed. Refresh counts and retry.');
    move(db, code, barcode, units - expected, username, reason);
    audit(db, username, 'Stock ' + expected + ' → ' + units, code + ' · ' + barcode);
  });
}

export function reserve(db, id, code, items, split) {
  db.prepare('INSERT INTO terms(orderId,bps,commission,martAmount,expires) VALUES(?,?,?,?,?)').run(
    id,
    split.bps,
    split.commission,
    split.martAmount,
    Date.now() + 15 * 60 * 1000,
  );
  for (const item of items) move(db, code, item.barcode, -item.quantity, 'system', 'reserve', id);
}

export function release(db, id) {
  const rows = db
    .prepare(
      "SELECT * FROM movements WHERE orderId=? AND reason='reserve' AND NOT EXISTS(SELECT 1 FROM movements WHERE orderId=? AND reason='release')",
    )
    .all(id, id);
  for (const m of rows) move(db, m.code, m.barcode, -m.delta, 'system', 'release', id);
}

export function expireHolds(db) {
  const now = Date.now();
  const expired = db
    .prepare("SELECT orderId FROM terms WHERE expires<=? AND state='open'")
    .all(now);
  if (expired.length)
    transaction(db, () => {
      for (const { orderId } of expired) {
        const result = db
          .prepare(
            "UPDATE terms SET state='cancelled',reason='Payment window expired',expires=NULL WHERE orderId=? AND expires<=? AND state='open'",
          )
          .run(orderId, now);
        if (result.changes) release(db, orderId);
      }
    });
}
