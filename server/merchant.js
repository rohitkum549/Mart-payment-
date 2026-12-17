import { destination } from './settlements.js';
import { storeCode } from './validation.js';
import { posCredentials } from './pos.js';

export function validateRoutes(routes) {
  if (!routes || typeof routes !== 'object' || Array.isArray(routes) || !Object.keys(routes).length)
    throw Error('Configure at least one Razorpay Route mapping.');
  for (const code of Object.keys(routes)) {
    if (storeCode(code) !== code) throw Error('Use uppercase branch codes.');
    destination(routes, code);
  }
}

export async function verifyMerchant(payments, routes) {
  validateRoutes(routes);
  await payments.checkOrders();
  const accounts = new Set(Object.values(routes));
  for (const account of accounts) await payments.checkAccount(account);
  return {
    mode: payments.keyId.startsWith('rzp_live_') ? 'live' : 'test',
    orderRead: true,
    verifiedAccounts: accounts.size,
    branches: Object.keys(routes).length,
  };
}

function mapping(value) {
  try {
    return JSON.parse(value || '{}');
  } catch {
    throw Error('Invalid configuration mapping. Expected a JSON object.');
  }
}
export function deploymentConfig(env, { platform = false } = {}) {
  const stage = env.SWIFTCART_STAGE ?? (env.NODE_ENV === 'production' ? 'production' : 'local');
  const mode = env.SWIFTCART_MODE ?? 'demo';
  if (!['local', 'sandbox', 'production'].includes(stage) || !['demo', 'razorpay'].includes(mode))
    throw Error('Invalid deployment stage or payment mode.');
  if (env.NODE_ENV === 'production' && stage === 'local')
    throw Error('Choose a sandbox or production stage.');
  const demo = mode === 'demo';
  const routeAccounts = demo ? {} : mapping(env.SWIFTCART_ROUTE_ACCOUNTS);
  const posKeys = mapping(env.SWIFTCART_POS_KEYS);
  posCredentials(posKeys);
  if (stage !== 'local') {
    const prefix = stage === 'production' ? 'rzp_live_' : 'rzp_test_';
    if (demo || !env.RAZORPAY_KEY_ID?.startsWith(prefix))
      throw Error('Deployment stage and Razorpay mode must match.');
    validateRoutes(routeAccounts);
    if (platform ? !env.MART_DATABASE_URL : !env.SWIFTCART_DB || env.SWIFTCART_DB === ':memory:')
      throw Error('A persistent merchant database is required.');
    if (
      !env.RAZORPAY_KEY_SECRET?.trim() ||
      !env.RAZORPAY_WEBHOOK_SECRET?.trim() ||
      env.RAZORPAY_KEY_SECRET === env.RAZORPAY_WEBHOOK_SECRET
    )
      throw Error('Separate provider and webhook secrets are required.');
  }
  return { stage, demo, routeAccounts, posKeys };
}
