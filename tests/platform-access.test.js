import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { authProvider } from '../server/platform/access.js';
import { createPlatform } from '../server/platform/app.js';
import { connection } from '../server/platform/database.js';

const env = {
  SUPABASE_URL: 'https://test-project.supabase.co/',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  SWIFTCART_STAGE: 'sandbox',
};

test('hosted Supabase Auth uses HTTPS and the public key, never forwards the portal or metadata', async () => {
  const calls = [];
  const provider = authProvider(env, async (url, options) => {
    calls.push({ url, options });
    return Response.json({ id: 'stub' });
  });
  const app = createPlatform({
    demo: false,
    provider,
    secureCookies: true,
    tx: async (user, fn) => fn({ query: async () => ({ rows: [{ attempts: 1 }] }) }),
  });
  const body = { email: 'test@example.org', password: 'test-password' };
  const res = await request(app)
    .post('/api/session')
    .send({ ...body, action: 'register', role: 'shopper', user_metadata: { role: 'admin' } })
    .expect(200);
  assert.deepEqual(res.body, { demo: false, user: null, verificationRequired: true });
  assert.equal(res.headers['set-cookie'], undefined);
  await provider.signIn('login', body);
  await provider.verify('test-token');
  assert.deepEqual(
    calls.map((c) => c.url),
    ['signup', 'token?grant_type=password', 'user'].map((p) => env.SUPABASE_URL + 'auth/v1/' + p),
  );
  assert.deepEqual(JSON.parse(calls[0].options.body), body);
  assert.equal(calls[0].options.headers.apikey, env.SUPABASE_PUBLISHABLE_KEY);
  assert.equal(calls[2].options.headers.Authorization, 'Bearer test-token');
  assert.throws(() => authProvider({ ...env, SUPABASE_URL: 'http://example.org' }));
  assert.throws(() => authProvider({ ...env, SUPABASE_PUBLISHABLE_KEY: 'sb_secret_bad' }));
});

test('hosted database connections reject TLS overrides and insecure Auth failures stay closed', async () => {
  assert.equal(connection('postgres://role@host/db').ssl.rejectUnauthorized, true);
  assert.throws(() => connection('postgres://role@host/db?sslmode=disable'));
  const provider = authProvider(env, async () => {
    throw Error('secret upstream error');
  });
  await assert.rejects(provider.verify('token'), {
    status: 503,
    message: 'Sign-in service unavailable. Please retry.',
  });
});
