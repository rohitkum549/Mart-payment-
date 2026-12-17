import { randomBytes, scryptSync } from 'node:crypto';
import { requireThat } from './validation.js';

export function operationsSchema(db) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS operators(username TEXT PRIMARY KEY,salt TEXT NOT NULL,hash TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS operator_sessions(id TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES operators(username) ON DELETE CASCADE, expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS recovery(shopper TEXT PRIMARY KEY REFERENCES shoppers(id),digest TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS applications(
   id TEXT PRIMARY KEY,code TEXT NOT NULL,name TEXT NOT NULL,address TEXT NOT NULL,latitude REAL NOT NULL,longitude REAL NOT NULL,radius INTEGER NOT NULL,
   username TEXT NOT NULL,email TEXT NOT NULL,salt TEXT,hash TEXT,status TEXT NOT NULL DEFAULT 'pending',reason TEXT,createdAt TEXT NOT NULL);
 CREATE UNIQUE INDEX IF NOT EXISTS pending_codes ON applications(code) WHERE status='pending';
 CREATE TABLE IF NOT EXISTS policies(code TEXT PRIMARY KEY REFERENCES stores(code),suspended INTEGER NOT NULL DEFAULT 0,bps INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY, actor TEXT NOT NULL, event TEXT NOT NULL, subject TEXT NOT NULL,createdAt TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS stock(code TEXT,barcode TEXT,units INTEGER NOT NULL CHECK(units>=0),PRIMARY KEY(code,barcode),FOREIGN KEY(code,barcode) REFERENCES products(code,barcode));
 CREATE TABLE IF NOT EXISTS movements(id INTEGER PRIMARY KEY,code TEXT NOT NULL,barcode TEXT NOT NULL,delta INTEGER NOT NULL,actor TEXT NOT NULL,reason TEXT NOT NULL,orderId TEXT,createdAt TEXT NOT NULL, UNIQUE(orderId,barcode,reason));
 CREATE INDEX IF NOT EXISTS branch_movements ON movements(code,id);
 CREATE TABLE IF NOT EXISTS refund_exceptions(orderId TEXT PRIMARY KEY REFERENCES orders(id),refundId TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS provider_checks(orderId TEXT PRIMARY KEY REFERENCES orders(id), checkedAt INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS terms(
   orderId TEXT PRIMARY KEY REFERENCES orders(id),bps INTEGER NOT NULL,commission INTEGER NOT NULL,martAmount INTEGER NOT NULL,
   expires INTEGER,state TEXT NOT NULL DEFAULT 'open',reason TEXT,refundId TEXT UNIQUE,late INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS expiring ON terms(expires) WHERE expires IS NOT NULL;
 `);
}

export function audit(db, actor, event, subject) {
  db.prepare('INSERT INTO activity(actor,event,subject,createdAt) VALUES(?,?,?,?)').run(
    actor,
    event,
    subject,
    new Date().toISOString(),
  );
}

export function savePlatform(db, username, password, demo = false) {
  requireThat(
    typeof username === 'string' && /^[a-zA-Z0-9._-]{2,64}$/.test(username),
    400,
    'Invalid operator name.',
  );
  requireThat(
    typeof password === 'string' &&
      password.trim().length >= (demo ? 8 : 12) &&
      password.length <= 128,
    400,
    'Use an operator password of 12–128 characters.',
  );
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  db.prepare(
    'INSERT INTO operators VALUES(?,?,?) ON CONFLICT(username) DO UPDATE SET salt=excluded.salt,hash=excluded.hash',
  ).run(username, salt, hash);
  db.prepare('DELETE FROM operator_sessions WHERE username=?').run(username);
}

export function ensureOpen(db, code) {
  requireThat(
    !db.prepare('SELECT suspended FROM policies WHERE code=?').get(code)?.suspended,
    403,
    'This branch is temporarily closed.',
  );
}

export function priceSplit(db, code, total) {
  const bps = db.prepare('SELECT bps FROM policies WHERE code=?').get(code)?.bps ?? 0;
  const commission = Math.floor((total * bps + 5000) / 10000);
  requireThat(commission < total, 409, 'Mart allocation must be positive.');
  return { bps, commission, martAmount: total - commission };
}
