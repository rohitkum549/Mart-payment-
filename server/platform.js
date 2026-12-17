import { randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { staff } from './auth.js';
import { transaction, getStore } from './db.js';
import { audit } from './operations-db.js';
import { branch, requireThat, text, storeCode } from './validation.js';
import { setStock } from './stock.js';
import { destination } from './settlements.js';

const derive = promisify(scrypt);
async function credentials(body) {
  const username = text(body.username, 64, 'username');
  const password = body.password;
  requireThat(
    /^[a-zA-Z0-9._-]{2,64}$/.test(username),
    400,
    'Use 2–64 characters for the staff username.',
  );
  requireThat(
    typeof password === 'string' && password.trim().length >= 12 && password.length <= 128,
    400,
    'Use 12–128 characters for the staff password.',
  );
  const salt = randomBytes(16).toString('hex');
  return { username, salt, hash: (await derive(password, salt, 64)).toString('hex') };
}
function createUser(db, role, code, { username, salt, hash }) {
  const r = db
    .prepare(
      'INSERT INTO users(username,role,code,salt,hash) VALUES(?,?,?,?,?) ON CONFLICT(username) DO NOTHING',
    )
    .run(username, role, code, salt, hash);
  requireThat(r.changes, 409, 'That staff username is already in use.');
}
export function registerPlatform(app, { db, throttle, demo, routeAccounts }) {
  app.get('/api/platform', (req, res) => {
    staff(req, 'platform');
    const applications = db
      .prepare(
        "SELECT id,code,name,address,email,username,latitude,longitude,radius,createdAt FROM applications WHERE status='pending' ORDER BY createdAt",
      )
      .all();
    const branches = db
      .prepare(
        `SELECT s.code,s.name,s.address,COALESCE(p.suspended,0) AS suspended,COALESCE(p.bps,0) AS bps,
    COUNT(o.id) AS orders,
    SUM(CASE WHEN t.state='refunded' THEN o.total ELSE 0 END) AS refunded,
    SUM(CASE WHEN t.state='refunded' THEN 0 ELSE COALESCE(o.total,0) END) AS gross,
    SUM(CASE WHEN t.state='refunded' THEN 0 ELSE COALESCE(t.commission,0) END) AS commission,
    SUM(CASE WHEN t.state IN ('requested','processing','review') THEN 1 ELSE 0 END) AS refundCases,
    (SELECT COUNT(*) FROM stock WHERE code=s.code AND units=0) AS empty
    FROM stores s LEFT JOIN policies p ON p.code=s.code LEFT JOIN orders o ON o.code=s.code AND o.paidAt IS NOT NULL
    LEFT JOIN terms t ON t.orderId=o.id GROUP BY s.code ORDER BY s.name`,
      )
      .all()
      .map((b) => ({ ...b, suspended: !!b.suspended }));
    const activity = db.prepare('SELECT * FROM activity ORDER BY id DESC LIMIT 40').all();
    res.json({ applications, branches, activity });
  });
  app.post('/api/applications', async (req, res) => {
    throttle('applications:' + req.ip);
    const { code, name, address, latitude, longitude, radius } = branch({
      ...req.body,
      products: [],
    });
    const email = text(req.body.email, 160, 'contact email');
    requireThat(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 400, 'Provide a contact email.');
    const { username, salt, hash } = await credentials(req.body);
    requireThat(
      !db.prepare('SELECT 1 FROM stores WHERE code=?').get(code),
      409,
      'That branch code is already in use.',
    );
    requireThat(
      !db.prepare('SELECT 1 FROM users WHERE username=?').get(username),
      409,
      'Choose another manager username.',
    );
    const id = randomBytes(24).toString('hex');
    const r = db
      .prepare(
        `INSERT OR IGNORE INTO applications(id,code,name,address,latitude,longitude,radius,username,email,salt,hash,createdAt)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        code,
        name,
        address,
        latitude,
        longitude,
        radius,
        username,
        email,
        salt,
        hash,
        new Date().toISOString(),
      );
    requireThat(r.changes, 409, 'That branch already has a pending application.');
    res.status(201).json({ id, status: 'pending' });
  });
  app.get('/api/applications/:id', (req, res) => {
    const row = db
      .prepare('SELECT status,code,reason FROM applications WHERE id=?')
      .get(req.params.id);
    requireThat(row, 404, 'Application not found.');
    res.json(row);
  });
  app.put('/api/applications/:id', (req, res) => {
    const operator = staff(req, 'platform');
    const { decision } = req.body;
    requireThat(['approve', 'reject'].includes(decision), 400, 'Choose approve or reject.');
    transaction(db, () => {
      const proposal = db.prepare('SELECT * FROM applications WHERE id=?').get(req.params.id);
      requireThat(proposal, 404, 'Application not found.');
      requireThat(proposal.status === 'pending', 409, 'Already reviewed.');
      const { code, name, address, latitude, longitude, radius } = proposal;
      if (decision === 'approve') {
        if (!demo) destination(routeAccounts, code);
        const saved = db
          .prepare('INSERT OR IGNORE INTO stores VALUES(?,?,?,?,?,?)')
          .run(code, name, address, latitude, longitude, radius);
        requireThat(saved.changes, 409, 'Branch already exists.');
        createUser(db, 'admin', code, proposal);
      }
      const status = decision === 'approve' ? 'approved' : 'rejected';
      db.prepare('UPDATE applications SET status=?,reason=?,salt=NULL,hash=NULL WHERE id=?').run(
        status,
        decision === 'reject' ? text(req.body.reason, 200, 'reason') : null,
        proposal.id,
      );
      audit(db, operator.username, 'Mart ' + status, code);
    });
    res.json({ ok: true });
  });
  app.put('/api/branches/:code', (req, res) => {
    const actor = staff(req, 'platform');
    const { bps, suspended } = req.body;
    const { code } = getStore(db, storeCode(req.params.code));
    requireThat(
      Number.isInteger(bps) && bps >= 0 && bps < 10000 && typeof suspended === 'boolean',
      400,
      'Use a commission from 0 to 99.99% and specify availability.',
    );
    transaction(db, () => {
      db.prepare(
        'INSERT INTO policies VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET suspended=excluded.suspended,bps=excluded.bps',
      ).run(code, Number(suspended), bps);
      audit(
        db,
        actor.username,
        (suspended ? 'Suspended' : 'Active') + ' · ' + bps / 100 + '%',
        code,
      );
    });
    res.json({ ok: true });
  });
  app.post('/api/attendants', async (req, res) => {
    const manager = staff(req, 'admin');
    const user = await credentials(req.body);
    transaction(db, () => {
      const current = staff(req, 'admin');
      requireThat(current.code === manager.code, 403, 'Branch changed.');
      createUser(db, 'exit', manager.code, user);
      audit(db, manager.username, 'Exit staff added', manager.code + ' · ' + user.username);
    });
    res.status(201).json({ ok: true });
  });
  app.put('/api/stock/:barcode', (req, res) => {
    setStock(db, staff(req, 'admin'), req.params.barcode, req.body);
    res.json({ ok: true });
  });
}
