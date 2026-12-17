import { setTimeout as delay } from 'node:timers/promises';
import { createPayments } from './payments.js';
import { openDatabase, databaseMode } from './db.js';
import { reviewPayments } from './worker.js';
import { deploymentConfig } from './merchant.js';

const { demo } = deploymentConfig(process.env);
if (demo) throw Error('Select a Razorpay environment first.');
const payments = createPayments();
const db = openDatabase(databaseMode(false, payments.keyId), process.env.SWIFTCART_DB);
const watch = process.argv.includes('--watch');
try {
  do {
    const result = await reviewPayments(db, payments, {
      refunds: process.env.SWIFTCART_REFUNDS === '1',
    });
    console.log(JSON.stringify({ checkedAt: new Date().toISOString(), ...result }));
    if (!watch && result.alert) process.exitCode = 1;
    if (watch) await delay(60_000);
  } while (watch);
} finally {
  db.close();
}
