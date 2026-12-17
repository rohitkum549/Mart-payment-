import { getStore, saveProduct, transaction } from './db.js';
import { audit } from './operations-db.js';
import { requireThat } from './validation.js';
import { posCredentials, retailerBatch, retailerCode, retailerCursor } from './retailer.js';
export { posCredentials } from './retailer.js';

// Called inside the capture or refund transaction. Never send an unmatched
// return for a legacy purchase or a capture after all goods were released.
export function postSale(db, id, kind) {
  db.prepare(
    `INSERT INTO pos_events(code,orderId,kind,createdAt)
      SELECT o.code,o.id,?,? FROM orders o JOIN terms t ON t.orderId=o.id
      WHERE o.id=? AND t.late=0 AND
        (?='sale' OR EXISTS(SELECT 1 FROM pos_events WHERE orderId=o.id AND kind='sale'))
      ON CONFLICT(orderId,kind) DO NOTHING`,
  ).run(kind, new Date().toISOString(), id, kind);
}

function latest(db, code) {
  return db.prepare('SELECT COALESCE(MAX(cursor),0) AS n FROM pos_events WHERE code=?').get(code).n;
}

function feed(db, code, after) {
  const through = latest(db, code);
  requireThat(
    after === 0 ||
      db.prepare('SELECT 1 FROM pos_events WHERE code=? AND cursor=?').get(code, after),
    409,
    'Unknown branch cursor.',
  );
  const rows = db
    .prepare(
      `SELECT e.cursor,e.kind,e.orderId,e.createdAt,o.total,o.items
    FROM pos_events e JOIN orders o ON o.id=e.orderId
    WHERE e.code=? AND e.cursor>? ORDER BY e.cursor LIMIT 100`,
    )
    .all(code, after);
  const events = rows.map((row) => ({
    ...row,
    items: JSON.parse(row.items).map(({ barcode, quantity, price, offerCode }) => ({
      barcode,
      quantity,
      price,
      offerCode,
    })),
  }));
  const next = events.at(-1)?.cursor ?? after;
  const revision =
    db.prepare('SELECT revision FROM pos_sync WHERE code=?').get(code)?.revision ?? 0;
  return { code, revision, events, next, more: next < through };
}

function sync(db, code, input) {
  const { revision, through, packs, hash } = retailerBatch(code, input);
  const last = db.prepare('SELECT revision,digest FROM pos_sync WHERE code=?').get(code);
  if (last?.revision === revision && last.digest === hash)
    return { code, revision, replayed: true };
  requireThat(revision === (last?.revision ?? 0) + 1, 409, 'Use the next POS revision.');
  requireThat(
    through === latest(db, code),
    409,
    'Post all outstanding sales and returns before counting stock.',
  );
  const holds = db
    .prepare(
      `SELECT m.barcode,-SUM(m.delta) AS packs FROM movements m JOIN terms t ON m.orderId=t.orderId
    WHERE m.code=? AND m.reason='reserve' AND t.state='open' AND t.expires IS NOT NULL GROUP BY m.barcode`,
    )
    .all(code);
  const reserved = new Map(holds.map((row) => [row.barcode, row.packs]));
  for (const item of packs) {
    const units = item.stock - (reserved.get(item.barcode) ?? 0);
    requireThat(units >= 0, 409, 'On-hand count is below active reservations.');
    saveProduct(db, code, item, 0);
    const previous = db
      .prepare('SELECT units FROM stock WHERE code=? AND barcode=?')
      .get(code, item.barcode).units;
    db.prepare('UPDATE stock SET units=? WHERE code=? AND barcode=?').run(
      units,
      code,
      item.barcode,
    );
    if (units !== previous)
      db.prepare(
        "INSERT INTO movements(code,barcode,delta,actor,reason,createdAt) VALUES(?,?,?,'pos',?,?)",
      ).run(code, item.barcode, units - previous, 'Revision ' + revision, new Date().toISOString());
  }
  db.prepare(
    'INSERT INTO pos_sync VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET revision=excluded.revision,digest=excluded.digest',
  ).run(code, revision, hash);
  audit(db, 'pos', 'Catalogue revision ' + revision, code);
  return { code, revision, replayed: false };
}

export function registerPos(app, db, keys) {
  const credentials = posCredentials(keys);
  const path = '/api/pos/:code';
  function authenticate(req) {
    const code = retailerCode(req, credentials);
    getStore(db, code);
    return code;
  }
  app.get(path, (req, res) => {
    const code = authenticate(req);
    const after = retailerCursor(req);
    res.json(transaction(db, () => feed(db, code, after)));
  });
  app.put(path, (req, res) => {
    const code = authenticate(req);
    res.json(transaction(db, () => sync(db, code, req.body)));
  });
}
