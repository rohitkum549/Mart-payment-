import { randomUUID } from 'node:crypto';
import pg from 'pg';
import request from 'supertest';
import { database } from '../../server/platform/database.js';
import { createPlatform } from '../../server/platform/app.js';
import { authProvider } from '../../server/platform/access.js';

export const position = { latitude: 22.5726, longitude: 88.3639, accuracy: 5 };
export function ownerPool() {
  for (const name of ['MART_MIGRATION_URL', 'MART_DATABASE_URL', 'SUPABASE_URL']) {
    if (new URL(process.env[name]).hostname !== '127.0.0.1')
      throw Error('Use only the disposable local test stack.');
  }
  return new pg.Pool({ connectionString: process.env.MART_MIGRATION_URL });
}

export async function grant(owner, id, role, scope) {
  const area = role === 'admin' ? (scope ?? 'Kolkata') : null;
  const code = ['catalogue', 'exit'].includes(role) ? (scope ?? 'KOL1') : null;
  await owner.query('UPDATE mart_management.profiles SET role=$2,area=$3,code=$4 WHERE id=$1', [
    id,
    role,
    area,
    code,
  ]);
}

export async function fixture(t, options = {}) {
  const owner = ownerPool();
  const db = database(process.env);
  t.after(async () => {
    await db.close();
    await owner.end();
  });
  await db.ready();
  const app = createPlatform({
    tx: db.tx,
    demo: true,
    provider: authProvider(process.env),
    secureCookies: false,
    ...options,
  });
  async function register(role = 'shopper', scope) {
    const agent = request.agent(app);
    const credentials = { email: randomUUID() + '@example.org', password: randomUUID() };
    const {
      body: { user },
    } = await agent
      .post('/api/session')
      .send({ ...credentials, action: 'register', role: 'shopper' })
      .expect(200);
    if (role !== 'shopper') {
      await grant(owner, user.id, role, scope);
      await agent
        .post('/api/session')
        .send({ ...credentials, action: 'login', role })
        .expect(200);
    }
    agent.identity = { ...credentials, id: user.id };
    return agent;
  }
  return { app, register, owner, tx: db.tx };
}
