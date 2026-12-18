import pg from 'pg';
import { revisions, installedTables, revisionPresent } from '../server/platform/schema.js';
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
  // Use a direct or session-pooled connection. Closing it releases the session lock.
  const {
    rows: [state],
  } = await db.query(`
    SELECT pg_try_advisory_lock(hashtextextended('swiftcart:migrations',0)) locked,
           to_regnamespace('mart_management') IS NOT NULL legacy,
           to_regclass('auth.users') IS NOT NULL auth`);
  if (!state.locked) throw Error('Another migration is running.');
  if (!state.auth) throw Error('Start Supabase Auth first.');
  let tables = await installedTables(db);
  if (state.legacy && !tables.size && !local && !process.argv.includes('--new-mart'))
    throw Error(
      'Legacy mart_management detected. Back up and reconcile it before installing an independent mart with --new-mart.',
    );
  for (const revision of revisions) {
    if (revisionPresent(revision, tables)) {
      console.log('Already installed', revision.file);
      continue;
    }
    await db.query(sql('migrations/' + revision.file));
    tables = await installedTables(db);
    if (!revisionPresent(revision, tables))
      throw Error('Missing database objects for ' + revision.file);
    console.log('Installed', revision.file);
  }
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
