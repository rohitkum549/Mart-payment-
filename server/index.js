import express from 'express';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import swagger from 'swagger-ui-express';
import { parse } from 'yaml';
import { createApp } from './app.js';
import { createPayments } from './payments.js';
import { deploymentConfig } from './merchant.js';

process.umask(0o077);
const { stage, demo, posKeys, routeAccounts } = deploymentConfig(process.env);
const payments = demo ? undefined : createPayments();
const app = createApp({
  demo,
  demoGps: process.env.SWIFTCART_DEMO_GPS === '1',
  payments,
  allowRefunds: process.env.SWIFTCART_REFUNDS === '1',
  posKeys,
  routeAccounts,
  dbPath: process.env.SWIFTCART_DB,
});
if (process.env.SWIFTCART_BEHIND_PROXY === '1') app.set('trust proxy', 1);
app.get('/healthz', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const ready = app.locals.db.prepare('SELECT 1 FROM settings WHERE id=1').get();
    res.status(ready ? 200 : 503).json({ ready: !!ready });
  } catch {
    res.status(503).json({ ready: false });
  }
});
if (stage === 'local') {
  const spec = readFileSync(new URL('../docs/openapi.yaml', import.meta.url), 'utf8');
  app.get('/openapi.yaml', (_req, res) => res.type('application/yaml').send(spec));
  app.use(
    '/docs',
    swagger.serve,
    swagger.setup(parse(spec), { swaggerOptions: { validatorUrl: null } }),
  );
}
const apiOnly = process.argv.includes('--api-only');
if (apiOnly) {
  app.get('/', (_req, res) => res.redirect(stage === 'local' ? '/docs/' : '/healthz'));
} else {
  app.use(express.static(fileURLToPath(new URL('../dist/', import.meta.url))));
}

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const server = app.listen(port, host, () => {
  const paymentMode = demo ? 'demo' : payments.keyId.startsWith('rzp_live_') ? 'live' : 'test';
  console.log(
    `SwiftCart ${apiOnly ? 'API' : 'app'} listening on ${host}:${server.address().port} (${paymentMode})`,
  );
});
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => server.close(() => app.locals.db.close()));
}
