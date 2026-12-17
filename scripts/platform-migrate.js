import pg from 'pg';
import { readFileSync } from 'node:fs';
import { connection } from '../server/platform/database.js';

const { MART_MIGRATION_URL: url, MART_CA_FILE, LOCAL_API_PASSWORD: password } = process.env;
const local = process.argv.includes('--local');
const db = new pg.Client(connection(url, MART_CA_FILE));
if (local && (new URL(url).hostname !== '127.0.0.1' || !/^[a-f0-9]{64}$/.test(password)))
  throw Error('Local setup requires the generated loopback environment.');
const sql = (file) => readFileSync(new URL('../supabase/' + file, import.meta.url), 'utf8');
await db.connect();
try {
  const {
    rows: [{ installed, auth }],
  } = await db.query(`
    SELECT to_regnamespace('mart_management') IS NOT NULL installed,
           to_regclass('auth.users') IS NOT NULL auth`);
  if (!auth) throw Error('Start Supabase Auth first.');
  if (!installed) await db.query(sql('migrations/004_mart_management.sql'));
  console.log(
    installed
      ? 'mart_management already exists. No migration applied.'
      : 'Created mart_management.',
  );
  if (local) {
    const { rowCount } = await db.query("SELECT 1 FROM pg_roles WHERE rolname='mart_local'");
    if (!rowCount) {
      await db.query("CREATE ROLE mart_local LOGIN NOINHERIT PASSWORD '" + password + "'");
      await db.query('GRANT mart_api TO mart_local');
    }
    await db.query(sql('seed.sql'));
    console.log('Local example marts are ready.');
  }
} finally {
  await db.end();
}
