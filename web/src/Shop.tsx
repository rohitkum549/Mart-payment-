import { useState } from 'react';
import {
  ArrowRight,
  Barcode,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  LockKeyhole,
  MapPin,
  Minus,
  Package,
  Plus,
  ScanBarcode,
  ScanLine,
  Search,
  ShoppingCart,
  Store as StoreIcon,
  Trash2,
} from 'lucide-react';
import { itemLabel, offerLabel } from '../../shared/labels.js';
import { money } from './shared';
import type { Product, Line, Store } from '../../shared/client';
import Scanner, { Modal } from './Scanner';

type CartActions = { change: (item: Product, delta: number, offerCode?: string) => boolean };

function Quantity({ item, quantity, change }: CartActions & { item: Product; quantity: number }) {
  if (!quantity)
    return (
      <button
        className="add"
        disabled={item.stock === 0}
        aria-label={'Add ' + item.name}
        onClick={() => change(item, 1)}
      >
        <Plus size={19} />
      </button>
    );
  return (
    <div className="quantity">
      <button aria-label={'Decrease ' + item.name} onClick={() => change(item, -1)}>
        <Minus size={15} />
      </button>
      {quantity}
      <button
        aria-label={'Increase ' + item.name}
        disabled={quantity >= 99 || quantity >= (item.stock ?? 99)}
        onClick={() => change(item, 1)}
      >
        <Plus size={15} />
      </button>
    </div>
  );
}

function Photo({ item }: { item: Product }) {
  const id = item.image;
  if (id == null || id < 0 || id > 8)
    return (
      <div className="photo fallback">
        <Package />
      </div>
    );
  return (
    <div
      className="photo"
      style={{ backgroundPosition: (id % 3) * 50 + '% ' + Math.floor(id / 3) * 50 + '%' }}
    />
  );
}

function Catalogue({ store, change, lines }: CartActions & { store: Store; lines: Line[] }) {
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<Product>();
  const categories = Array.from(new Set(store.products.map((p) => p.category)));
  const products = store.products.filter(
    (p) =>
      (!filter || p.category === filter) &&
      [p.barcode, p.name, p.category].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  );
  const qty = (item: Product) => lines.find((line) => line.barcode === item.barcode)?.quantity || 0;
  return (
    <section aria-label="Store catalogue">
      <div className="between catalogueHead">
        <h2>Store catalogue</h2>
        <label className="search">
          <Search size={18} />
          <input
            type="search"
            value={query}
            aria-label="Search products"
            placeholder="Search products"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <div className="filters">
        {['', ...categories].map((category) => (
          <button
            key={category}
            aria-pressed={category === filter}
            onClick={() => setFilter(category)}
          >
            {category || 'All items'}
          </button>
        ))}
      </div>
      <div className="shelf">
        {products.map((p) => (
          <article className="panel product" key={p.barcode}>
            <button className="productInfo" onClick={() => setDetail(p)}>
              <Photo item={p} />
              <strong>{p.name}</strong>
              <small>
                {p.pack}
                {p.stock === 0
                  ? ' · Sold out'
                  : p.stock != null && p.stock <= 5
                    ? ' · ' + p.stock + ' left'
                    : ''}
              </small>
            </button>
            <div className="between">
              <b>{money(p.price)}</b>
              <Quantity change={change} item={p} quantity={qty(p)} />
            </div>
          </article>
        ))}
      </div>
      {!products.length && (
        <div className="panel empty">
          <Search />
          <h3>{store.products.length ? 'No matching products' : 'No products available'}</h3>
          {store.products.length > 0 && (
            <button
              className="subtle"
              onClick={() => {
                setQuery('');
                setFilter('');
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      )}
      {detail && (
        <Modal title={detail.name} onClose={() => setDetail(undefined)}>
          <Photo item={detail} />
          <p>
            {detail.pack} · {detail.category}
          </p>
          <div className="row">
            <Barcode />
            <code>{detail.barcode}</code>
          </div>
          <div className="between total">
            <b>{money(detail.price)}</b>
            <Quantity change={change} item={detail} quantity={qty(detail)} />
          </div>
        </Modal>
      )}
    </section>
  );
}

function EmptyCart() {
  return (
    <div className="empty">
      <svg viewBox="0 0 152 122" width="148" aria-hidden="true" fill="none">
        <circle cx="76" cy="60" r="55" fill="#ecf8f1" />
        <ellipse cx="76" cy="102" rx="41" ry="5" fill="#d0ebdf" />
        <g strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M15 52h8m-4-4v8m106-25h10m-5-5v10M38 19l6 8m-15 0 8 6m98 40 7-5M65 5v6"
            stroke="#6ec69b"
            strokeWidth="3"
          />
          <path
            d="m46 60 9 33q1 4 6 4h37q5 0 6-5l7-32"
            fill="#a6e0c1"
            stroke="#409775"
            strokeWidth="3"
          />
          <path
            d="m41 56 9 34q1 4 5 4h38q4 0 5-4l8-34"
            fill="#d3f1e1"
            stroke="#409775"
            strokeWidth="3"
          />
          <path d="M60 68l3 14m11-14v14m14-14-3 14" stroke="#409775" strokeWidth="4" />
          <rect
            x="36"
            y="49"
            width="78"
            height="11"
            rx="5"
            fill="#84d5ad"
            stroke="#409775"
            strokeWidth="3"
          />
          <path d="m55 53 14-25m24 25L79 28" stroke="#307b5d" strokeWidth="6" />
        </g>
      </svg>
      <h3>Your cart is empty</h3>
      <p>
        Scan a barcode or add items
        <br />
        from the catalogue to get started.
      </p>
    </div>
  );
}

type ShopProps = CartActions & {
  store: Store;
  lines: Line[];
  demo: boolean;
  busy: boolean;
  switchStore: () => void;
  checkout: () => void;
  notify: (s: string) => void;
};

export default function Shop({
  store,
  lines,
  change,
  switchStore,
  checkout,
  notify,
  busy,
  demo,
}: ShopProps) {
  const [modal, setModal] = useState<'scan' | 'manual' | 'help' | 'cart' | 'clear'>();
  const [lastScan, setLastScan] = useState<string>();
  const latest = lines.find((line) => line.barcode === lastScan);
  const cartLines = latest ? [latest, ...lines.filter((line) => line !== latest)] : lines;
  const count = lines.reduce((n, p) => n + p.quantity, 0);
  const total = lines.reduce((n, p) => n + p.price * p.quantity, 0);
  const close = () => setModal(undefined);
  const scan = (value: string, equivalentEan?: string) => {
    close();
    const offerScan = value.startsWith('SC1:OFFER:');
    const qr = value.startsWith('SC1:');
    if (qr && value.split(':')[2] !== store.code)
      return notify('This QR belongs to another mart. Check your store.');
    const found =
      store.products.find((p) => p.barcode === value) ??
      store.products.find(
        (p) =>
          p.barcode === equivalentEan ||
          itemLabel(store.code, p.barcode) === value ||
          (p.offer && offerLabel(store.code, p.barcode, p.offer.code) === value),
      );
    if (offerScan && (!found?.offer || Date.parse(found.offer.expiresAt) <= Date.now()))
      return notify('Offer expired or unavailable in this mart.');
    if (!found)
      return notify('Barcode not found in ' + store.name + '. Check the pack or ask staff.');
    const existing = lines.find((p) => p.barcode === found.barcode);
    const offerCode = offerScan ? found.offer?.code : undefined;
    if (!change(found, offerScan && existing ? 0 : 1, offerCode)) return;
    setLastScan(found.barcode);
    if (window.matchMedia('(max-width: 860px)').matches) {
      notify('');
      setModal('cart');
    } else {
      notify(
        offerScan
          ? 'Offer applied · ' + money(found.offer!.price) + ' each'
          : found.name + ' added · ' + money(existing?.price ?? found.price),
      );
    }
  };
  const cart = (
    <div className="cartBody">
      <div className="between cartHead">
        <h2 className="row">
          <ShoppingCart size={23} />
          Your cart <span>{count}</span>
        </h2>
        {!!count && (
          <button className="icon" aria-label="Clear cart" onClick={() => setModal('clear')}>
            <Trash2 size={18} />
          </button>
        )}
      </div>
      {!count ? (
        <EmptyCart />
      ) : (
        <div className="lines" key={lastScan}>
          {cartLines.map((p) => (
            <div key={p.barcode} className="line">
              <Photo item={p} />
              <div>
                {p === latest && (
                  <span className="row lastScan">
                    <CheckCircle2 size={15} />
                    Last scanned
                  </span>
                )}
                <strong>{p.name}</strong>
                {p.offerCode && (
                  <small className="offerNote">
                    Offer {p.offerCode} · Save {money((p.regularPrice! - p.price) * p.quantity)}
                  </small>
                )}
                <small>
                  {p.pack} · {money(p.price)} each
                </small>
                <div className="between">
                  <Quantity item={p} quantity={p.quantity} change={change} />
                  <b>{money(p.price * p.quantity)}</b>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="cartFoot">
        <div className="between">
          <span>Subtotal</span>
          <span>{money(total)}</span>
        </div>
        <div className="between total">
          <strong>Total</strong>
          <strong>{money(total)}</strong>
        </div>
        {!!count && (
          <button className="subtle full scanNext" disabled={busy} onClick={() => setModal('scan')}>
            <ScanBarcode size={21} />
            Scan next item
          </button>
        )}
        <button
          className="primary full"
          disabled={!count || busy}
          onClick={() => {
            close();
            checkout();
          }}
        >
          {busy ? 'Checking basket…' : 'Proceed to pay'}
          <ArrowRight size={19} />
        </button>
        <small className="row">
          <LockKeyhole size={14} />
          {demo ? 'Demo checkout via UPI' : 'Secure checkout via UPI'}
        </small>
      </div>
    </div>
  );
  return (
    <main className="wrap shop">
      <div className="between location">
        <button
          className="row storeBtn"
          onClick={switchStore}
          aria-label={'Change store, currently ' + store.name}
        >
          <span className="storeIcon">
            <StoreIcon size={24} />
          </span>
          <span>
            <strong className="row">
              {store.name}
              <ChevronDown size={18} />
            </strong>
            <small className="row">
              <MapPin size={14} />
              {store.address}
            </small>
          </span>
        </button>
        <button className="row help" onClick={() => setModal('help')}>
          <CircleHelp size={18} />
          How it works
        </button>
      </div>
      <div className="workspace">
        <div className="shopping">
          <section className="hero">
            <div className="rings"></div>
            <img src="/groceries.webp" alt="" fetchPriority="high" />
            <svg
              aria-hidden="true"
              className="rays"
              width="54"
              height="55"
              fill="none"
              viewBox="0 0 54 55"
            >
              <path
                d="M32 32 16 14M42 26 39 6M24 43 4 37"
                stroke="#d5fc84"
                strokeWidth="4"
                strokeLinecap="round"
              />
            </svg>
            <div className="copy">
              <h1>
                Scan. Pay. <em>Go.</em>
              </h1>
              <p>Scan product barcodes, item QRs or offers.</p>
              <div className="row">
                <button className="scan" disabled={busy} onClick={() => setModal('scan')}>
                  <ScanBarcode size={23} />
                  Scan item
                </button>
                <button className="manual" disabled={busy} onClick={() => setModal('manual')}>
                  <Barcode size={21} />
                  Enter barcode
                </button>
              </div>
            </div>
          </section>
          <Catalogue store={store} change={change} lines={lines} />
        </div>
        <aside className="panel desktopCart">{cart}</aside>
      </div>
      <button className="mobileCart primary between" onClick={() => setModal('cart')}>
        <span className="row">
          <ShoppingCart size={20} />
          View cart ({count})
        </span>
        <span className="row">
          {money(total)}
          <ArrowRight size={18} />
        </span>
      </button>
      {modal === 'cart' && (
        <Modal title="Basket review" onClose={close}>
          {cart}
        </Modal>
      )}
      {modal === 'clear' && (
        <Modal title="Clear cart?" onClose={close}>
          <p>This removes all items in the current cart.</p>
          <button
            className="primary"
            onClick={() => {
              lines.forEach((p) => change(p, -p.quantity));
              close();
            }}
          >
            Clear all items
          </button>
        </Modal>
      )}
      {(modal === 'scan' || modal === 'manual') && (
        <Scanner
          product
          manual={modal === 'manual'}
          title={modal === 'manual' ? 'Enter barcode' : 'Scan item'}
          onClose={close}
          onCode={scan}
        >
          {demo && store.products[0] && (
            <button className="sample" onClick={() => scan(store.products[0].barcode)}>
              Try demo barcode · {store.products[0].barcode}
            </button>
          )}
        </Scanner>
      )}
      {modal === 'help' && (
        <Modal title="How it works" onClose={close}>
          <ol className="steps">
            <li>
              Use the store menu to scan the entrance QR.{' '}
              {demo
                ? 'In demo mode you can choose a sample store.'
                : 'Allow location access inside the store.'}
            </li>
            <li>
              Scan one pack at a time. An offer QR discounts that product in your cart or adds the
              first pack. Check the item and quantity in your cart, then tap
              <strong> Scan next item</strong> for another pack. You can also type a barcode or
              choose from the catalogue.
            </li>
            <li>
              Proceed to pay and confirm the total.{' '}
              {demo
                ? 'Simulate a UPI payment without transferring money.'
                : 'Approve the payment in your UPI app.'}
            </li>
            <li>
              Show the bill QR and your items to staff at the exit. Retrieve bills in this browser
              under My bills.
            </li>
          </ol>
          <button className="primary" onClick={() => setModal('scan')}>
            <ScanLine size={18} />
            Scan item
          </button>
        </Modal>
      )}
    </main>
  );
}
