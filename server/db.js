import { operationsSchema, savePlatform } from './operations-db.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomBytes, scryptSync } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { stores } from './seed.js';
import { branch, product, requireThat, storeCode } from './validation.js';

export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function posSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pos_events(
      cursor INTEGER PRIMARY KEY, code TEXT NOT NULL REFERENCES stores(code),
      orderId TEXT NOT NULL REFERENCES orders(id), kind TEXT NOT NULL CHECK(kind IN ('sale','return')),
      createdAt TEXT NOT NULL, UNIQUE(orderId,kind));
    CREATE INDEX IF NOT EXISTS pos_feed ON pos_events(code,cursor);
    CREATE TABLE IF NOT EXISTS pos_sync(
      code TEXT PRIMARY KEY REFERENCES stores(code), revision INTEGER NOT NULL, digest TEXT NOT NULL);
  `);
}

export function databaseMode(demo, keyId) {
  if (demo) return 'demo';
  return keyId?.startsWith('rzp_live_') ? 'live' : 'test';
}

export function openDatabase(mode, dbPath = resolve('.data', mode + '.sqlite')) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS settings (
        id INTEGER PRIMARY KEY CHECK (id=1), mode TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS stores (
        code TEXT PRIMARY KEY, name TEXT NOT NULL, address TEXT NOT NULL,
        latitude REAL NOT NULL, longitude REAL NOT NULL, radius INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS products (
        code TEXT REFERENCES stores(code), barcode TEXT, data TEXT NOT NULL,
        PRIMARY KEY (code, barcode)
      );
      CREATE TABLE IF NOT EXISTS users (
        username TEXT PRIMARY KEY, code TEXT REFERENCES stores(code),
        role TEXT CHECK (role IN ('admin','exit')), salt TEXT NOT NULL, hash TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS staff_sessions (
        id TEXT PRIMARY KEY, username TEXT REFERENCES users(username) ON DELETE CASCADE,
        expires INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS guests (
        id TEXT PRIMARY KEY, expires INTEGER NOT NULL,
        code TEXT REFERENCES stores(code), visitExpires INTEGER
      );
      CREATE TABLE IF NOT EXISTS shoppers (
        id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS shopper_sessions (
        session TEXT PRIMARY KEY REFERENCES guests(id) ON DELETE CASCADE,
        shopper TEXT NOT NULL REFERENCES shoppers(id)
      );
      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY, guest TEXT NOT NULL, requestId TEXT NOT NULL, basket TEXT NOT NULL,
        code TEXT NOT NULL REFERENCES stores(code), storeName TEXT NOT NULL, address TEXT NOT NULL,
        createdAt TEXT NOT NULL, items TEXT NOT NULL, total INTEGER NOT NULL,
        status TEXT DEFAULT 'pending' CHECK(status IN ('pending','paid','exited')),
        providerOrderId TEXT UNIQUE, keyId TEXT, paymentId TEXT UNIQUE, paidAt TEXT,
        token TEXT UNIQUE, exitedAt TEXT, exitedBy TEXT,
        UNIQUE(guest, requestId)
      );
      CREATE TABLE IF NOT EXISTS order_routes (
        orderId TEXT PRIMARY KEY REFERENCES orders(id),
        account TEXT NOT NULL, transferId TEXT UNIQUE, checkedAt TEXT,
        status TEXT NOT NULL CHECK(status IN ('pending','simulated','held','processed','settled','review','reversed','failed'))
      );
      CREATE INDEX IF NOT EXISTS branch_payments ON orders(code, paidAt DESC);
      CREATE INDEX IF NOT EXISTS order_history ON orders(guest, createdAt);
    `);
    transaction(db, () => {
      const config = db.prepare('SELECT mode FROM settings').get();
      if (config && config.mode !== mode)
        throw new Error('Database belongs to a different payment mode.');
      operationsSchema(db);
      posSchema(db);
      if (mode === 'demo' && !db.prepare('SELECT 1 FROM operators LIMIT 1').get())
        savePlatform(db, 'operator', 'swiftcart', true);
      // Preserve all existing counts and only initialise packs predating inventory.
      db.prepare('INSERT OR IGNORE INTO stock SELECT code,barcode,? FROM products').run(
        mode === 'demo' ? 100 : 0,
      );
      // An earlier checkout has no stock hold. Retire it before accepting new
      // sales. A subsequent capture must enter the same late-payment review.
      db.exec(`INSERT INTO terms(orderId,bps,commission,martAmount,state,reason)
        SELECT id,0,0,total,'cancelled','Checkout closed during inventory upgrade'
        FROM orders o WHERE o.status='pending' AND NOT EXISTS
        (SELECT 1 FROM terms t WHERE t.orderId=o.id)`);
      if (config) {
        if (mode === 'demo') upgradeDemoLabels(db);
        return;
      }
      db.prepare('INSERT INTO settings VALUES (1, ?)').run(mode);
      if (mode === 'demo') {
        for (const store of stores) writeStore(db, store);
        for (const role of ['admin', 'exit']) {
          writeStaff(db, 'FRESH', role, role, 'swiftcart');
          writeStaff(db, 'DAILY', role + '2', role, 'swiftcart');
        }
      }
    });
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

// Only upgrade a legacy demo row that is still identical to the original fixture.
// Subsequent saves include an explicit offer or null, so removing it stays permanent.
function upgradeDemoLabels(db) {
  const load = db.prepare('SELECT data FROM products WHERE code=? AND barcode=?');
  for (const store of stores) {
    for (const sample of store.products) {
      if (!sample.offer) continue;
      const row = load.get(store.code, sample.barcode);
      const { offer, ...legacy } = product(sample);
      if (row && isDeepStrictEqual(JSON.parse(row.data), legacy))
        saveProduct(db, store.code, sample);
    }
  }
}

export function getStore(db, code) {
  const store = db.prepare('SELECT * FROM stores WHERE code=?').get(code);
  requireThat(store, 404, 'Store not found. Check the entrance code.');
  return store;
}

export function catalogue(db, store, showInactive = false) {
  const { code, name, address } = store;
  const products = db
    .prepare(
      'SELECT data,units FROM products p JOIN stock s USING(code,barcode) WHERE p.code=? ORDER BY p.rowid',
    )
    .all(code)
    .map((row) => ({ ...JSON.parse(row.data), stock: row.units }))
    .filter((item) => item.active || showInactive);
  return { code, name, address, products };
}

export function saveProduct(db, code, input, initialStock) {
  const item = product(input);
  const units =
    initialStock ?? (db.prepare('SELECT mode FROM settings').get().mode === 'demo' ? 100 : 0);
  requireThat(
    Number.isInteger(units) && units >= 0 && units <= 10000000,
    400,
    'Invalid opening stock.',
  );
  db.prepare(
    `INSERT INTO products VALUES (?, ?, ?)
    ON CONFLICT(code, barcode) DO UPDATE SET data=excluded.data`,
  ).run(code, item.barcode, JSON.stringify(item));
  db.prepare('INSERT OR IGNORE INTO stock VALUES(?,?,?)').run(code, item.barcode, units);
}

function writeStore(db, input) {
  const { code, name, address, latitude, longitude, radius, products } = branch(input);
  db.prepare(
    `INSERT INTO stores VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(code) DO UPDATE SET name=excluded.name, address=excluded.address,
      latitude=excluded.latitude, longitude=excluded.longitude, radius=excluded.radius`,
  ).run(code, name, address, latitude, longitude, radius);
  for (const item of products) saveProduct(db, code, item, item.stock);
}

export function saveStore(db, input) {
  transaction(db, () => writeStore(db, input));
}

function writeStaff(db, code, username, role, password) {
  const store = getStore(db, storeCode(code));
  requireThat(
    typeof username === 'string' && /^[a-zA-Z0-9._-]{2,64}$/.test(username),
    400,
    'Invalid username.',
  );
  requireThat(['admin', 'exit'].includes(role), 400, 'Use role admin or exit.');
  requireThat(
    typeof password === 'string' && password.length > 0 && password.length <= 128,
    400,
    'Invalid password.',
  );
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  db.prepare('DELETE FROM staff_sessions WHERE username=?').run(username);
  db.prepare(
    `INSERT INTO users VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(username) DO UPDATE SET code=excluded.code, role=excluded.role,
      salt=excluded.salt, hash=excluded.hash`,
  ).run(username, store.code, role, salt, hash);
}

export function saveStaff(db, code, username, role, password) {
  transaction(db, () => writeStaff(db, code, username, role, password));
}
