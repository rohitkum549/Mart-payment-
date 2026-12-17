import express from 'express';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import swagger from 'swagger-ui-express';
import { parse } from 'yaml';
import { deploymentConfig } from '../merchant.js';
import { createPayments } from '../payments.js';
import { databaseTarget } from './schema.js';
import { database } from './database.js';
import { authProvider } from './access.js';
import { createPlatform } from './app.js';
import { expireOrders } from './orders.js';

const env = process.env;
const { stage, demo, routeAccounts, posKeys } = deploymentConfig(env, { platform: true });
const db = database(env);
const ctx = {
  demo,
  routeAccounts,
  posKeys,
  tx: db.tx,
  target: databaseTarget(env.MART_DATABASE_URL),
  provider: authProvider(env),
  secureCookies: stage !== 'local',
  behindProxy: env.SWIFTCART_BEHIND_PROXY === '1',
  payments: demo ? undefined : createPayments(),
  allowRefunds: env.SWIFTCART_REFUNDS === '1',
};
await db.ready();
const app = createPlatform(ctx);
app.get('/healthz', async (_req, res) => {
  try {
    await db.ready();
    res.json({ ready: true });
  } catch {
    res.status(503).json({ ready: false });
  }
});
if (stage === 'local') {
  const spec = readFileSync(new URL('../../docs/platform.openapi.yaml', import.meta.url), 'utf8');
  app.get('/openapi.yaml', (_req, res) => res.type('application/yaml').send(spec));
  app.use(
    '/docs',
    swagger.serve,
    swagger.setup(parse(spec), { swaggerOptions: { validatorUrl: null } }),
  );
}
if (!process.argv.includes('--api-only'))
  app.use(express.static(fileURLToPath(new URL('../../dist-platform/', import.meta.url))));
const timer = setInterval(
  () => expireOrders(ctx).catch((err) => console.error('Hold expiry', err.code ?? err.name)),
  60000,
);
timer.unref();
const server = app.listen(Number(env.PORT ?? 3000), env.HOST ?? '127.0.0.1', () => {
  console.log(
    'SwiftCart platform listening on port',
    server.address().port,
    stage,
    demo ? 'demo' : 'Razorpay',
  );
});
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, () => {
    clearInterval(timer);
    server.close(() => db.close());
  });
