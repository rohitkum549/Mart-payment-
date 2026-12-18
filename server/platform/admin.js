import { branch, product, requireThat, storeCode, text } from '../validation.js';
import { databaseEvidence } from './schema.js';
import { authorize } from './access.js';

async function audit(db, user, event, subject) {
  await db.query('INSERT INTO audit(actor,event,subject) VALUES($1,$2,$3)', [
    user.id,
    event,
    subject,
  ]);
}

async function consoleData(db, user, target) {
  const data = { marts: [], areas: [], products: [], staff: [] };
  const superAdmin = user.role === 'super_admin';
  const byArea = user.role === 'admin';
  const marts = await db.query(
    `SELECT code,name,address,area,latitude,longitude,radius,status FROM marts
       WHERE $1::boolean OR area=$2 OR code=$3 ORDER BY area,name,code`,
    [superAdmin, byArea ? user.area : null, !superAdmin && !byArea ? user.code : null],
  );
  data.marts = marts.rows;
  if (superAdmin) {
    data.database = await databaseEvidence(db, target);
    const areas = await db.query('SELECT name FROM areas ORDER BY name');
    data.areas = areas.rows.map((row) => row.name);
    const staff = await db.query(
      `SELECT email,role,area,code FROM profiles
       WHERE role IN ('admin','catalogue','exit') AND NOT disabled ORDER BY email`,
    );
    data.staff = staff.rows;
  } else if (byArea) {
    data.areas = [user.area];
  } else if (user.role === 'catalogue') {
    const products = await db.query(
      `SELECT barcode,name,pack,category,price,stock,active,image,offer,xmin::text AS revision
       FROM products WHERE code=$1 ORDER BY name,barcode`,
      [user.code],
    );
    data.products = products.rows;
  }
  return data;
}

async function proposeMart(db, user, input) {
  requireThat(
    !Object.hasOwn(input, 'products') &&
      !Object.hasOwn(input, 'status') &&
      (!Object.hasOwn(input, 'area') || input.area === user.area),
    403,
    'Propose a mart in your assigned area only.',
  );
  const mart = branch(input);
  const result = await db.query(
    `INSERT INTO marts(code,name,address,area,latitude,longitude,radius,status,proposed_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,'pending',$8) ON CONFLICT (code) DO NOTHING`,
    [
      mart.code,
      mart.name,
      mart.address,
      user.area,
      mart.latitude,
      mart.longitude,
      mart.radius,
      user.id,
    ],
  );
  requireThat(result.rowCount === 1, 409, 'This mart code is in use.');
  await audit(db, user, 'mart.proposed', mart.code);
}

async function reviewMart(db, user, code, status) {
  requireThat(['active', 'rejected', 'suspended'].includes(status), 400, 'Invalid mart status.');
  const result = await db.query(
    `UPDATE marts SET status=$2 WHERE code=$1 AND (
        (status='pending' AND $2 IN ('active','rejected')) OR
        (status='active' AND $2='suspended') OR
        (status='suspended' AND $2='active')
      )`,
    [code, status],
  );
  requireThat(
    result.rowCount === 1,
    409,
    'Mart unavailable or status already changed. Refresh the console.',
  );
  await audit(db, user, 'mart.' + status, code);
}

async function assignStaff(db, user, input) {
  const email = text(input.email, 254, 'email').toLowerCase();
  const { role } = input;
  requireThat(['shopper', 'admin', 'catalogue', 'exit'].includes(role), 400, 'Invalid staff role.');
  const area = role === 'admin' ? text(input.area, 80, 'area') : null;
  const code = ['catalogue', 'exit'].includes(role) ? storeCode(input.code) : null;
  if (area) {
    const result = await db.query('SELECT name FROM areas WHERE name=$1', [area]);
    requireThat(result.rowCount, 400, 'Unknown area.');
  }
  if (code) {
    const result = await db.query(
      "SELECT code FROM marts WHERE code=$1 AND status='active' FOR SHARE",
      [code],
    );
    requireThat(result.rowCount, 400, 'Choose an active mart.');
  }
  // A super admin cannot grant that role or replace an existing super admin.
  const result = await db.query(
    `UPDATE profiles SET role=$2,area=$3,code=$4 WHERE email=$1 AND NOT disabled
       AND role<>'super_admin' AND id<>$5 RETURNING id`,
    [email, role, area, code, user.id],
  );
  requireThat(result.rowCount === 1, 404, 'No eligible registered account found.');
  const event = role === 'shopper' ? 'staff.revoked' : 'staff.assigned.' + role;
  await audit(db, user, event, [result.rows[0].id, area ?? code].filter(Boolean).join(' '));
}

async function writeProduct(db, user, barcode, input) {
  requireThat(
    input.code === undefined || input.code === user.code,
    403,
    'You cannot edit another mart.',
  );
  const pack = product(input);
  requireThat(pack.barcode === barcode, 400, 'Product barcodes must match.');
  requireThat(
    Number.isInteger(input.stock) && input.stock >= 0 && input.stock <= 10000000,
    400,
    'Invalid stock.',
  );
  const values = [
    user.code,
    barcode,
    pack.name,
    pack.pack,
    pack.category,
    pack.price,
    input.stock,
    pack.active,
    pack.image,
    pack.offer,
  ];
  const creating = input.revision === undefined;
  let result;
  if (creating) {
    result = await db.query(
      `INSERT INTO products(code,barcode,name,pack,category,price,stock,active,image,offer)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(code,barcode) DO NOTHING`,
      values,
    );
  } else {
    // xmin changes on every update, including stock reserved by checkout.
    requireThat(
      typeof input.revision === 'string' && /^\d{1,10}$/.test(input.revision),
      400,
      'Invalid product revision.',
    );
    result = await db.query(
      `UPDATE products SET name=$3,pack=$4,category=$5,price=$6,stock=$7,active=$8,image=$9,offer=$10
       WHERE code=$1 AND barcode=$2 AND xmin::text=$11`,
      [...values, input.revision],
    );
  }
  requireThat(
    result.rowCount === 1,
    409,
    'Product changed. Refresh the catalogue and review stock.',
  );
  await audit(
    db,
    user,
    creating ? 'product.created' : 'product.updated',
    user.code + '/' + barcode,
  );
}

export function registerAdmin(app, ctx) {
  app.get('/api/console', async (req, res) => {
    const user = authorize(req, 'super_admin', 'admin', 'catalogue', 'exit');
    res.json(
      await ctx.tx(user, (db) =>
        consoleData(db, user, ctx.target ?? { local: false, project: null }),
      ),
    );
  });
  app.post('/api/marts', async (req, res) => {
    const user = authorize(req, 'admin');
    await ctx.tx(user, (db) => proposeMart(db, user, req.body ?? {}));
    res.json({ ok: true });
  });
  app.put('/api/marts/:code', async (req, res) => {
    const user = authorize(req, 'super_admin');
    await ctx.tx(user, (db) => reviewMart(db, user, storeCode(req.params.code), req.body?.status));
    res.json({ ok: true });
  });
  app.put('/api/staff', async (req, res) => {
    const user = authorize(req, 'super_admin');
    await ctx.tx(user, (db) => assignStaff(db, user, req.body ?? {}));
    res.json({ ok: true });
  });
  app.put('/api/products/:barcode', async (req, res) => {
    const user = authorize(req, 'catalogue');
    await ctx.tx(user, (db) => writeProduct(db, user, req.params.barcode, req.body ?? {}));
    res.json({ ok: true });
  });
}
