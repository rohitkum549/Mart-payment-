import { readFileSync } from 'node:fs';
import { revisions } from '../server/platform/schema.js';
const read = (path) => readFileSync(new URL('../supabase/' + path, import.meta.url), 'utf8');

// A single, all-or-nothing installation for an empty mart in the SQL editor.
// Already installed deployments use the incremental migration runner instead.
const sections = revisions.map(({ file }) => {
  const sql = read('migrations/' + file);
  if (!/^begin;$/m.test(sql) || !/^commit;\s*$/m.test(sql))
    throw Error('Unexpected migration format: ' + file);
  return '-- ' + file + '\n' + sql.replace(/^begin;$/m, '').replace(/^commit;\s*$/m, '');
});
process.stdout.write(
  [
    '-- SwiftCart | Supabase | fresh installation in the dedicated mart schema',
    '-- Run once as the database owner. No sample data, passwords or users are included.',
    'begin;',
    "select pg_advisory_xact_lock(hashtextextended('swiftcart:migrations',0));",
    ...sections,
    'commit;',
    read('verify.sql'),
  ].join('\n\n'),
);
