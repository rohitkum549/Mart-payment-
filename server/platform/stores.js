import { checkRadius, requireThat, storeCode } from '../validation.js';
import { authorize } from './access.js';
import { registerAdmin } from './admin.js';
import { cartSnapshot, editCart } from './cart.js';

const fields = 'code,name,address,area,radius,latitude,longitude,status';

async function nearby(db, position) {
  requireThat(position, 403, 'Allow location access to find a nearby mart.');
  const { latitude, longitude, accuracy } = position;
  requireThat(
    Number.isFinite(latitude) &&
      Math.abs(latitude) <= 90 &&
      Number.isFinite(longitude) &&
      Math.abs(longitude) <= 180 &&
      Number.isFinite(accuracy) &&
      accuracy >= 0,
    400,
    'Invalid position.',
  );
  // Keep the GiST-indexed distance predicate in SQL. Never save the search fix.
  const result = await db.query(
    `WITH origin AS (SELECT ST_SetSRID(ST_MakePoint($1,$2),4326)::geography AS point)
     SELECT ${fields}, round(ST_Distance(location,point))::integer AS distance
       FROM marts CROSS JOIN origin
      WHERE status='active' AND ST_DWithin(location,point,5000)
      ORDER BY ST_Distance(location,point),code LIMIT 20`,
    [longitude, latitude],
  );
  return result.rows;
}

async function activeMart(db, code, position, lock = false) {
  const result = await db.query(
    `SELECT ${fields} FROM marts WHERE code=$1 AND status='active'${lock ? ' FOR SHARE' : ''}`,
    [code],
  );
  requireThat(result.rowCount === 1, 403, 'This mart is unavailable.');
  const mart = result.rows[0];
  checkRadius(mart, position, true);
  return mart;
}

async function checkVisit(db, user, code, position, lock) {
  await activeMart(db, code, position, lock);
  const visit = await db.query(
    `SELECT code FROM visits WHERE user_id=$1 AND code=$2 AND expires_at>now() FOR SHARE`,
    [user.id, code],
  );
  requireThat(visit.rowCount === 1, 403, 'Re-enter your mart before shopping.');
}

// Checkout supplies its own transaction. Always scope reads by the verified
// shopper even when the payment engine is running under its internal role.
export async function readCart(db, user, code, position, lock = false) {
  requireThat(user?.role === 'shopper', 403, 'A shopper account is required.');
  await checkVisit(db, user, code, position, lock);
  return cartSnapshot(db, user, code, lock ? 'checkout' : 'read');
}

async function visit(db, user, input) {
  const code = storeCode(input.code);
  const mart = await activeMart(db, code, input.position);
  await db.query(
    `INSERT INTO visits(user_id,code,expires_at) VALUES ($1,$2,now()+interval '2 hours')
     ON CONFLICT (user_id) DO UPDATE SET code=excluded.code,expires_at=excluded.expires_at`,
    [user.id, code],
  );
  await db.query('INSERT INTO carts (user_id,code) VALUES ($1,$2) ON CONFLICT DO NOTHING', [
    user.id,
    code,
  ]);
  const cart = await cartSnapshot(db, user, code, 'review');
  const products = await db.query(
    'SELECT barcode,name,pack,category,price,stock,active,image,offer FROM products WHERE code=$1 AND active ORDER BY barcode',
    [code],
  );
  return { mart, products: products.rows, cart };
}

export function registerStores(app, ctx) {
  app.post('/api/nearby', async (req, res) => {
    const user = authorize(req, 'shopper');
    res.json(await ctx.tx(user, (db) => nearby(db, req.body?.position)));
  });
  app.post('/api/visit', async (req, res) => {
    const user = authorize(req, 'shopper');
    res.json(await ctx.tx(user, (db) => visit(db, user, req.body ?? {})));
  });
  app.put('/api/cart', async (req, res) => {
    const user = authorize(req, 'shopper');
    const code = storeCode(req.body?.code);
    const cart = await ctx.tx(user, async (db) => {
      await checkVisit(db, user, code, req.body.position, false);
      return editCart(db, user, code, req.body);
    });
    res.json(cart);
  });
  registerAdmin(app, ctx);
}
