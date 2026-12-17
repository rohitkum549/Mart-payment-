import { createPayments } from './payments.js';
import { deploymentConfig, verifyMerchant } from './merchant.js';

try {
  const { demo, routeAccounts } = deploymentConfig(process.env, {
    platform: process.argv.includes('--platform'),
  });
  if (demo) throw Error('Select a Razorpay environment.');
  console.log(JSON.stringify(await verifyMerchant(createPayments(), routeAccounts)));
} catch (e) {
  console.error(e instanceof SyntaxError ? 'Invalid configuration JSON.' : e.message);
  process.exitCode = 1;
}
