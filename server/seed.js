// These are fictional, fixed-price packs. Use internal EAN-13s for the demo.
const shelf = [
  ['Robusta Banana', '6 pcs', 'Fruits & Veg', 48, 54],
  ['Fresh Milk', '500 ml', 'Dairy', 32, 30],
  ['Brown Bread', '400 g', 'Bakery', 45, 50],
  ['Farm Tomatoes', '500 g', 'Fruits & Veg', 28, 25],
  ['Potato Chips', '52 g', 'Snacks', 20, 18],
  ['Orange Juice', '1 L', 'Beverages', 115, 120],
  ['Royal Gala Apples', '2 pcs', 'Fruits & Veg', 95, 90],
  ['Fresh Curd', '400 g', 'Dairy', 42, 45],
  ['Butter Biscuits', '120 g', 'Snacks', 35, 30],
];

function products(priceIndex) {
  return shelf.map((row, image) => {
    const [name, pack, category] = row;
    const digits = '20000000000' + (image + 1);
    const sum = [...digits].reduce((n, d, i) => n + Number(d) * (i % 2 ? 3 : 1), 0);
    const barcode = digits + ((10 - (sum % 10)) % 10);
    const offer =
      image === 0 && priceIndex === 3
        ? { code: 'SAVE8', price: 4000, expiresAt: '2099-12-31T23:59:59.000Z' }
        : null;
    return {
      barcode,
      name,
      pack,
      category,
      image,
      offer,
      price: row[priceIndex] * 100,
      stock: 100,
      active: true,
    };
  });
}

export const stores = [
  {
    code: 'FRESH',
    name: 'FreshMart',
    address: 'Indiranagar, Bengaluru',
    latitude: 12.9784,
    longitude: 77.6408,
    radius: 150,
    products: products(3),
  },
  {
    code: 'DAILY',
    name: 'Daily Mart',
    address: 'Koramangala, Bengaluru',
    latitude: 12.9352,
    longitude: 77.6245,
    radius: 120,
    products: products(4),
  },
];
