import test from 'node:test';
import assert from 'node:assert/strict';
import { preflight } from '../server/platform/preflight.js';
import { revisionPresent } from '../server/platform/schema.js';

test('preflight lists missing settings without attempting a checkout or login', async () => {
  let calls = 0;
  const result = await preflight({}, () => {
    calls++;
  });
  assert.equal(result.ok, false);
  assert.equal(calls, 0);
  assert.deepEqual(result.checks.database.missing, ['MART_DATABASE_URL']);
  assert.ok(result.checks.merchant.missing.includes('RAZORPAY_KEY_SECRET'));
});

test('preflight verifies hosted Auth and merchant through GET only and redacts service errors', async () => {
  const env = {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_private',
    SWIFTCART_MODE: 'razorpay',
    SWIFTCART_STAGE: 'sandbox',
    MART_DATABASE_URL: 'invalid-private-url',
    SWIFTCART_ROUTE_ACCOUNTS: '{"KOL1":"acc_private"}',
    RAZORPAY_KEY_ID: 'rzp_test_private',
    RAZORPAY_KEY_SECRET: 'private-secret',
    RAZORPAY_WEBHOOK_SECRET: 'private-hook',
  };
  const seen = [];
  const result = await preflight(env, async (url, options) => {
    assert.equal(options.method, 'GET');
    seen.push(new URL(url).pathname);
    if (url.endsWith('/settings'))
      return Response.json({
        external: { email: true },
        disable_signup: false,
        mailer_autoconfirm: false,
      });
    if (url.includes('/orders'))
      return Response.json({ entity: 'collection', count: 0, items: [] });
    throw Error('private-provider-body');
  });
  assert.deepEqual(seen, ['/auth/v1/settings', '/v1/orders', '/v2/accounts/acc_private']);
  assert.equal(result.checks.auth.state, 'passed');
  assert.equal(result.checks.database.state, 'failed');
  assert.equal(result.checks.merchant.state, 'failed');
  assert.equal(JSON.stringify(result).includes('private'), false);
});

test('partial or exposed schema stops upgrades instead of silently treating them as complete', () => {
  const example = { file: '001.sql', tables: ['one', 'two'] };
  const tables = new Map();
  assert.equal(revisionPresent(example, tables), false);
  tables.set('one', { rls: true, protected: true, exposed: false });
  assert.throws(() => revisionPresent(example, tables), /Incomplete/);
  tables.set('two', { rls: true, protected: true, exposed: true });
  assert.throws(() => revisionPresent(example, tables), /policies/);
  tables.get('two').exposed = false;
  assert.equal(revisionPresent(example, tables), true);
});
