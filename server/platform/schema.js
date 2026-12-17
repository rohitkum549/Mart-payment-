// SQL files run in their own transactions. Also recognise installations made
// through the Supabase SQL editor, which does not use the Node migration runner.
export const revisions = [
  {
    file: '004_mart_management.sql',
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
    WHERE n.nspname='mart_management' AND c.relkind IN ('r','p')`);
  return new Map(rows.map((row) => [row.name, row]));
}

export function revisionPresent(revision, tables) {
  const present = revision.tables.filter((name) => tables.has(name));
  if (!present.length) return false;
  if (present.length !== revision.tables.length)
    throw Error('Incomplete installation of ' + revision.file + '. Review the existing schema.');
  for (const name of present) {
    const { rls, protected: policies, exposed } = tables.get(name);
    if (!rls || !policies || exposed)
      throw Error('Review access policies on mart_management.' + name);
  }
  return true;
}
