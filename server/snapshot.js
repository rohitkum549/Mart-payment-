import { DatabaseSync, backup } from 'node:sqlite';
import { existsSync, mkdirSync, openSync, closeSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { databaseMode } from './db.js';
import { deploymentConfig } from './merchant.js';

const [action, path] = process.argv.slice(2);
const { demo } = deploymentConfig(process.env);
const mode = databaseMode(demo, process.env.RAZORPAY_KEY_ID);
const primary = resolve(process.env.SWIFTCART_DB || '.data/' + mode + '.sqlite');
if (!['backup', 'restore'].includes(action) || !path || process.env.SWIFTCART_DB === ':memory:')
  throw Error('Use snapshot.js backup|restore FILE on a persistent deployment.');
const [source, target] = action === 'backup' ? [primary, resolve(path)] : [resolve(path), primary];

function check(db) {
  if (
    db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
    db.prepare('PRAGMA foreign_key_check').get() ||
    db.prepare('SELECT mode FROM settings WHERE id=1').get()?.mode !== mode
  )
    throw Error('Integrity check failed or payment mode differs.');
}

process.umask(0o077);
const input = new DatabaseSync(source, { readOnly: true });
try {
  check(input);
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
  // Never overwrite the live database or another snapshot.
  if (['-wal', '-shm', '-journal'].some((suffix) => existsSync(target + suffix)))
    throw Error('Use a clean destination with no SQLite sidecar files.');
  closeSync(openSync(target, 'wx', 0o600));
  try {
    await backup(input, target);
    const output = new DatabaseSync(target, { readOnly: true });
    try {
      check(output);
    } finally {
      output.close();
    }
  } catch (error) {
    rmSync(target, { force: true });
    throw error;
  }
  console.log(JSON.stringify({ action, mode, integrity: 'ok' }));
} finally {
  input.close();
}
