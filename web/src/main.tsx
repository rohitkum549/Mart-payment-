import { inside } from '../../shared/radius.js';
import { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowUpRight,
  BadgeInfo,
  FlaskConical,
  ReceiptText,
  CircleUserRound,
  ShoppingBag,
  X,
} from 'lucide-react';
import '@fontsource-variable/dm-sans/index.css';
import './style.css';
import Shop from './Shop';
import { position } from './shared';
import Scanner, { Modal } from './Scanner';
import { Directory, ShopperAccount } from './Directory';
import Checkout, { Bills } from './Checkout';
import {
  swiftcart,
  ApiError,
  type Session,
  type Visit,
  type Order,
  type Product,
  type Line,
} from '../../shared/client';

const DeviceCheck = lazy(() => import('./DeviceCheck'));
const Staff = import.meta.env.MODE === 'shop' ? null : lazy(() => import('./Staff'));

function currentPage() {
  const page = location.hash.slice(1);
  if (page === 'staff' && Staff) return page;
  if (page === 'device' || page === 'bills' || page.startsWith('bill/')) return page;
  return 'shop';
}

type Cart = {
  offers: Record<string, string>;
  code: string;
  quantities: Record<string, number>;
  requestId: string;
};
function newCart(
  code: string,
  quantities: Cart['quantities'] = {},
  offers: Cart['offers'] = {},
): Cart {
  // randomUUID requires a secure origin. Keep manual demo entry usable over local HTTP.
  const requestId =
    crypto.randomUUID?.() ??
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (letter) => {
      const n = crypto.getRandomValues(new Uint8Array(1))[0];
      return (letter === 'x' ? n & 15 : (n & 3) | 8).toString(16);
    });
  return { code, quantities, requestId, offers };
}
function loadCart(): Cart {
  try {
    const stored = JSON.parse(localStorage.getItem('swiftcart') || 'null');
    if (stored?.requestId && stored.quantities && stored.code)
      return { ...stored, offers: stored.offers ?? {} };
  } catch {
    /* Ignore invalid client state. */
  }
  return newCart('');
}

function Header({
  page,
  demo,
  shopper,
  open,
}: {
  page: string;
  demo: boolean;
  shopper: string | null;
  open: () => void;
}) {
  return (
    <header>
      <div className="wrap row">
        <a href="#shop" className="brand row">
          <img src="/mark.svg" width="42" height="39" alt="" />
          SwiftCart
        </a>
        <nav className="row">
          <a href="#shop" className="row" aria-current={page === 'shop' ? 'page' : undefined}>
            <ShoppingBag />
            Shop
          </a>
          <a
            href="#bills"
            className="row"
            aria-current={page.startsWith('bill') ? 'page' : undefined}
          >
            <ReceiptText />
            My bills
          </a>
        </nav>
        <div className="row tools">
          {demo && (
            <span className="row demo">
              <FlaskConical size={15} />
              Demo<span> mode</span>
            </span>
          )}
          {page !== 'staff' && (
            <button
              className="accountButton"
              aria-label={shopper ? 'My account' : 'Shopper sign in'}
              onClick={open}
            >
              <CircleUserRound size={21} />
              <span>{shopper || 'Sign in'}</span>
            </button>
          )}
          {Staff && (
            <a
              className="row staffLink"
              href="#staff"
              aria-current={page === 'staff' ? 'page' : undefined}
            >
              Staff<span> portal</span>
              <ArrowUpRight size={17} />
            </a>
          )}
        </div>
      </div>
    </header>
  );
}

function App() {
  const [page, setPage] = useState(currentPage);
  const [session, setSession] = useState<Session>();
  const [cart, setCart] = useState(loadCart);
  const [visit, setVisit] = useState<Visit>();
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [account, setAccount] = useState(false);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');

  async function refresh() {
    const data = await swiftcart.session();
    setSession(data);
    setCart((c) =>
      data.orders.some((o) => o.requestId === c.requestId && o.status !== 'pending')
        ? newCart(c.code)
        : c,
    );
  }
  useEffect(() => {
    const navigate = () => {
      setPage(currentPage());
      setNotice('');
      setChoosing(false);
      setScanning(false);
      setAccount(false);
      window.scrollTo(0, 0);
      void refresh().catch((e) => setNotice(e.message));
    };
    // Another tab may have changed the shopper behind our HTTP-only cookie.
    const reset = (event: StorageEvent) => {
      if (event.key === 'swiftcart-session') window.location.reload();
    };
    window.addEventListener('storage', reset);
    window.addEventListener('hashchange', navigate);
    void refresh().catch((e) => setFailure(e.message));
    return () => {
      window.removeEventListener('storage', reset);
      window.removeEventListener('hashchange', navigate);
    };
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem('swiftcart', JSON.stringify(cart));
    } catch {
      setNotice('Browser storage is disabled. This cart will not survive a reload.');
    }
  }, [cart]);
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(''), 5500);
    return () => clearTimeout(id);
  }, [notice]);
  useEffect(() => {
    if (session && !session.requireLocation && !visit && cart.code && page === 'shop')
      void enter(cart.code);
  }, [session?.requireLocation, page]);

  useEffect(() => {
    if (!visit) return;
    const timer = window.setTimeout(
      () => {
        setVisit(undefined);
        setNotice('Store access expired. Join the store again to continue.');
      },
      Math.max(0, Date.parse(visit.expiresAt) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [visit]);

  // During shopping only, stop displaying the shelf if the browser reports
  // the shopper has left. These samples stay on the device.
  useEffect(() => {
    if (busy || !visit || !session?.requireLocation || page !== 'shop') return;
    let active = true;
    function leave() {
      if (!active) return;
      setVisit(undefined);
      setNotice('Location outside the store or uncertain. Rejoin inside the store to continue.');
    }
    const id = navigator.geolocation.watchPosition(
      ({ coords }) => {
        if (!inside(visit.boundary, coords)) leave();
      },
      leave,
      { enableHighAccuracy: true, maximumAge: 0 },
    );
    return () => {
      active = false;
      navigator.geolocation.clearWatch(id);
    };
  }, [visit, session?.requireLocation, page, busy]);

  if (!session)
    return (
      <main className="narrow empty">
        {failure ? (
          <>
            <p role="alert">{failure}</p>
            <button className="primary" onClick={() => location.reload()}>
              Retry
            </button>
          </>
        ) : (
          'Opening SwiftCart…'
        )}
      </main>
    );

  const store = visit?.store;
  const lines: Line[] = (store?.products || []).flatMap((p) => {
    const quantity = cart.quantities[p.barcode];
    if (!quantity) return [];
    const offer = p.offer && cart.offers[p.barcode] === p.offer.code ? p.offer : null;
    return [
      {
        ...p,
        quantity,
        ...(offer ? { offerCode: offer.code, regularPrice: p.price, price: offer.price } : {}),
      },
    ];
  });
  async function enter(input: string, forceReview = false) {
    if (!session || busy) return;
    setChoosing(false);
    setScanning(false);
    const code = input.trim().toUpperCase();
    if (
      Object.keys(cart.quantities).length &&
      code !== cart.code &&
      !confirm('Changing stores clears the current cart. Continue?')
    )
      return;
    if (!forceReview) setNotice('');
    setBusy(true);
    try {
      const next = await swiftcart.enterStore(code, await position(session.requireLocation));
      setVisit(next);
      setCart((c) => {
        if (c.code !== code) return newCart(code);
        const quantities = Object.fromEntries(
          Object.entries(c.quantities).filter(([key]) =>
            next.store.products.some((p) => p.barcode === key),
          ),
        );
        const offers = Object.fromEntries(
          Object.entries(c.offers).filter(([key, value]) =>
            next.store.products.some(
              (p) =>
                p.barcode === key &&
                p.offer?.code === value &&
                Date.parse(p.offer.expiresAt) > Date.now(),
            ),
          ),
        );
        return forceReview ||
          Object.keys(offers).length !== Object.keys(c.offers).length ||
          Object.keys(quantities).length !== Object.keys(c.quantities).length
          ? newCart(code, quantities, offers)
          : c;
      });
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function change(item: Product, delta: number, offerCode?: string): boolean {
    if (busy) return false;
    const quantity = cart.quantities[item.barcode] || 0;
    if (
      delta > 0 &&
      quantity + delta <= 99 &&
      item.stock != null &&
      quantity + delta > item.stock
    ) {
      setNotice(
        item.stock === 0 ? 'Sold out at this mart.' : 'Only ' + item.stock + ' packs available.',
      );
      return false;
    }
    if (lines.length >= 100 && delta > 0 && !quantity) {
      setNotice('Maximum 100 different products per basket.');
      return false;
    }
    if (quantity + delta > 99) {
      setNotice('You already have 99 packs of ' + item.name + ' in your cart.');
      return false;
    }
    setCart((current) => {
      const quantities = { ...current.quantities };
      const next = (quantities[item.barcode] || 0) + delta;
      if (next > 99) return current;
      const offers = { ...current.offers };
      if (next < 1) {
        delete quantities[item.barcode];
        delete offers[item.barcode];
      } else {
        quantities[item.barcode] = next;
        if (offerCode) offers[item.barcode] = offerCode;
      }
      return newCart(current.code, quantities, offers);
    });
    return true;
  }

  function update(order: Order) {
    setSession((s) => s && { ...s, orders: [order, ...s.orders.filter((o) => o.id !== order.id)] });
    if (order.status !== 'pending')
      setCart((c) => (order.requestId === c.requestId ? newCart(c.code) : c));
  }

  async function checkout() {
    if (!session || !store || busy) return;
    setNotice('');
    setBusy(true);
    try {
      const order = await swiftcart.checkout({
        code: store.code,
        requestId: cart.requestId,
        position: await position(session.requireLocation, 5000),
        items: lines,
      });
      update(order);
      location.hash = 'bill/' + order.id;
    } catch (e) {
      setNotice((e as Error).message);
      if (e instanceof ApiError && e.status === 409) await enter(store.code, true);
      if (e instanceof ApiError && e.status === 403) setVisit(undefined);
    } finally {
      setBusy(false);
    }
  }

  const directory = (
    <Directory
      session={session}
      enter={enter}
      busy={busy}
      previous={store ? undefined : cart.code}
      account={() => {
        setChoosing(false);
        setAccount(true);
      }}
      scan={() => {
        setChoosing(false);
        setScanning(true);
      }}
    />
  );
  const order = session.orders.find((o) => page === 'bill/' + o.id);
  return (
    <>
      <Header
        page={page}
        demo={session.demo}
        shopper={session.shopper}
        open={() => setAccount(true)}
      />
      {page === 'staff' && Staff ? (
        <Suspense fallback={<main className="narrow empty">Opening staff portal…</main>}>
          <Staff session={session} refresh={refresh} />
        </Suspense>
      ) : page === 'device' ? (
        <Suspense fallback={<main className="narrow">Opening phone checks…</main>}>
          <DeviceCheck session={session} />
        </Suspense>
      ) : order ? (
        <Checkout
          key={order.id}
          order={order}
          requireLocation={session.requireLocation}
          update={update}
        />
      ) : page.startsWith('bill') ? (
        <Bills orders={session.orders} />
      ) : store ? (
        <Shop
          key={visit.expiresAt}
          store={store}
          lines={lines}
          busy={busy}
          demo={session.demo}
          switchStore={() => setChoosing(true)}
          checkout={checkout}
          change={change}
          notify={setNotice}
        />
      ) : (
        <main className="martStart">{directory}</main>
      )}
      {choosing && (
        <Modal title="Change store" onClose={() => setChoosing(false)}>
          {directory}
        </Modal>
      )}
      {scanning && (
        <Scanner
          title="Scan store QR"
          onClose={() => setScanning(false)}
          onCode={(value) => enter(value)}
        />
      )}
      {account && (
        <ShopperAccount
          session={session}
          close={() => setAccount(false)}
          done={() => {
            try {
              localStorage.removeItem('swiftcart');
              localStorage.setItem('swiftcart-session', String(Date.now()));
            } catch {
              /* No persisted cart. */
            }
            window.history.replaceState(null, '', '#shop');
            window.location.reload();
          }}
        />
      )}
      {notice && (
        <div role="status" className="toast row">
          <BadgeInfo size={20} />
          {notice}
          <button className="icon" aria-label="Dismiss" onClick={() => setNotice('')}>
            <X size={18} />
          </button>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
