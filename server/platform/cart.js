import { requireThat, storeCode, text } from '../validation.js';

const conflict = 'Cart changed. Revisit the mart to review your cart.';
const priceChange = 'Price or offer changed. Revisit the mart to review your cart.';

// Accept only SwiftCart labels or numeric pack codes. Labels never supply a price.
export function scanLabel(value, code) {
  const scan = text(value, 96, 'scan');
  if (/^[0-9]{4,18}$/.test(scan)) return { barcode: scan };
  const label = /^SC1:(ITEM|OFFER):([A-Z0-9_-]{1,32}):([0-9]{4,18})(?::([A-Z0-9_-]{1,32}))?$/.exec(
    scan,
  );
  requireThat(label && (label[1] === 'OFFER') === !!label[4], 400, 'Invalid product label.');
  requireThat(storeCode(label[2]) === code, 403, 'This label is for another mart.');
  return { barcode: label[3], offerCode: label[4] };
}

function asLine(pack, quantity, offerCode, now) {
  const offer = pack.offer;
  if (offerCode && offer?.code === offerCode && Date.parse(offer.expiresAt) > now) {
    return { ...pack, quantity, regularPrice: pack.price, price: offer.price, offerCode };
  }
  return { ...pack, quantity };
}

function cart(version, items) {
  const total = items.reduce((sum, line) => sum + line.quantity * line.price, 0);
  return { version, items, total };
}

function ensureAvailable(line) {
  requireThat(line.active, 409, 'This pack is no longer available.');
  requireThat(line.quantity <= line.stock, 409, 'Insufficient stock. Reduce the quantity.');
}

async function saveLine(db, key, line) {
  await db.query(
    `INSERT INTO cart_items (user_id,code,barcode,quantity,offer_code,unit_price)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (user_id,code,barcode) DO UPDATE SET
       quantity=excluded.quantity,offer_code=excluded.offer_code,unit_price=excluded.unit_price`,
    [...key, line.barcode, line.quantity, line.offerCode ?? null, line.price],
  );
}

async function bumpVersion(db, key) {
  const result = await db.query(
    'UPDATE carts SET version=version+1 WHERE user_id=$1 AND code=$2 RETURNING version',
    key,
  );
  requireThat(result.rowCount === 1, 409, conflict);
  return result.rows[0].version;
}

// Every editor locks the parent cart before touching its lines. Checkout also
// locks the products in barcode order to prevent two orders overselling a pack.
export async function cartSnapshot(db, user, code, mode) {
  const key = [user.id, code];
  const current = await db.query(
    `SELECT version FROM carts WHERE user_id=$1 AND code=$2${mode === 'read' ? '' : ' FOR UPDATE'}`,
    key,
  );
  requireThat(current.rowCount === 1, 403, 'Re-enter your mart.');
  const { rows } = await db.query(
    `SELECT p.barcode,p.name,p.pack,p.category,p.price,p.stock,p.active,p.image,p.offer,
            i.quantity,i.offer_code,i.unit_price
       FROM cart_items i JOIN products p USING (code,barcode)
      WHERE i.user_id=$1 AND i.code=$2 ORDER BY i.barcode${mode === 'checkout' ? ' FOR UPDATE OF p' : ''}`,
    key,
  );
  const now = Date.now();
  let repriced = false;
  const items = [];
  for (const { quantity, offer_code, unit_price, ...pack } of rows) {
    const line = asLine(pack, quantity, offer_code, now);
    if (line.price !== unit_price || (line.offerCode ?? null) !== offer_code) {
      // Only an explicit visit refreshes the quote. Comparing line prices
      // catches offsetting changes even when the total stays the same.
      requireThat(mode === 'review', 409, priceChange);
      await saveLine(db, key, line);
      repriced = true;
    }
    if (mode === 'checkout' || mode === 'read') ensureAvailable(line);
    items.push(line);
  }
  const version = repriced ? await bumpVersion(db, key) : current.rows[0].version;
  const result = cart(version, items);
  if (mode === 'checkout') requireThat(result.total <= 2147483647, 409, 'Reduce the cart total.');
  return result;
}

async function scanPack(db, code, scan) {
  const { barcode, offerCode } = scanLabel(scan, code);
  // Cameras may return the UPC-A equivalent of a zero-prefixed EAN-13.
  const alternate = scan.trim() === barcode && barcode.length === 12 ? '0' + barcode : null;
  const { rows } = await db.query(
    `SELECT barcode,name,pack,category,price,stock,active,image,offer FROM products
      WHERE code=$1 AND barcode IN ($2,$3) AND active
      ORDER BY barcode=$2 DESC LIMIT 1`,
    [code, barcode, alternate],
  );
  requireThat(rows.length, 404, 'Pack not found at this mart.');
  return { pack: rows[0], offerCode };
}

export async function editCart(db, user, code, input) {
  const key = [user.id, code];
  const scanning = Object.hasOwn(input, 'scan');
  requireThat(
    Number.isInteger(input.version) &&
      input.version >= 0 &&
      (scanning
        ? !Object.hasOwn(input, 'barcode') && !Object.hasOwn(input, 'quantity')
        : typeof input.barcode === 'string' &&
          /^[0-9]{4,18}$/.test(input.barcode) &&
          Number.isInteger(input.quantity) &&
          input.quantity >= 0 &&
          input.quantity <= 99),
    400,
    'Provide a cart version and one scan or quantity change.',
  );
  const previous = await cartSnapshot(db, user, code, 'edit');
  requireThat(input.version === previous.version, 409, conflict);
  const items = previous.items;
  if (scanning) {
    const { pack, offerCode } = await scanPack(db, code, input.scan);
    const existing = items.find((item) => item.barcode === pack.barcode);
    // A promotion changes the price of packs already scanned. Repeated
    // promotion scans must not count another physical pack.
    const count = existing?.quantity ?? 0;
    const quantity = offerCode ? Math.max(1, count) : count + 1;
    const line = asLine(pack, quantity, offerCode ?? existing?.offerCode, Date.now());
    if (offerCode)
      requireThat(line.offerCode === offerCode, 409, 'This offer is invalid or expired.');
    if (existing)
      requireThat(
        (existing.regularPrice ?? existing.price) === pack.price &&
          (!existing.offerCode || existing.price === line.price),
        409,
        priceChange,
      );
    requireThat(quantity <= 99, 409, 'Limit of 99 packs per product.');
    ensureAvailable(line);
    if (offerCode && existing?.offerCode === offerCode) return previous;
    requireThat(existing || items.length < 100, 409, 'Limit of 100 different products.');
    await saveLine(db, key, line);
    if (existing) items[items.indexOf(existing)] = line;
    else items.push(line);
  } else {
    const line = items.find((item) => item.barcode === input.barcode);
    requireThat(line, 404, 'Pack not found in your cart.');
    if (input.quantity === 0) {
      await db.query('DELETE FROM cart_items WHERE user_id=$1 AND code=$2 AND barcode=$3', [
        ...key,
        line.barcode,
      ]);
      items.splice(items.indexOf(line), 1);
    } else {
      // Permit a decrease even if an item was withdrawn or stock dropped.
      if (input.quantity > line.quantity) ensureAvailable({ ...line, quantity: input.quantity });
      line.quantity = input.quantity;
      await saveLine(db, key, line);
    }
  }
  const updated = cart(await bumpVersion(db, key), items);
  requireThat(
    updated.total <= 2147483647 || updated.total < previous.total,
    409,
    'Reduce the cart total.',
  );
  return updated;
}
