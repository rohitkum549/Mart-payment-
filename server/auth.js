import { randomBytes, randomUUID, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { catalogue, getStore, transaction } from './db.js';
import { audit } from './operations-db.js';
import { requireThat, text } from './validation.js';

const derive = promisify(scrypt);
const HOUR = 60 * 60 * 1000;

function digest(cookie) {
  return createHash('sha256')
    .update(typeof cookie === 'string' ? cookie : '')
    .digest('hex');
}

function newSession(res, cookie, maxAge, secure) {
  const token = randomBytes(32).toString('hex');
  res.cookie(cookie, token, { maxAge, httpOnly: true, sameSite: 'strict', secure, path: '/api' });
  return digest(token);
}

function getGuest(req) {
  return req.app.locals.db
    .prepare(
      `SELECT g.*, COALESCE(a.id, g.id) AS owner, a.username AS shopper FROM guests g
    LEFT JOIN shopper_sessions s ON s.session=g.id
    LEFT JOIN shoppers a ON a.id=s.shopper WHERE g.id=? AND g.expires>?`,
    )
    .get(digest(req.cookies.guest), Date.now());
}

export function guest(req) {
  const session = getGuest(req);
  requireThat(session, 401, 'Session expired. Refresh the page.');
  return session;
}

function getStaff(req) {
  const operator = req.app.locals.db
    .prepare('SELECT username FROM operator_sessions WHERE id=? AND expires>?')
    .get(digest(req.cookies.staff), Date.now());
  if (operator) return { username: operator.username, role: 'platform' };
  return req.app.locals.db
    .prepare(
      `
    SELECT u.username, u.role, u.code FROM staff_sessions s JOIN users u ON u.username=s.username
    WHERE s.id=? AND s.expires>?`,
    )
    .get(digest(req.cookies.staff), Date.now());
}

export function staff(req, role) {
  const user = getStaff(req);
  requireThat(user, 401, 'Sign in to the staff portal.');
  requireThat(user.role === role, 403, 'This action requires the ' + role + ' role.');
  return user;
}

export function registerSessions(app, { db, demo, requireLocation, secureCookies, history }) {
  const attempts = new Map();
  function throttle(ip) {
    const now = Date.now();
    for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
    const window = attempts.get(ip) ?? { count: 0, until: now + 60_000 };
    requireThat(window.count < 10, 429, 'Too many attempts. Retry in one minute.');
    window.count++;
    attempts.set(ip, window);
    return window;
  }

  function issueGuest(res) {
    const maxAge = 30 * 24 * HOUR;
    const id = newSession(res, 'guest', maxAge, secureCookies);
    db.prepare('DELETE FROM guests WHERE expires<=?').run(Date.now());
    db.prepare('INSERT INTO guests (id, expires) VALUES (?, ?)').run(id, Date.now() + maxAge);
    return id;
  }

  app.post('/api/shopper', async (req, res) => {
    const current = guest(req);
    requireThat(!current.shopper, 409, 'Sign out first to change accounts.');
    const { action, password } = req.body;
    const username = text(req.body.username, 40, 'username').toLowerCase();
    requireThat(
      /^[a-z0-9._-]{3,40}$/.test(username),
      400,
      'Use 3–40 letters, digits, dots, underscores or hyphens.',
    );
    requireThat(action === 'register' || action === 'login', 400, 'Choose register or login.');
    requireThat(
      typeof password === 'string' && password.trim().length >= 10 && password.length <= 128,
      400,
      'Use a password of 10–128 characters.',
    );
    const window = throttle('shopper:' + req.ip);
    const register = action === 'register';
    const account = db.prepare('SELECT * FROM shoppers WHERE username=?').get(username);
    const salt = register ? randomBytes(16).toString('hex') : (account?.salt ?? 'unknown');
    const hash = await derive(password, salt, 64);
    if (!register) {
      requireThat(
        account && timingSafeEqual(hash, Buffer.from(account.hash, 'hex')),
        401,
        'Incorrect username or password.',
      );
      window.count--;
    }
    transaction(db, () => {
      if (!register)
        requireThat(
          db.prepare('SELECT 1 FROM shoppers WHERE id=? AND hash=?').get(account.id, account.hash),
          401,
          'Sign in again.',
        );
      const owner = register ? 'shopper_' + randomUUID() : account.id;
      if (register) {
        const result = db
          .prepare('INSERT INTO shoppers VALUES (?, ?, ?, ?) ON CONFLICT(username) DO NOTHING')
          .run(owner, username, salt, hash.toString('hex'));
        requireThat(result.changes === 1, 409, 'Choose another username or sign in.');
      }
      const removed = db
        .prepare('DELETE FROM guests WHERE id=? AND expires>?')
        .run(current.id, Date.now());
      requireThat(removed.changes === 1, 401, 'Session changed. Refresh and sign in again.');
      db.prepare('INSERT INTO shopper_sessions VALUES (?, ?)').run(issueGuest(res), owner);
    });
    res.json({ ok: true });
  });

  app.delete('/api/shopper', (req, res) => {
    db.prepare('DELETE FROM guests WHERE id=?').run(digest(req.cookies.guest));
    res.clearCookie('guest', {
      httpOnly: true,
      sameSite: 'strict',
      secure: secureCookies,
      path: '/api',
    });
    res.json({ ok: true });
  });

  app.post('/api/recovery', async (req, res) => {
    const { action, password } = req.body;
    requireThat(action === 'issue' || action === 'reset', 400, 'Choose issue or reset.');
    requireThat(
      typeof password === 'string' && password.trim().length >= 10 && password.length <= 128,
      400,
      'Use 10–128 characters.',
    );
    const window = throttle('recovery:' + req.ip);
    const issuing = action === 'issue';
    const current = issuing ? guest(req) : null;
    if (issuing) requireThat(current.shopper, 401, 'Sign in to create a recovery key.');
    const name = issuing ? current.shopper : text(req.body.username, 40, 'username').toLowerCase();
    const account = db.prepare('SELECT * FROM shoppers WHERE username=?').get(name);
    const salt = issuing ? account.salt : randomBytes(16).toString('hex');
    const hash = await derive(password, salt, 64);
    const key = randomBytes(24).toString('hex');
    transaction(db, () => {
      if (issuing) {
        const fresh = guest(req);
        requireThat(
          fresh.owner === account.id && timingSafeEqual(hash, Buffer.from(account.hash, 'hex')),
          401,
          'Incorrect password.',
        );
      } else {
        const old = db
          .prepare('SELECT digest FROM recovery WHERE shopper=?')
          .get(account?.id ?? '');
        const match = timingSafeEqual(
          Buffer.from(old?.digest ?? digest('missing')),
          Buffer.from(digest(req.body.key)),
        );
        requireThat(old && match, 401, 'Invalid username or recovery key.');
        db.prepare('UPDATE shoppers SET salt=?,hash=? WHERE id=?').run(
          salt,
          hash.toString('hex'),
          account.id,
        );
        db.prepare(
          'DELETE FROM guests WHERE id IN (SELECT session FROM shopper_sessions WHERE shopper=?)',
        ).run(account.id);
        audit(db, 'shopper', 'Password reset', account.id);
      }
      db.prepare(
        'INSERT INTO recovery VALUES(?,?) ON CONFLICT(shopper) DO UPDATE SET digest=excluded.digest',
      ).run(account.id, digest(key));
    });
    window.count--;
    res.json({ key });
  });

  app.get('/api/session', (req, res) => {
    const current = getGuest(req);
    if (!current) issueGuest(res);
    const stores = db
      .prepare(
        'SELECT code, name, address FROM stores WHERE code NOT IN (SELECT code FROM policies WHERE suspended=1) ORDER BY name, code',
      )
      .all();
    const user = getStaff(req);
    const staff =
      user?.role === 'platform'
        ? user
        : user
          ? {
              role: user.role,
              username: user.username,
              store: catalogue(db, getStore(db, user.code), user.role === 'admin'),
            }
          : null;
    res.json({
      demo,
      requireLocation,
      stores,
      shopper: current?.shopper ?? null,
      orders: current ? history(current.owner) : [],
      staff,
    });
  });

  app.post('/api/staff', async (req, res) => {
    const username = text(req.body.username, 64, 'username');
    const password = req.body.password;
    requireThat(
      typeof password === 'string' && password.length > 0 && password.length <= 128,
      400,
      'Invalid password.',
    );

    const window = throttle('staff:' + req.ip);
    const platform = req.body.platform === true;
    const table = platform ? 'operators' : 'users';
    const user = db.prepare(`SELECT salt, hash FROM ${table} WHERE username=?`).get(username);
    // Derive even for unknown accounts to avoid a fast username oracle.
    const hashed = await derive(password, user?.salt ?? 'unknown', 64);
    requireThat(
      user && timingSafeEqual(hashed, Buffer.from(user.hash, 'hex')),
      401,
      'Incorrect username or password.',
    );
    window.count--;

    const maxAge = 8 * HOUR;
    const id = newSession(res, 'staff', maxAge, secureCookies);
    db.prepare('DELETE FROM operator_sessions WHERE id=? OR expires<=?').run(
      digest(req.cookies.staff),
      Date.now(),
    );
    db.prepare('DELETE FROM staff_sessions WHERE id=? OR expires<=?').run(
      digest(req.cookies.staff),
      Date.now(),
    );
    const result = db
      .prepare(
        `INSERT INTO ${platform ? 'operator_sessions' : 'staff_sessions'} (id, username, expires)
      SELECT ?, username, ? FROM ${table} WHERE username=? AND hash=?`,
      )
      .run(id, Date.now() + maxAge, username, user.hash);
    requireThat(result.changes === 1, 401, 'Staff credentials changed. Sign in again.');
    res.json({ ok: true });
  });

  app.delete('/api/staff', (req, res) => {
    db.prepare('DELETE FROM operator_sessions WHERE id=?').run(digest(req.cookies.staff));
    db.prepare('DELETE FROM staff_sessions WHERE id=?').run(digest(req.cookies.staff));
    res.clearCookie('staff', {
      httpOnly: true,
      sameSite: 'strict',
      secure: secureCookies,
      path: '/api',
    });
    res.json({ ok: true });
  });
  return throttle;
}
