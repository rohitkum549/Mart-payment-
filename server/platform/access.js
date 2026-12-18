import { createHash } from 'node:crypto';
import { RequestError, requireThat } from '../validation.js';

const roles = new Set(['shopper', 'admin', 'super_admin', 'catalogue', 'exit']);
const cookieName = 'mart_session';
const digest = (value) => createHash('sha256').update(value).digest('hex');

export function authorize(req, ...allowed) {
  requireThat(req.user, 401, 'Sign in to continue.');
  requireThat(
    allowed.includes(req.user.role),
    403,
    'This workspace is not available to your account.',
  );
  return req.user;
}

// Local GoTrue runs directly on loopback. A hosted Supabase project exposes
// the same endpoints under /auth/v1 behind its publishable-key gateway.
export function authProvider(env, send = fetch) {
  const url = new URL(env.SUPABASE_URL);
  const local =
    env.SWIFTCART_STAGE === 'local' && ['localhost', '127.0.0.1'].includes(url.hostname);
  const key = env.SUPABASE_PUBLISHABLE_KEY;
  if (
    (!local && url.protocol !== 'https:') ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password ||
    !key ||
    key.startsWith('sb_secret_')
  )
    throw Error('Configure SUPABASE_URL and the Supabase publishable key.');
  const base = url.origin + (local ? '' : '/auth/v1');
  async function call(path, body, token) {
    let response;
    try {
      response = await send(base + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          apikey: key,
          'Content-Type': 'application/json',
          ...(token && { Authorization: 'Bearer ' + token }),
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(7000),
      });
    } catch {
      throw new RequestError(503, 'Sign-in service unavailable. Please retry.');
    }
    if (response.status === 429)
      throw new RequestError(429, 'Too many attempts. Please try later.');
    if (response.status >= 500)
      throw new RequestError(503, 'Sign-in service unavailable. Please retry.');
    if (!response.ok) return null;
    if (path.startsWith('/logout')) return true;
    return response.json();
  }
  return {
    settings: () => call('/settings'),
    signIn: (action, credentials) =>
      call(action === 'register' ? '/signup' : '/token?grant_type=password', credentials),
    verify: (token) => call('/user', undefined, token),
    logout: (token) => call('/logout?scope=local', {}, token).catch(() => null),
  };
}

// Shared rate limits survive restarts. Only hashes of the keys are stored.
async function limitLogin(tx, ip, email) {
  const allowed = await tx(null, async (db) => {
    await db.query('DELETE FROM login_limits WHERE resets_at <= now()');
    for (const [key, limit] of [
      ['ip:' + ip, 120],
      ['email:' + email, 15],
    ]) {
      const { rows } = await db.query(
        `
        INSERT INTO login_limits(key,attempts,resets_at) VALUES($1,1,now()+interval '10 minutes')
        ON CONFLICT(key) DO UPDATE SET attempts=login_limits.attempts+1 RETURNING attempts`,
        [digest(key)],
      );
      if (rows[0].attempts > limit) return false;
    }
    return true;
  });
  requireThat(allowed, 429, 'Too many attempts. Please try later.');
}

function portal(profile, role) {
  if (!profile || profile.disabled || (role !== 'shopper' && role !== profile.role)) return null;
  return {
    id: profile.id,
    email: profile.email,
    role,
    area: role === 'admin' ? profile.area : null,
    code: ['catalogue', 'exit'].includes(role) ? profile.code : null,
  };
}

export function registerAccess(app, { tx, demo, provider, secureCookies }) {
  const cookie = { httpOnly: true, secure: secureCookies, sameSite: 'strict', path: '/' };
  const revoke = (token) =>
    tx(null, (db) => db.query('DELETE FROM portal_sessions WHERE digest=$1', [digest(token)]));

  app.post('/api/session', async (req, res) => {
    const { action, password, role } = req.body;
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    requireThat(
      ['register', 'login'].includes(action) && roles.has(role),
      400,
      'Choose a sign-in option.',
    );
    requireThat(action !== 'register' || role === 'shopper', 403, 'Only shoppers may register.');
    requireThat(
      email.length <= 254 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
        typeof password === 'string' &&
        password.length >= 8 &&
        password.length <= 128,
      400,
      'Use your email and a password with 8–128 characters.',
    );
    await limitLogin(tx, req.ip, email);
    const result = await provider.signIn(action, { email, password });
    requireThat(result, 401, 'Unable to sign in. Check your details and verify your email.');
    const token = result.access_token;
    if (action === 'register' && !token && result.id)
      return res.json({ user: null, demo, verificationRequired: true });
    requireThat(
      typeof token === 'string' && Number.isInteger(result.expires_in) && result.expires_in > 0,
      401,
      'Invalid session. Please sign in again.',
    );
    const identity = await provider.verify(token);
    requireThat(
      identity?.id && identity.email_confirmed_at && identity.email?.toLowerCase() === email,
      401,
      'Verify your email before signing in.',
    );
    const seconds = Math.min(3600, result.expires_in);
    const user = await tx(null, async (db) => {
      // Never copy permissions or profile ids from user-controlled metadata.
      const { rows } = await db.query(
        `INSERT INTO profiles(id,email) VALUES ($1,$2)
        ON CONFLICT(id) DO UPDATE SET email=excluded.email RETURNING *`,
        [identity.id, email],
      );
      const user = portal(rows[0], role);
      requireThat(user, 403, 'This account cannot sign in to that workspace.');
      await db.query('DELETE FROM portal_sessions WHERE expires_at <= now() OR digest=$1', [
        digest(typeof req.cookies[cookieName] === 'string' ? req.cookies[cookieName] : ''),
      ]);
      await db.query(
        `INSERT INTO portal_sessions(digest,user_id,role,expires_at)
        VALUES ($1,$2,$3,now()+$4 * interval '1 second')`,
        [digest(token), user.id, role, seconds],
      );
      return user;
    });
    res.cookie(cookieName, token, { ...cookie, maxAge: seconds * 1000 });
    res.json({ user, demo });
  });

  app.delete('/api/session', async (req, res) => {
    const token = typeof req.cookies[cookieName] === 'string' ? req.cookies[cookieName] : undefined;
    res.clearCookie(cookieName, cookie);
    if (token) {
      await revoke(token);
      await provider.logout(token);
    }
    res.json({ ok: true });
  });

  app.use('/api', async (req, res, next) => {
    const token = typeof req.cookies[cookieName] === 'string' ? req.cookies[cookieName] : undefined;
    req.user = null;
    if (token) {
      const profile = await tx(
        null,
        async (db) =>
          (
            await db.query(
              `
        SELECT p.*, s.role AS portal FROM portal_sessions s JOIN profiles p ON p.id=s.user_id
        WHERE s.digest=$1 AND s.expires_at>now()`,
              [digest(token)],
            )
          ).rows[0],
      );
      const user = portal(profile, profile?.portal);
      if (user) {
        const identity = await provider.verify(token);
        if (
          identity?.id === user.id &&
          identity.email_confirmed_at &&
          identity.email?.toLowerCase() === user.email
        )
          req.user = user;
      }
      if (!req.user) {
        if (profile) await revoke(token);
        res.clearCookie(cookieName, cookie);
      }
    }
    next();
  });
  app.get('/api/session', (req, res) => res.json({ user: req.user, demo }));
}
