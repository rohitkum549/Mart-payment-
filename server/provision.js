import { savePlatform } from './operations-db.js';
import { readFileSync } from 'node:fs';
import { databaseMode, openDatabase, saveStaff, saveStore, transaction } from './db.js';

function provision() {
  const [command, ...args] = process.argv.slice(2);
  const { SWIFTCART_MODE, RAZORPAY_KEY_ID, SWIFTCART_DB, SWIFTCART_PASSWORD } = process.env;
  if (SWIFTCART_MODE !== 'razorpay' || !/^rzp_(test|live)_[A-Za-z0-9_-]+$/.test(RAZORPAY_KEY_ID)) {
    throw new Error(
      'Set SWIFTCART_MODE=razorpay and RAZORPAY_KEY_ID to select a merchant database.',
    );
  }
  const mode = databaseMode(false, RAZORPAY_KEY_ID);
  const db = openDatabase(mode, SWIFTCART_DB);
  try {
    if (command === 'platform' && args.length === 1) {
      transaction(db, () => savePlatform(db, args[0], SWIFTCART_PASSWORD));
    } else if (command === 'revoke-platform' && args.length === 1) {
      if (!db.prepare('DELETE FROM operators WHERE username=?').run(args[0]).changes)
        throw Error('Operator not found.');
    } else if (command === 'store' && args.length === 1) {
      saveStore(db, JSON.parse(readFileSync(args[0], 'utf8')));
    } else if (command === 'staff' && args.length === 3) {
      if (!SWIFTCART_PASSWORD || SWIFTCART_PASSWORD.trim().length < 12) {
        throw new Error('Set SWIFTCART_PASSWORD to a unique password of 12–128 characters.');
      }
      saveStaff(db, ...args, SWIFTCART_PASSWORD);
    } else if (command === 'revoke' && args.length === 1) {
      const result = db.prepare('DELETE FROM users WHERE username=?').run(args[0]);
      if (!result.changes) throw new Error('User not found.');
    } else {
      throw new Error(
        'Usage: node server/provision.js store file.json | staff CODE username admin|exit | revoke username | platform username | revoke-platform username',
      );
    }
    console.log(`Applied ${command} to the ${mode} database.`);
  } finally {
    db.close();
  }
}

try {
  provision();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
