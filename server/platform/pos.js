import { posCredentials, retailerBatch, retailerCode, retailerCursor } from '../retailer.js';
import { requireThat } from '../validation.js';
import { audit, scope } from './order-state.js';

const events = `FROM pos_events e JOIN orders o ON o.id=e.order_id AND o.code=e.code
  WHERE e.code=$1 AND o.demo=$2 AND o.key_id IS NOT DISTINCT FROM $3`;

async function feed(db, ctx, code, after) {
  // Keep the feed accessible on suspension so the retailer can settle old sales.
  const {
    rows: [branch],
  } = await db.query(
    `
    SELECT coalesce(s.revision,0) AS revision FROM marts m LEFT JOIN pos_sync s USING(code)
    WHERE m.code=$1 AND m.status IN ('active','suspended')`,
    [code],
  );
  requireThat(branch, 404, 'Retailer branch not found.');
  const params = [code, ...scope(ctx), after];
  if (after) {
    const cursor = await db.query('SELECT 1 ' + events + ' AND e.cursor=$4', params);
    requireThat(cursor.rowCount, 409, 'Unknown branch cursor.');
  }
  const { rows } = await db.query(
    `
    SELECT e.cursor,e.kind,e.order_id AS "orderId",e.created_at AS "createdAt",o.total,o.items
    ${events} AND e.cursor>$4 ORDER BY e.cursor LIMIT 101`,
    params,
  );
  const page = rows.slice(0, 100).map((row) => ({
    ...row,
    cursor: Number(row.cursor),
    items: row.items.map(({ barcode, quantity, price, offerCode }) => ({
      barcode,
      quantity,
      price,
      offerCode,
    })),
  }));
  return {
    code,
    revision: Number(branch.revision),
    events: page,
    next: page.at(-1)?.cursor ?? after,
    more: rows.length > 100,
  };
}

async function replacePacks(db, code, packs) {
  // The upsert locks packs in checkout order. A separate statement then sees
  // reservations that committed while waiting for those rows (READ COMMITTED).
  await db.query(
    `
    INSERT INTO products(code,barcode,name,pack,category,price,stock,active,image,offer)
    SELECT $1,p.* FROM jsonb_to_recordset($2) AS p(
      barcode text, name text, pack text, category text, price int, stock int, active boolean, image int, offer jsonb
    ) ORDER BY barcode
    ON CONFLICT (code,barcode) DO UPDATE SET
      name=excluded.name,pack=excluded.pack,category=excluded.category,price=excluded.price,
      stock=excluded.stock,active=excluded.active,image=excluded.image,offer=excluded.offer`,
    [code, JSON.stringify(packs)],
  );
  // Don't lock order rows here. A refund already holds its order lock and must
  // acquire the same branch sync lock before releasing any inventory.
  const {
    rows: [{ valid }],
  } = await db.query(
    `
    WITH held AS (
      SELECT item->>'barcode' AS barcode,sum((item->>'quantity')::int) AS units
      FROM orders o CROSS JOIN LATERAL jsonb_array_elements(o.items) AS item
      WHERE o.code=$1 AND o.status='pending' AND o.released_at IS NULL
        AND item->>'barcode' = ANY($2::text[])
      GROUP BY item->>'barcode'
    ), deducted AS (
      UPDATE products p SET stock=p.stock-h.units FROM held h
      WHERE p.code=$1 AND p.barcode=h.barcode AND p.stock>=h.units RETURNING p.barcode
    )
    SELECT (SELECT count(*) FROM held)=(SELECT count(*) FROM deducted) AS valid`,
    [code, packs.map((p) => p.barcode)],
  );
  requireThat(valid, 409, 'On-hand count is below active reservations.');
}

async function sync(db, ctx, code, { revision, through, packs, hash }) {
  const branch = await db.query("SELECT 1 FROM marts WHERE code=$1 AND status='active' FOR SHARE", [
    code,
  ]);
  requireThat(branch.rowCount, 403, 'Store is unavailable.');
  await db.query('INSERT INTO pos_sync(code) VALUES ($1) ON CONFLICT DO NOTHING', [code]);
  const {
    rows: [last],
  } = await db.query('SELECT revision,digest FROM pos_sync WHERE code=$1 FOR UPDATE', [code]);
  if (revision === Number(last.revision) && hash === last.digest)
    return { code, revision, replayed: true };
  requireThat(revision === Number(last.revision) + 1, 409, 'Use the next POS revision.');
  const {
    rows: [latest],
  } = await db.query('SELECT e.cursor ' + events + ' ORDER BY e.cursor DESC LIMIT 1', [
    code,
    ...scope(ctx),
  ]);
  requireThat(
    through === Number(latest?.cursor ?? 0),
    409,
    'Apply all sales and returns before counting stock.',
  );
  await replacePacks(db, code, packs);
  await db.query('UPDATE pos_sync SET revision=$2,digest=$3 WHERE code=$1', [code, revision, hash]);
  await audit(db, null, 'pos.sync', code + '/' + revision);
  return { code, revision, replayed: false };
}

export function registerPos(app, ctx) {
  const keys = posCredentials(ctx.posKeys ?? {});
  app.get('/api/pos/:code', async (req, res) => {
    const code = retailerCode(req, keys);
    const after = retailerCursor(req);
    res.json(await ctx.tx(null, (db) => feed(db, ctx, code, after)));
  });
  app.put('/api/pos/:code', async (req, res) => {
    const code = retailerCode(req, keys);
    const input = retailerBatch(code, req.body);
    res.json(await ctx.tx(null, (db) => sync(db, ctx, code, input)));
  });
}
