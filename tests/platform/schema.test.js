import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fixture } from './fixture.js';
import { revisions } from '../../server/platform/schema.js';

test('mart inventory matches the SQL editor report and the API uses the restricted role', async (t) => {
  const { owner, tx } = await fixture(t);
  const report = readFileSync(new URL('../../supabase/verify.sql', import.meta.url), 'utf8');
  const { rows } = await owner.query(report);
  const expected = revisions.flatMap((rev) => rev.tables).map((table) => 'mart.' + table);
  assert.deepEqual(rows.map((row) => row.app_table).sort(), expected.sort());
  assert.ok(rows.every((row) => row.installed && row.rls && Number(row.policies) > 0));
  assert.match(
    rows.find((row) => row.app_table === 'mart.profiles').foreign_keys,
    /REFERENCES auth.users\(id\)/,
  );
  const {
    rows: [links],
  } = await owner.query(
    "SELECT count(*)::int AS n FROM pg_constraint WHERE connamespace='mart'::regnamespace AND contype='f'",
  );
  assert.equal(links.n, 22);
  await tx(null, async (db) => {
    const {
      rows: [context],
    } = await db.query(
      "SELECT current_user AS role, 'profiles'::regclass='mart.profiles'::regclass AS connected",
    );
    assert.deepEqual(context, { role: 'mart_api', connected: true });
  });
});
