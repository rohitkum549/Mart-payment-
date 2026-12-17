import { parseArgs } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { deploymentConfig } from '../merchant.js';
import { createPayments } from '../payments.js';
import { database } from './database.js';
import { reconcileSettlements } from './settlements.js';

async function run() {
  const { values } = parseArgs({
    options: { watch: { type: 'boolean' }, limit: { type: 'string', default: '50' } },
  });
  const { demo } = deploymentConfig(process.env, { platform: true });
  if (demo) throw Error('Select Razorpay mode.');
  const payments = createPayments();
  const db = database(process.env);
  try {
    await db.ready();
    do {
      const report = await reconcileSettlements(db.tx, payments, Number(values.limit));
      console.log(JSON.stringify(report));
      if (!values.watch && report.alert) process.exitCode = 1;
      if (values.watch) await delay(60_000);
    } while (values.watch);
  } finally {
    await db.close();
  }
}

run().catch(() => {
  // Avoid printing credentials embedded in configuration or driver errors.
  console.error(
    'Settlement check failed. Check merchant configuration, migration 006, database access and --limit (1–100).',
  );
  process.exitCode = 2;
});
