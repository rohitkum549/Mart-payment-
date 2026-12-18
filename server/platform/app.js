import express from 'express';
import cookieParser from 'cookie-parser';
import { registerAccess } from './access.js';
import { registerOrders, paymentEvent } from './orders.js';
import { registerStores } from './stores.js';
import { registerPos } from './pos.js';
import { RequestError, requireThat } from '../validation.js';

export function createPlatform(ctx) {
  const app = express();
  app.disable('x-powered-by');
  if (ctx.behindProxy) app.set('trust proxy', 1);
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
    next();
  });
  app.post(
    '/api/webhooks/razorpay',
    express.raw({ type: 'application/json', inflate: false }),
    paymentEvent(ctx),
  );
  app.use('/api/pos', express.json({ limit: '64kb' }));
  app.use('/api', cookieParser(), express.json({ limit: '32kb' }), (req, _res, next) => {
    const site = req.get('Sec-Fetch-Site');
    const origin = req.get('Origin');
    requireThat(!site || ['none', 'same-origin'].includes(site), 403, 'Same-origin requests only.');
    if (origin)
      requireThat(
        URL.canParse(origin) &&
          new URL(origin).host === req.get('Host') &&
          (!ctx.secureCookies || new URL(origin).protocol === 'https:'),
        403,
        'Invalid origin.',
      );
    req.body ??= {};
    next();
  });
  registerPos(app, ctx);
  registerAccess(app, ctx);
  registerStores(app, ctx);
  registerOrders(app, ctx);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));
  app.use('/api', (error, _req, res, _next) => {
    if (error instanceof RequestError)
      return res.status(error.status).json({ error: error.message });
    if (error.status >= 400 && error.status < 500)
      return res.status(400).json({ error: 'Invalid request.' });
    if (error.code === '42501') return res.status(403).json({ error: 'Access denied.' });
    if (['23505', '40001', '40P01', '55P03'].includes(error.code))
      return res.status(409).json({ error: 'Record changed. Refresh and try again.' });
    console.error('Platform API error', error.code ?? error.name);
    res.status(500).json({ error: 'Could not complete the request.' });
  });
  return app;
}
