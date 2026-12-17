import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cartSnapshot, editCart, scanLabel } from '../server/platform/cart.js';
import { itemLabel, offerLabel } from '../shared/labels.js';
import { stores } from '../server/seed.js';

const code = 'KOL1';
const shopper = { id: 'shopper-a' };
const [banana, milk] = stores[0].products;

test('store scans preserve pack identifiers, reject another mart and reject ambiguous labels', () => {
  const barcode = '0001234567895';
  assert.equal(scanLabel(barcode, code).barcode, barcode);
  assert.equal(scanLabel(itemLabel(code, barcode), code).barcode, barcode);
  assert.deepEqual(scanLabel(offerLabel(code, barcode, 'SAVE8'), code), {
    barcode,
    offerCode: 'SAVE8',
  });
  const foreign = itemLabel('KOL2', barcode);
  assert.throws(() => scanLabel(foreign, code), { status: 403 });
  for (const invalid of [
    null,
    42,
    '',
    'SC1:ITEM:KOL1:1000:100',
    'SC1:OFFER:KOL1:1000',
    'SC1:ITEM:KOL1:NaN',
    'https://example.org/pay',
  ]) {
    assert.throws(() => scanLabel(invalid, code), { status: 400 });
  }
});

// Script the rows returned by the database. No writes are permitted in these
// validation cases. PostgreSQL permissions and locking are tested separately.
function snapshot(...responses) {
  return {
    async query(sql) {
      assert.ok(sql.startsWith('SELECT'), 'Unexpected cart mutation');
      assert.ok(responses.length, 'Unexpected additional query');
      const rows = responses.shift();
      return { rowCount: rows.length, rows };
    },
  };
}
const line = (pack) => ({ ...pack, quantity: 1, unit_price: pack.price, offer_code: null });

test('checkout rejects offsetting price edits even if the combined total is unchanged', async () => {
  const edited = [
    { ...line(banana), price: banana.price + 100 },
    { ...line(milk), price: milk.price - 100 },
  ];
  await assert.rejects(
    cartSnapshot(snapshot([{ version: 1 }], edited), shopper, code, 'checkout'),
    { status: 409, message: /Price or offer changed/ },
  );
  const unmodified = await cartSnapshot(
    snapshot([{ version: 1 }], [line(banana), line(milk)]),
    shopper,
    code,
    'checkout',
  );
  assert.equal(unmodified.total, banana.price + milk.price);
});

test('a withdrawn pack, insufficient quantity or expired discount must be reviewed before checkout', async () => {
  for (const invalid of [
    { ...line(milk), active: false },
    { ...line(milk), stock: 0 },
    {
      ...line(banana),
      unit_price: banana.offer.price,
      offer_code: 'SAVE8',
      offer: { ...banana.offer, expiresAt: '2000-01-01T00:00:00.000Z' },
    },
  ])
    await assert.rejects(
      cartSnapshot(snapshot([{ version: 1 }], [invalid]), shopper, code, 'checkout'),
      { status: 409 },
    );
});

test('repeated offer scans preserve quantity and version, stale clients cannot apply edits', async () => {
  const row = { ...line(banana), quantity: 2, unit_price: banana.offer.price, offer_code: 'SAVE8' };
  const scan = offerLabel(code, banana.barcode, 'SAVE8');
  const repeated = await editCart(snapshot([{ version: 3 }], [row], [banana]), shopper, code, {
    scan,
    version: 3,
  });
  assert.equal(repeated.version, 3);
  assert.equal(repeated.items[0].quantity, 2);
  assert.equal(repeated.total, banana.offer.price * 2);
  await assert.rejects(
    editCart(snapshot([{ version: 3 }], [row]), shopper, code, {
      version: 2,
      barcode: banana.barcode,
      quantity: 0,
    }),
    { status: 409 },
  );
  await assert.rejects(editCart(snapshot(), shopper, code, { version: 3, scan, quantity: 9 }), {
    status: 400,
  });
});
