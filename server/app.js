import { registerPos } from './pos.js';
import { registerPlatform } from './platform.js';
import { registerActions } from './actions.js';
import { ensureOpen } from './operations-db.js';
import { expireHolds } from './stock.js';
import express from 'express';
import cookieParser from 'cookie-parser';
import { transaction, catalogue, databaseMode, getStore, openDatabase, saveProduct } from './db.js';
import { registerSessions, guest, staff } from './auth.js';
import { history, paymentEvent, registerOrders } from './orders.js';
import { checkRadius, RequestError, requireThat, storeCode } from './validation.js';

export function createApp({
  dbPath,
  demo = true,
  payments,
  secureCookies = !demo,
  demoGps = false,
  routeAccounts = {},
  posKeys = {},
  allowRefunds = false,
} = {}) {
  if (!demo && !payments?.keyId) throw new Error('Merchant mode requires a payment provider.');
  const requireLocation = !demo || demoGps;
  const app = express();
  const db = openDatabase(databaseMode(demo, payments?.keyId), dbPath);
  app.locals.db = db;
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(self), geolocation=(self)',
    });
    next();
  });

  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    expireHolds(db);
    next();
  });
  // The provider signs the exact body bytes. This must precede JSON parsing.
  app.post(
    '/api/webhooks/razorpay',
    express.raw({ type: 'application/json', inflate: false }),
    paymentEvent({ demo, db, payments }),
  );

  app.use('/api', cookieParser(), express.json({ limit: '64kb' }), (req, _res, next) => {
    const site = req.get('Sec-Fetch-Site');
    const origin = req.get('Origin');
    // Origin comparison covers clients without Fetch Metadata headers.
    if (site && site !== 'none') {
      requireThat(site === 'same-origin', 403, 'Same-origin requests only.');
    } else if (origin) {
      requireThat(
        URL.canParse(origin) && new URL(origin).host === req.get('Host'),
        403,
        'Same-origin requests only.',
      );
    }
    req.body ??= {};
    next();
  });

  const throttle = registerSessions(app, {
    db,
    demo,
    requireLocation,
    secureCookies,
    history: (id) => history(db, id),
  });

  registerPos(app, db, posKeys);
  registerPlatform(app, { db, demo, throttle, routeAccounts });
  registerActions(app, { db, demo, payments, allowRefunds });
  app.post('/api/store', (req, res) => {
    const session = guest(req);
    requireThat(demo || session.shopper, 401, 'Sign in to choose your mart.');
    const store = getStore(db, storeCode(req.body.code));
    ensureOpen(db, store.code);
    if (req.body.checkOnly === true)
      return res.json({ result: checkRadius(store, req.body.position, true, true) });
    checkRadius(store, req.body.position, requireLocation);
    const expires = Date.now() + 2 * 60 * 60 * 1000;
    db.prepare('UPDATE guests SET code=?, visitExpires=? WHERE id=?').run(
      store.code,
      expires,
      session.id,
    );
    const { latitude, longitude, radius } = store;
    res.json({
      store: catalogue(db, store),
      boundary: { latitude, longitude, radius },
      expiresAt: new Date(expires).toISOString(),
    });
  });

  app.put('/api/products/:barcode', (req, res) => {
    const user = staff(req, 'admin');
    requireThat(req.params.barcode === req.body.barcode, 400, 'Product barcodes must match.');
    transaction(db, () => saveProduct(db, user.code, req.body));
    res.json({ ok: true });
  });

  registerOrders(app, { demo, db, payments, requireLocation, routeAccounts });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));
  app.use('/api', (err, _req, res, _next) => {
    if (err instanceof RequestError) return res.status(err.status).json({ error: err.message });
    if (err.status >= 400 && err.status < 500) {
      return res.status(400).json({ error: 'Invalid, unsupported or oversized request.' });
    }
    console.error('API error', err.code ?? err.name);
    res.status(500).json({ error: 'Could not process the request. Please retry.' });
  });
  return app;
}
