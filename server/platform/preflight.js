import { authProvider } from './access.js';
import { database } from './database.js';
import { installedTables, revisionPresent, revisions } from './schema.js';
import { deploymentConfig, verifyMerchant } from '../merchant.js';
import { createPayments } from '../payments.js';

async function checkDatabase(env) {
  const store = database(env);
  try {
    await store.ready();
    return await store.tx(
      null,
      async (db) => {
        const tables = await installedTables(db);
        if (!revisions.every((rev) => revisionPresent(rev, tables))) throw Error();
        const {
          rows: [result],
        } = await db.query(
          `
        SELECT postgis_version() IS NOT NULL AS spatial,
          current_user='mart_api' AND NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname=current_user) AS restricted,
          (SELECT count(*)::int FROM marts WHERE status='active') AS active,
          EXISTS(SELECT FROM orders WHERE status IN ('pending','paid','requested','processing','review')
                 AND (demo<>$1 OR key_id IS DISTINCT FROM $2)) AS previous`,
          [
            env.SWIFTCART_MODE === 'demo',
            env.SWIFTCART_MODE === 'demo' ? null : (env.RAZORPAY_KEY_ID ?? null),
          ],
        );
        if (!result.restricted || !result.spatial) throw Error();
        return {
          tables: revisions.flatMap((rev) => rev.tables).length,
          activeMarts: result.active,
          openOrdersInOtherScope: result.previous,
        };
      },
      { readOnly: true },
    );
  } finally {
    await store.close();
  }
}

// Emit fixed messages and counts only. Do not emit upstream bodies, connection
// strings, customer details, branch tokens, merchant identifiers or exceptions.
export async function preflight(env, send = fetch) {
  const checks = {};
  async function check(name, required, run, guidance) {
    const missing = required.filter((key) => !env[key]?.trim());
    if (missing.length) {
      checks[name] = { state: 'missing', missing };
      return;
    }
    try {
      checks[name] = { state: 'passed', ...(await run()) };
    } catch {
      checks[name] = { state: 'failed', guidance };
    }
  }
  const local =
    env.SWIFTCART_STAGE === 'local' &&
    env.SWIFTCART_MODE === 'demo' &&
    env.NODE_ENV !== 'production';
  await check(
    'auth',
    ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY'],
    async () => {
      const settings = await authProvider(env, send).settings();
      if (!settings?.external?.email || settings.disable_signup) throw Error();
      if (env.SWIFTCART_STAGE === 'production' && settings.mailer_autoconfirm !== false)
        throw Error();
      return { emailConfirmation: settings.mailer_autoconfirm === false };
    },
    'Check HTTPS, publishable key, email sign-up and confirmation settings.',
  );
  await check(
    'database',
    ['MART_DATABASE_URL'],
    async () => {
      const result = await checkDatabase(env);
      if (result.openOrdersInOtherScope)
        return {
          ...result,
          state: 'failed',
          guidance: 'Review open orders before changing payment mode or rotating keys.',
        };
      return result;
    },
    'Check the restricted database login, TLS, migrations, PostGIS, row policies and grants.',
  );
  if (local) checks.merchant = { state: 'simulated' };
  else
    await check(
      'merchant',
      [
        'SWIFTCART_STAGE',
        'SWIFTCART_MODE',
        'RAZORPAY_KEY_ID',
        'RAZORPAY_KEY_SECRET',
        'RAZORPAY_WEBHOOK_SECRET',
        'SWIFTCART_ROUTE_ACCOUNTS',
      ],
      async () => {
        const { stage, demo, routeAccounts } = deploymentConfig(env, { platform: true });
        if (demo || stage === 'local') throw Error();
        const payments = createPayments({
          keyId: env.RAZORPAY_KEY_ID,
          keySecret: env.RAZORPAY_KEY_SECRET,
          webhookSecret: env.RAZORPAY_WEBHOOK_SECRET,
          fetchImpl: send,
        });
        return verifyMerchant(payments, routeAccounts);
      },
      'Verify stage, test or live credentials, linked account activation and API access.',
    );
  const ok = Object.values(checks).every((check) => ['passed', 'simulated'].includes(check.state));
  return { scope: local ? 'local-demo' : 'merchant', ok, checks };
}

if (import.meta.main) {
  const report = await preflight(process.env);
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}
