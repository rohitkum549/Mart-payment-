import pg from 'pg';
import { connection } from '../server/platform/database.js';

// Provision the first super admin out of band. All later staff assignments
// belong to the super-admin workspace. There is no public bootstrap endpoint.
const email = process.argv[2]?.trim().toLowerCase();
if (!email) throw Error('Provide the verified email of the first super admin.');
const db = new pg.Client(connection(process.env.MART_MIGRATION_URL, process.env.MART_CA_FILE));
await db.connect();
try {
  await db.query('BEGIN');
  await db.query('LOCK TABLE mart_management.profiles IN SHARE ROW EXCLUSIVE MODE');
  const {
    rows: [profile],
  } = await db.query(
    `
    UPDATE mart_management.profiles p SET role='super_admin'
    FROM auth.users u WHERE p.id=u.id AND p.email=$1 AND lower(u.email)=p.email
      AND u.email_confirmed_at IS NOT NULL AND NOT p.disabled AND p.role='shopper'
      AND NOT EXISTS (SELECT FROM mart_management.profiles WHERE role='super_admin')
    RETURNING p.id`,
    [email],
  );
  if (!profile) throw Error('A super admin already exists or the verified shopper was not found.');
  await db.query(
    "INSERT INTO mart_management.audit(event,subject) VALUES('super_admin.bootstrap',$1)",
    [profile.id],
  );
  await db.query('COMMIT');
  console.log('First super admin assigned. Sign out and use Staff sign-in.');
} finally {
  await db.end();
}
