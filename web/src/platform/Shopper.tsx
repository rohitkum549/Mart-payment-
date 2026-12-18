import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Barcode,
  CheckCircle2,
  ChevronRight,
  LocateFixed,
  LogOut,
  MapPin,
  Minus,
  Package,
  Plus,
  QrCode,
  ReceiptText,
  RefreshCw,
  ScanBarcode,
  Search,
  ShoppingBasket,
  Store,
  Trash2,
} from 'lucide-react';
import {
  api,
  ApiError,
  type Cart,
  type Mart,
  type Order,
  type Product,
  type User,
  type Visit,
} from '../../../shared/platform';
import Checkout, { Bills } from '../Checkout';
import Scanner from '../Scanner';
import { money, position } from '../shared';
import './shopper-store.css';
import PhoneCheck, { PhoneCheckLink } from './PhoneCheck';

type ShopperProps = { user: User; demo: boolean; onLogout: () => void };
type ScannerMode = 'entrance' | 'scan' | 'manual';
const path = (id: string) => '/orders/' + encodeURIComponent(id);
const readOrder = (id: string) => api<Order>(path(id));

// Persist cart and bills only on the server. The current view is disposable on account changes.
export default function Shopper({ user, demo, onLogout }: ShopperProps) {
  const [page, setPage] = useState(location.hash);
  const [marts, setMarts] = useState<Mart[]>();
  const [visit, setVisit] = useState<Visit>();
  const [bills, setBills] = useState<Order[]>();
  const [order, setOrder] = useState<Order>();
  const [scanner, setScanner] = useState<ScannerMode>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [lastScan, setLastScan] = useState('');
  const [stale, setStale] = useState(false);
  const request = useRef('');
  const inBills = page === '#bills' || page.startsWith('#bill/');
  const busy = Boolean(status);

  useEffect(() => {
    const move = () => {
      setPage(location.hash);
      setError('');
      setScanner(undefined);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', move);
    return () => window.removeEventListener('hashchange', move);
  }, []);
  useEffect(() => {
    if (!inBills) return;
    let current = true;
    if (page === '#bills') {
      setBills(undefined);
      api<Order[]>('/orders')
        .then((data) => {
          if (current) setBills(data);
        })
        .catch((err) => {
          if (current) setError(err.message);
        });
    } else {
      const id = page.slice(6);
      setOrder(undefined);
      readOrder(id)
        .then((data) => {
          if (current) setOrder(data);
        })
        .catch((err) => {
          if (current) setError(err.message);
        });
    }
    return () => {
      current = false;
    };
  }, [page, inBills]);

  async function run(message: string, task: () => Promise<void>) {
    if (busy) return;
    setStatus(message);
    setError('');
    try {
      await task();
    } catch (err) {
      if (visit && err instanceof ApiError && err.status === 409) setStale(true);
      setError((err as Error).message);
    } finally {
      setStatus('');
    }
  }

  function discover() {
    void run('Finding nearby marts…', async () => {
      setMarts(await api<Mart[]>('/nearby', 'POST', { position: await position(true) }));
    });
  }
  function enter(code: string) {
    void run('Checking your location…', async () => {
      const next = await api<Visit>('/visit', 'POST', { code, position: await position(true) });
      setLastScan('');
      setStale(false);
      request.current = '';
      setVisit(next);
      window.scrollTo(0, 0);
    });
  }
  function change(input: { scan: string } | { barcode: string; quantity: number }) {
    if (!visit) return;
    void run('Updating cart…', async () => {
      const cart = await api<Cart>('/cart', 'PUT', {
        code: visit.mart.code,
        position: await position(true),
        version: visit.cart.version,
        ...input,
      });
      request.current = '';
      setVisit({ ...visit, cart });
      setLastScan('scan' in input ? input.scan.split(':')[3] || input.scan : '');
      if ('scan' in input) window.scrollTo(0, 0);
    });
  }
  function scan(value: string, equivalentEan?: string) {
    setScanner(undefined);
    if (scanner === 'entrance') return enter(value);
    // A UPC-A read can represent an EAN-13 with a leading zero. Prefer an exact match.
    const useEan =
      equivalentEan &&
      !visit?.products.some((p) => p.barcode === value) &&
      visit?.products.some((p) => p.barcode === equivalentEan);
    change({ scan: useEan ? equivalentEan : value });
  }
  function checkout() {
    if (!visit) return;
    void run('Checking prices and stock…', async () => {
      // Keep this ID on transport failure so a retry can recover the same checkout.
      request.current ||= crypto.randomUUID();
      const result = await api<Order>('/orders', 'POST', {
        code: visit.mart.code,
        version: visit.cart.version,
        total: visit.cart.total,
        requestId: request.current,
        position: await position(true),
      });
      setVisit(undefined);
      location.hash = 'bill/' + result.id;
    });
  }

  const viewed = order && page === '#bill/' + order.id ? order : undefined;
  return (
    <div className="shopper shopping">
      <header>
        <div className="between site-width">
          <a className="brand" href="#shop">
            <img src="/mark.svg" alt="" width="34" />
            SwiftCart
          </a>
          {demo && <span className="demo-tag">Demo</span>}
          <nav className="row">
            <a href={inBills ? '#shop' : '#bills'}>
              {inBills ? (
                <>
                  <ShoppingBasket size={19} />
                  Shop
                </>
              ) : (
                <>
                  <ReceiptText size={19} />
                  My bills
                </>
              )}
            </a>
            <button aria-label="Sign out" title={'Sign out of ' + user.email} onClick={onLogout}>
              <LogOut size={18} />
              <span>Sign out</span>
            </button>
          </nav>
        </div>
      </header>

      {error && (
        <div className="site-width notice-bar">
          <div className="alert between" role="alert">
            {error}
            <button className="text" onClick={() => setError('')}>
              Dismiss
            </button>
          </div>
        </div>
      )}
      {status && (
        <div className="busy" role="status">
          {status}
        </div>
      )}
      {page === '#device' ? (
        <PhoneCheck initialMarts={marts} current={visit?.mart} />
      ) : inBills ? (
        page === '#bills' && bills ? (
          <Bills orders={bills} signedInOnly />
        ) : viewed ? (
          <Checkout
            key={viewed.id}
            order={viewed}
            requireLocation
            update={(latest) => setOrder({ ...viewed, ...latest })}
            client={{
              readOrder,
              simulate: (id, position) => api<Order>(path(id) + '/simulate', 'POST', { position }),
              action: (id, action, reason) =>
                api<{ status: string }>(path(id) + '/action', 'POST', { action, reason }),
              checkout: ({ code, requestId, position }) =>
                api<Order>('/orders', 'POST', {
                  code,
                  requestId,
                  position,
                  version: viewed.cartVersion,
                  total: viewed.total,
                }),
            }}
          />
        ) : (
          <div className="narrow">
            {error ? (
              <button className="secondary" onClick={() => location.reload()}>
                Retry
              </button>
            ) : (
              <p role="status">Loading bills…</p>
            )}
          </div>
        )
      ) : visit ? (
        <Storefront
          key={visit.mart.code}
          visit={visit}
          busy={busy}
          stale={stale}
          lastScan={lastScan}
          refresh={() => enter(visit.mart.code)}
          leave={() => {
            setVisit(undefined);
            setError('');
          }}
          scan={setScanner}
          change={change}
          checkout={checkout}
        />
      ) : (
        <Nearby
          marts={marts}
          busy={busy}
          discover={discover}
          enter={enter}
          scan={() => setScanner('entrance')}
        />
      )}
      {scanner && (
        <Scanner
          title={
            scanner === 'entrance'
              ? 'Scan mart QR'
              : scanner === 'manual'
                ? 'Enter barcode'
                : 'Scan item'
          }
          manual={scanner === 'manual'}
          product={scanner !== 'entrance'}
          onClose={() => setScanner(undefined)}
          onCode={scan}
        />
      )}
    </div>
  );
}

type NearbyProps = {
  marts?: Mart[];
  busy: boolean;
  discover: () => void;
  enter: (code: string) => void;
  scan: () => void;
};
function Nearby({ marts, busy, discover, enter, scan }: NearbyProps) {
  return (
    <main className="site-width discovery">
      <section className="locate">
        <div>
          <h1>Find your mart</h1>
          <p>
            Share your location to see marts within 5 km. Choose the one you’re inside to start
            scanning.
          </p>
          <div className="row">
            <button className="primary" disabled={busy} onClick={discover}>
              <LocateFixed size={20} />
              {marts ? 'Refresh location' : 'Find nearby marts'}
            </button>
            <button className="text" disabled={busy} onClick={scan}>
              <QrCode size={19} />
              Scan mart QR
            </button>
          </div>
        </div>
        <div className="map-art" aria-hidden="true">
          <span />
          <span />
          <span />
          <MapPin size={84} strokeWidth={1.5} />
        </div>
      </section>
      <PhoneCheckLink />
      {marts ? (
        <section>
          <div className="between section-title">
            <h2>Nearby marts</h2>
            <small>Nearest first</small>
          </div>
          {!marts.length && (
            <p>No participating marts nearby. Try scanning the entrance QR inside a store.</p>
          )}
          <div className="mart-list">
            {marts.map((mart) => (
              <button
                className="panel mart"
                disabled={busy}
                key={mart.code}
                onClick={() => enter(mart.code)}
              >
                <span className="store-icon">
                  <Store size={24} />
                </span>
                <span>
                  <strong>{mart.name}</strong>
                  <small>{mart.address}</small>
                  {mart.distance != null && (
                    <span className="distance">
                      {mart.distance < 1000
                        ? Math.round(mart.distance) + ' m'
                        : (mart.distance / 1000).toFixed(1) + ' km'}{' '}
                      away
                    </span>
                  )}
                </span>
                <ChevronRight size={20} />
              </button>
            ))}
          </div>
        </section>
      ) : (
        <section>
          <h2 className="section-title">How it works</h2>
          <div className="steps">
            <article>
              <Store />
              <h3>Choose your mart</h3>
              <p>Allow precise location so we can check you’re inside.</p>
            </article>
            <article>
              <ScanBarcode />
              <h3>Scan your items</h3>
              <p>Point your camera at each pack or its offer QR to add it to your cart.</p>
            </article>
            <article>
              <ReceiptText />
              <h3>Pay and show your bill</h3>
              <p>Confirm your total, pay with UPI and show your QR at the exit.</p>
            </article>
          </div>
        </section>
      )}
    </main>
  );
}

function Photo({ item }: { item: Product }) {
  const id = item.image;
  if (id == null)
    return (
      <span className="pack">
        <Package size={30} />
      </span>
    );
  return (
    <span
      className="pack"
      style={{
        backgroundImage: 'url(/products.webp)',
        backgroundPosition: (id % 3) * 50 + '% ' + Math.floor(id / 3) * 50 + '%',
      }}
    />
  );
}

type StoreProps = {
  visit: Visit;
  busy: boolean;
  stale: boolean;
  lastScan: string;
  refresh: () => void;
  leave: () => void;
  scan: (mode: ScannerMode) => void;
  change: (input: { scan: string } | { barcode: string; quantity: number }) => void;
  checkout: () => void;
};

function Storefront({
  visit,
  busy,
  stale,
  lastScan,
  refresh,
  leave,
  scan,
  change,
  checkout,
}: StoreProps) {
  const [query, setQuery] = useState('');
  const { mart, products, cart } = visit;
  const count = cart.items.reduce((n, item) => n + item.quantity, 0);
  const latest = cart.items.find((item) => item.barcode === lastScan);
  const lines = latest ? [latest, ...cart.items.filter((p) => p !== latest)] : cart.items;
  const available = products.filter(
    (p) =>
      p.active &&
      [p.name, p.barcode, p.category].join(' ').toLowerCase().includes(query.toLowerCase().trim()),
  );
  const invalid = lines.some((item) => !item.active || item.quantity > (item.stock ?? 99));
  return (
    <main className="site-width store">
      <div className="between store-title">
        <div className="row">
          <span className="store-icon">
            <Store size={24} />
          </span>
          <div>
            <h1>{mart.name}</h1>
            <small>{mart.address}</small>
          </div>
        </div>
        <button className="text" onClick={leave} disabled={busy}>
          Change mart
          <ArrowUpRight size={17} />
        </button>
      </div>
      <div className="workspace">
        <section className="scan-hero">
          <h2>Scan your items</h2>
          <p>Scan each pack once. Use its offer QR to apply a discount.</p>
          <div className="row">
            <button className="primary" disabled={busy || stale} onClick={() => scan('scan')}>
              <ScanBarcode size={22} />
              Scan item
            </button>
            <button className="text" disabled={busy || stale} onClick={() => scan('manual')}>
              <Barcode size={20} />
              Enter barcode
            </button>
          </div>
          <PhoneCheckLink />
          <img src="/groceries.webp" alt="" />
        </section>
        <section className="panel cart">
          <div className="between">
            <h2 className="row">
              <ShoppingBasket size={22} />
              Your cart <span>{count}</span>
            </h2>
            <button aria-label="Refresh cart" className="icon" onClick={refresh} disabled={busy}>
              <RefreshCw size={17} />
            </button>
          </div>
          {!count && (
            <p className="empty-cart">
              Scanned items will appear here. Your cart is saved for this mart.
            </p>
          )}
          {stale && (
            <button className="secondary" onClick={refresh} disabled={busy}>
              Refresh cart to review changes
            </button>
          )}
          {invalid && (
            <p className="alert">Reduce quantities or remove unavailable items before checkout.</p>
          )}
          <div className="lines" aria-live="polite">
            {lines.map((p) => (
              <article key={p.barcode}>
                <Photo item={p} />
                <div>
                  {p === latest && (
                    <span className="row added">
                      <CheckCircle2 size={15} />
                      Last scanned
                    </span>
                  )}
                  <strong>{p.name}</strong>
                  <small>
                    {p.pack} · {money(p.price)} each
                  </small>
                  {p.offerCode && <small className="offerNote">Offer {p.offerCode} applied</small>}
                  {(!p.active || p.quantity > (p.stock ?? 99)) && (
                    <small className="stock">{!p.active ? 'Unavailable' : p.stock + ' left'}</small>
                  )}
                  <div className="between">
                    <div className="quantity">
                      <button
                        aria-label={'Decrease ' + p.name}
                        disabled={busy || stale}
                        onClick={() => change({ barcode: p.barcode, quantity: p.quantity - 1 })}
                      >
                        {p.quantity > 1 ? <Minus size={16} /> : <Trash2 size={15} />}
                      </button>
                      {p.quantity}
                      <button
                        aria-label={'Increase ' + p.name}
                        disabled={
                          busy || stale || !p.active || p.quantity >= Math.min(p.stock ?? 99, 99)
                        }
                        onClick={() => change({ barcode: p.barcode, quantity: p.quantity + 1 })}
                      >
                        <Plus size={16} />
                      </button>
                    </div>
                    <b>{money(p.price * p.quantity)}</b>
                  </div>
                </div>
              </article>
            ))}
          </div>
          {count > 0 && (
            <>
              <div className="between total">
                <strong>Total</strong>
                <strong>{money(cart.total)}</strong>
              </div>
              <button className="primary" disabled={busy || invalid || stale} onClick={checkout}>
                Checkout <ArrowRight size={19} />
              </button>
              <button className="secondary" disabled={busy || stale} onClick={() => scan('scan')}>
                <ScanBarcode size={20} />
                Scan next item
              </button>
            </>
          )}
        </section>
        <section className="catalogue">
          <div className="between section-title">
            <h2>Store catalogue</h2>
            <span className="field">
              <Search size={18} />
              <input
                type="search"
                aria-label="Search products"
                placeholder="Search products"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </span>
          </div>
          <div className="shelf">
            {available.map((p) => (
              <article className="panel" key={p.barcode}>
                <Photo item={p} />
                <strong>{p.name}</strong>
                <small>
                  {p.pack} · {p.stock === 0 ? 'Sold out' : p.category}
                </small>
                <div className="between">
                  <b>{money(p.price)}</b>
                  <button
                    aria-label={'Add ' + p.name}
                    className="icon"
                    disabled={busy || stale || p.stock === 0}
                    onClick={() => change({ scan: p.barcode })}
                  >
                    <Plus size={20} />
                  </button>
                </div>
              </article>
            ))}
          </div>
          {!available.length && <p>No matching products.</p>}
        </section>
      </div>
    </main>
  );
}
