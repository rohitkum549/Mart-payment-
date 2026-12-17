import { createHash, timingSafeEqual } from 'node:crypto';
import { product, requireThat, storeCode } from './validation.js';

const digest = (value) => createHash('sha256').update(value).digest();

export function posCredentials(keys) {
  if (!keys || Array.isArray(keys) || typeof keys !== 'object')
    throw Error('Invalid POS key mapping.');
  const credentials = new Map();
  for (const [code, key] of Object.entries(keys)) {
    if (storeCode(code) !== code || typeof key !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(key))
      throw Error('Use a 32–128 character random POS token per branch.');
    const hash = digest(key);
    if ([...credentials.values()].some((v) => timingSafeEqual(v, hash)))
      throw Error('Each POS token must be unique.');
    credentials.set(code, hash);
  }
  return credentials;
}

export function retailerCode(req, credentials) {
  const code = storeCode(req.params.code);
  const key = credentials.get(code);
  const token = /^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(req.get('Authorization') || '')?.[1];
  requireThat(
    key && token && timingSafeEqual(key, digest(token)),
    401,
    'Invalid retailer credentials.',
  );
  return code;
}

export function retailerCursor(req) {
  const after = req.query.after ?? '0';
  requireThat(
    typeof after === 'string' && /^\d+$/.test(after) && Number.isSafeInteger(Number(after)),
    400,
    'Invalid POS cursor.',
  );
  return Number(after);
}

export function retailerBatch(code, input) {
  requireThat(!Object.hasOwn(input, 'code') || input.code === code, 400, 'Branch mismatch.');
  const { revision, through, products } = input;
  requireThat(
    Number.isSafeInteger(revision) && revision > 0 && Number.isSafeInteger(through) && through >= 0,
    400,
    'Invalid POS revision or cursor.',
  );
  requireThat(
    Array.isArray(products) && products.length > 0 && products.length <= 100,
    400,
    'Send 1–100 packs per batch.',
  );
  const seen = new Set();
  const packs = products.map((item) => {
    const pack = product(item);
    requireThat(!seen.has(pack.barcode), 400, 'Duplicate barcode.');
    seen.add(pack.barcode);
    const stock = item.stock;
    requireThat(
      Number.isSafeInteger(stock) && stock >= 0 && stock <= 10000000,
      400,
      'Invalid on-hand count.',
    );
    return { ...pack, stock };
  });
  const hash = digest(JSON.stringify({ through, packs })).toString('hex');
  return { revision, through, packs, hash };
}
