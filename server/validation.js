import { boundaryResult } from '../shared/radius.js';

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function requireThat(condition, status, message) {
  if (!condition) throw new RequestError(status, message);
}

export function text(value, maxLength, label) {
  requireThat(
    typeof value === 'string' &&
      value.trim() &&
      value.length <= maxLength &&
      !/\p{Cc}/u.test(value),
    400,
    'Invalid ' + label + '.',
  );
  return value.trim();
}

export function storeCode(value) {
  const code = text(value, 32, 'store code').toUpperCase();
  requireThat(/^[A-Z0-9_-]+$/.test(code), 400, 'Invalid store code.');
  return code;
}

function coordinates(position) {
  const { latitude, longitude } = position;
  requireThat(
    Number.isFinite(latitude) &&
      Math.abs(latitude) <= 90 &&
      Number.isFinite(longitude) &&
      Math.abs(longitude) <= 180,
    400,
    'Invalid coordinates.',
  );
}

export function branch(input) {
  requireThat(input && typeof input === 'object', 400, 'Store details are required.');
  coordinates(input);
  const { radius, latitude, longitude, products = [] } = input;
  requireThat(
    Number.isInteger(radius) && radius >= 1 && radius <= 1000,
    400,
    'Use a radius of 1–1000 metres.',
  );
  requireThat(Array.isArray(products), 400, 'Products must be an array.');
  return {
    code: storeCode(input.code),
    name: text(input.name, 80, 'store name'),
    address: text(input.address, 200, 'store address'),
    latitude,
    longitude,
    radius,
    products,
  };
}

// Use the reported uncertainty as well as the distance to the centre.
// GPS is client-supplied. Physical inspection remains essential.
export function checkRadius(store, position, requireLocation, checkOnly = false) {
  if (!requireLocation && position === undefined) return;
  requireThat(position, 403, 'Allow location access to shop in this store.');
  coordinates(position);
  const { accuracy } = position;
  requireThat(Number.isFinite(accuracy) && accuracy >= 0, 400, 'Invalid location accuracy.');
  const result = boundaryResult(store, position);
  if (checkOnly) return result;
  requireThat(
    result === 'inside',
    403,
    'Location is outside the store or too imprecise. Move closer and try again.',
  );
}

function barcode(value) {
  requireThat(typeof value === 'string' && /^[0-9]{4,18}$/.test(value), 400, 'Invalid barcode.');
  return value;
}

function price(value) {
  requireThat(
    Number.isInteger(value) && value >= 1 && value <= 10000000,
    400,
    'Invalid price in paise.',
  );
  return value;
}

function offerCode(value) {
  requireThat(
    typeof value === 'string' && /^[A-Z0-9_-]{1,32}$/.test(value),
    400,
    'Invalid offer code.',
  );
  return value;
}

export function product(input) {
  requireThat(typeof input?.active === 'boolean', 400, 'Specify whether the product is active.');
  const image = input.image ?? null;
  const regular = price(input.price);
  let offer = null;
  if (input.offer != null) {
    const { code, price: discounted, expiresAt } = input.offer;
    requireThat(
      price(discounted) < regular,
      400,
      'The offer must cost less than the regular price.',
    );
    requireThat(
      typeof expiresAt === 'string' &&
        /^\d{4}-\d{2}-\d{2}T/.test(expiresAt) &&
        expiresAt.endsWith('Z') &&
        Number.isFinite(Date.parse(expiresAt)),
      400,
      'Enter a valid offer expiry in UTC.',
    );
    offer = {
      code: offerCode(code),
      price: discounted,
      expiresAt: new Date(expiresAt).toISOString(),
    };
  }
  requireThat(
    image === null || (Number.isInteger(image) && image >= 0 && image <= 8),
    400,
    'Invalid photo.',
  );
  return {
    barcode: barcode(input.barcode),
    name: text(input.name, 80, 'name'),
    pack: text(input.pack, 40, 'pack size'),
    category: text(input.category, 40, 'category'),
    price: regular,
    offer,
    active: input.active,
    image,
  };
}

export function checkout(input) {
  const { requestId, items, code } = input;
  requireThat(
    typeof requestId === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(requestId),
    400,
    'Provide a UUID for this checkout.',
  );
  requireThat(
    Array.isArray(items) && items.length >= 1 && items.length <= 100,
    400,
    'Use 1–100 different items.',
  );
  const seen = new Set();
  const lines = items.map((item) => {
    const id = barcode(item?.barcode);
    const { quantity } = item;
    requireThat(!seen.has(id), 400, 'Combine quantities for duplicate barcodes.');
    seen.add(id);
    requireThat(
      Number.isInteger(quantity) && quantity >= 1 && quantity <= 99,
      400,
      'Use 1–99 of each item.',
    );
    return {
      barcode: id,
      quantity,
      price: price(item.price),
      ...(item.offerCode !== undefined ? { offerCode: offerCode(item.offerCode) } : {}),
    };
  });
  return { requestId, code: storeCode(code), items: lines };
}
