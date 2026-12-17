import pg from 'pg';
import { readFileSync } from 'node:fs';

export function connection(url, caFile) {
  if (!url || !URL.canParse(url)) throw Error('Configure the PostgreSQL connection.');
  const parsed = new URL(url);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || parsed.search || parsed.hash)
    throw Error('Use a PostgreSQL URL with no query or fragment. Configure TLS via MART_CA_FILE.');
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname);
  return {
    connectionString: url,
    ssl: local ? false : { rejectUnauthorized: true, ...(caFile && { ca: readFileSync(caFile) }) },
    connectionTimeoutMillis: 5000,
    application_name: 'swiftcart',
  };
}

export function database(env) {
  const pool = new pg.Pool({ ...connection(env.MART_DATABASE_URL, env.MART_CA_FILE), max: 10 });
  pool.on('error', (err) => console.error('Database connection lost', err.code));

  // The API never runs application queries as the migration owner. Context is
  // transaction-local so a pooled connection cannot retain a previous identity.
  async function tx(user, run, { readOnly = false } = {}) {
    const db = await pool.connect();
    let discard = false;
    try {
      await db.query(readOnly ? 'BEGIN READ ONLY' : 'BEGIN');
      await db.query('SET LOCAL ROLE mart_api');
      await db.query('SET LOCAL search_path = pg_catalog, mart, extensions, public, pg_temp');
      await db.query("SET LOCAL statement_timeout = '8s'");
      await db.query("SET LOCAL lock_timeout = '4s'");
      await db.query(
        "SELECT set_config('app.user_id', $1, true), set_config('app.role', $2, true)",
        [user?.id ?? '', user?.role ?? 'system'],
      );
      const result = await run(db);
      await db.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await db.query('ROLLBACK');
      } catch {
        discard = true;
      }
      throw err;
    } finally {
      db.release(discard);
    }
  }
  return {
    tx,
    async ready() {
      const {
        rows: [login],
      } = await pool.query(`
        SELECT rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR pg_has_role(current_user,
          (SELECT nspowner FROM pg_namespace WHERE nspname='mart'), 'MEMBER') AS unsafe
        FROM pg_roles WHERE rolname = current_user`);
      if (!login || login.unsafe) throw Error('Use a restricted runtime database login.');
      await tx(null, (db) =>
        db.query(
          'SELECT p.id FROM mart.profiles p, mart.pos_sync s, mart.pos_events e, mart.order_settlements r LIMIT 0',
        ),
      );
    },
    close: () => pool.end(),
  };
}
