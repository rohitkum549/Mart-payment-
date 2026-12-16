import { createPayments } from './payments.js';
import { openDatabase, databaseMode } from './db.js';
import { reconcile } from './settlements.js';

if (process.env.SWIFTCART_MODE !== 'razorpay') throw Error('Select a Razorpay environment first.');
const payments = createPayments();
const db = openDatabase(databaseMode(false, payments.keyId), process.env.SWIFTCART_DB);
try {
  const rows = await reconcile(db, payments);
  const counts = {};
  for (const { status } of rows) counts[status] = (counts[status] || 0) + 1;
  console.log(JSON.stringify({ examined: rows.length, counts }));
  if (counts.lookup_error || counts.failed || counts.reversed || counts.review)
    process.exitCode = 1;
} finally {
  db.close();
}
