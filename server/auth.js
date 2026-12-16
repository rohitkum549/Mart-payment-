import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { catalogue, getStore } from './db.js';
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
    .prepare('SELECT * FROM guests WHERE id=? AND expires>?')
    .get(digest(req.cookies.guest), Date.now());
}

export function guest(req) {
  const session = getGuest(req);
  requireThat(session, 401, 'Session expired. Refresh the page.');
  return session;
}

function getStaff(req) {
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
  app.get('/api/session', (req, res) => {
    const current = getGuest(req);
    if (!current) {
      const maxAge = 30 * 24 * HOUR;
      const id = newSession(res, 'guest', maxAge, secureCookies);
      db.prepare('DELETE FROM guests WHERE expires<=?').run(Date.now());
      db.prepare('INSERT INTO guests (id, expires) VALUES (?, ?)').run(id, Date.now() + maxAge);
    }
    const user = getStaff(req);
    const staff = user
      ? {
          role: user.role,
          username: user.username,
          store: catalogue(db, getStore(db, user.code), user.role === 'admin'),
        }
      : null;
    res.json({ demo, requireLocation, orders: current ? history(current.id) : [], staff });
  });

  const attempts = new Map();
  app.post('/api/staff', async (req, res) => {
    const username = text(req.body.username, 64, 'username');
    const password = req.body.password;
    requireThat(
      typeof password === 'string' && password.length > 0 && password.length <= 128,
      400,
      'Invalid password.',
    );

    const now = Date.now();
    for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
    const window = attempts.get(req.ip) ?? { count: 0, until: now + 60_000 };
    requireThat(window.count < 10, 429, 'Too many attempts. Retry in one minute.');
    window.count++;
    attempts.set(req.ip, window);

    const user = db.prepare('SELECT salt, hash FROM users WHERE username=?').get(username);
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
    db.prepare('DELETE FROM staff_sessions WHERE id=? OR expires<=?').run(
      digest(req.cookies.staff),
      Date.now(),
    );
    const result = db
      .prepare(
        `INSERT INTO staff_sessions (id, username, expires)
      SELECT ?, username, ? FROM users WHERE username=? AND hash=?`,
      )
      .run(id, Date.now() + maxAge, username, user.hash);
    requireThat(result.changes === 1, 401, 'Staff credentials changed. Sign in again.');
    res.json({ ok: true });
  });

  app.delete('/api/staff', (req, res) => {
    db.prepare('DELETE FROM staff_sessions WHERE id=?').run(digest(req.cookies.staff));
    res.clearCookie('staff', {
      httpOnly: true,
      sameSite: 'strict',
      secure: secureCookies,
      path: '/api',
    });
    res.json({ ok: true });
  });
}
