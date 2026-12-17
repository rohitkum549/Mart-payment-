// SQL files run in their own transactions. Also recognise installations made
// through the Supabase SQL editor, which does not use the Node migration runner.
export const revisions = [
  {
    file: '004_mart.sql',
    tables: [
      'profiles',
      'areas',
      'marts',
      'visits',
      'products',
      'carts',
      'cart_items',
      'orders',
      'returns',
      'audit',
      'portal_sessions',
      'login_limits',
    ],
  },
  { file: '005_pos.sql', tables: ['pos_sync', 'pos_events'] },
  { file: '006_settlements.sql', tables: ['order_settlements'] },
];

export async function installedTables(db) {
  const { rows } = await db.query(`
    SELECT c.relname AS name, c.relrowsecurity AS rls,
      EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid) AS protected,
      EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname IN ('anon','authenticated')
        AND has_schema_privilege(r.oid,n.oid,'USAGE')
        AND has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE')) AS exposed
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='mart' AND c.relkind IN ('r','p')`);
  return new Map(rows.map((row) => [row.name, row]));
}

export function revisionPresent(revision, tables) {
  const present = revision.tables.filter((name) => tables.has(name));
  if (!present.length) return false;
  if (present.length !== revision.tables.length)
    throw Error('Incomplete installation of ' + revision.file + '. Review the existing schema.');
  for (const name of present) {
    const { rls, protected: policies, exposed } = tables.get(name);
    if (!rls || !policies || exposed) throw Error('Review access policies on mart.' + name);
  }
  return true;
}

// Only return a public project reference for a recognised Supabase connection.
// Never expose the database URL, credentials, internal host or connection user.
export function databaseTarget(uri) {
  const { hostname, username } = new URL(uri);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  const direct = /^db\.([a-z0-9]{20})\.supabase\.co$/.exec(hostname);
  const pooled = hostname.endsWith('.pooler.supabase.com') && /\.([a-z0-9]{20})$/.exec(username);
  return { local, project: direct?.[1] || pooled?.[1] || null };
}

export async function databaseEvidence(db, target) {
  // Resolve the relation in the same live session used for staff queries.
  const {
    rows: [evidence],
  } = await db.query(`
    SELECT n.nspname AS schema,
      (SELECT count(*)::int FROM pg_constraint WHERE connamespace=n.oid AND contype='f') AS "foreignKeys",
      count(*)::int AS tables,
      count(*) FILTER (WHERE c.relrowsecurity)::int AS "rlsTables",
      clock_timestamp() AS "checkedAt"
    FROM pg_namespace n JOIN pg_class c ON c.relnamespace=n.oid AND c.relkind IN ('r','p')
    WHERE n.oid=(SELECT relnamespace FROM pg_class WHERE oid='profiles'::regclass)
    GROUP BY n.oid,n.nspname`);
  return { ...evidence, ...target };
}
