import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  BadgeCheck,
  CheckCircle2,
  CircleAlert,
  ClipboardCheck,
  LockKeyhole,
  LogOut,
  Pencil,
  Plus,
  Printer,
  QrCode,
  ScanLine,
  Search,
  Store as StoreIcon,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { money } from './shared';
import {
  swiftcart,
  type Order,
  type Product,
  type Session,
  type Settlement,
  type Store,
} from '../../shared/client';
import Scanner from './Scanner';
import './staff.css';
import { Applications, Platform, Management } from './Operations';
import { itemLabel, offerLabel } from '../../shared/labels.js';

type StaffProps = { session: Session; refresh: () => Promise<void> };

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Please check your connection and retry.';
}

function Warning({ text }: { text: string }) {
  return (
    text && (
      <p className="st-alert" role="alert">
        <CircleAlert size={18} />
        {text}
      </p>
    )
  );
}

function Login({ session, refresh }: StaffProps) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [applying, setApplying] = useState(false);
  if (applying) return <Applications close={() => setApplying(false)} />;
  async function login(username: string, password: string, platform = false) {
    setBusy(true);
    setError('');
    try {
      await swiftcart.login(username.trim(), password, platform);
      await refresh();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void login(String(data.get('username')), String(data.get('password')), data.has('platform'));
  }

  return (
    <section className="st-login st-card">
      <form className="st-stack" onSubmit={submit}>
        <div className="st-icon">
          <LockKeyhole />
        </div>
        <h1>Staff sign in</h1>
        <p>Use your branch or platform credentials.</p>
        <label>
          Username
          <input required name="username" autoComplete="username" />
        </label>
        <label>
          Password
          <input required name="password" type="password" autoComplete="current-password" />
        </label>
        <label className="st-check">
          <input name="platform" type="checkbox" />
          Platform operator
        </label>
        <Warning text={error} />
        <button className="st-btn" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <button type="button" className="st-btn st-light" onClick={() => setApplying(true)}>
          Register a mart or track application
        </button>
      </form>
      {session.demo && (
        <aside>
          <h2>Try the demo</h2>
          <p>
            Choose a store and role to sign in instantly. Admins manage products. Exit staff check
            bills.
          </p>
          {['FRESH', 'DAILY'].map((code, index) => (
            <div className="st-demo" key={code}>
              <strong>
                <StoreIcon size={17} />
                {index ? 'Daily Mart' : 'FreshMart'} · {code}
              </strong>
              {(['admin', 'exit'] as const).map((role) => (
                <button
                  key={role}
                  className="st-btn st-light"
                  disabled={busy}
                  aria-label={code + ' ' + role}
                  onClick={() => login(role + (index ? '2' : ''), 'swiftcart')}
                >
                  {role === 'admin' ? 'Admin' : 'Exit staff'}
                </button>
              ))}
            </div>
          ))}
          <button
            className="st-btn st-light"
            disabled={busy}
            onClick={() => login('operator', 'swiftcart', true)}
          >
            Platform dashboard
          </button>
        </aside>
      )}
    </section>
  );
}

function StoreSign({
  store,
  demo,
  barcode,
  clear,
}: {
  store: Store;
  demo: boolean;
  barcode?: string;
  clear: () => void;
}) {
  const p = store.products.find((p) => p.active && p.barcode === barcode);
  const sign = useRef<HTMLElement>(null);
  useEffect(() => {
    if (p) sign.current?.scrollIntoView({ block: 'nearest' });
  }, [p]);
  if (p)
    return (
      <aside ref={sign} className="st-card st-sign st-label">
        <span className="st-badge">
          <QrCode size={17} />
          {store.name}
        </span>
        <h2>{p.name}</h2>
        <div>
          {p.pack} · {money(p.price)}
        </div>
        <QRCodeSVG
          title={'Item QR for ' + p.name}
          value={itemLabel(store.code, p.barcode)}
          size={194}
          level="M"
          marginSize={4}
        />
        <div>Scan to add one pack</div>
        {p.offer && Date.parse(p.offer.expiresAt) > Date.now() && (
          <>
            <h3>Offer · {money(p.offer.price)}</h3>
            <QRCodeSVG
              title={'Offer QR for ' + p.name}
              value={offerLabel(store.code, p.barcode, p.offer.code)}
              size={194}
              level="M"
              marginSize={4}
            />
            <div>
              Apply {p.offer.code} · Until{' '}
              {new Date(p.offer.expiresAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}{' '}
              IST
            </div>
          </>
        )}
        <button className="st-btn" onClick={() => window.print()}>
          <Printer size={17} />
          Print shelf label
        </button>
        <button className="st-btn st-light" onClick={clear}>
          Show entrance QR
        </button>
      </aside>
    );
  return (
    <aside className="st-card st-sign">
      <span className="st-badge">
        <QrCode size={17} />
        {demo ? 'Demo entrance' : 'Store entrance'}
      </span>
      <h2>{store.name}</h2>
      <p>{store.address}</p>
      <QRCodeSVG
        title={'Entrance for ' + store.name}
        value={store.code}
        size={208}
        level="M"
        marginSize={4}
      />
      <p>Scan in SwiftCart or enter this store code</p>
      <strong>{store.code}</strong>
      <button className="st-btn st-light" onClick={() => window.print()}>
        <Printer size={17} />
        Print sign
      </button>
    </aside>
  );
}

type EditorProps = {
  product: Product | null;
  products: Product[];
  close: () => void;
  saved: (name: string) => Promise<void>;
};

function Editor({ product, products, close, saved }: EditorProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [hasOffer, setHasOffer] = useState(!!product?.offer);
  const [barcode, setBarcode] = useState(product?.barcode ?? '');
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key)).trim();
    if (!product && products.some((p) => p.barcode === barcode)) {
      setError('This barcode already exists. Edit its product in the catalogue.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload: Product = {
        ...product,
        barcode,
        name: text('name'),
        pack: text('pack'),
        category: text('category'),
        price: Math.round(Number(text('price')) * 100),
        active: data.has('active'),
        offer: hasOffer
          ? {
              code: text('offerCode').toUpperCase(),
              price: Math.round(Number(text('offerPrice')) * 100),
              expiresAt: new Date(text('expires') + '+05:30').toISOString(),
            }
          : null,
      };
      await swiftcart.setProduct(payload);
      await saved(payload.name);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      className="st-dialog st-card"
      ref={dialog}
      aria-labelledby="st-editor"
      onCancel={(event) => (busy ? event.preventDefault() : close())}
    >
      <form className="st-stack" onSubmit={submit}>
        <div className="st-heading">
          <h2 id="st-editor">{product ? 'Edit product' : 'Add product'}</h2>
          <button
            type="button"
            className="st-plain"
            aria-label="Close"
            disabled={busy}
            onClick={close}
          >
            <X />
          </button>
        </div>
        <div className="st-barcode">
          <label>
            Barcode
            <input
              required
              name="barcode"
              inputMode="numeric"
              pattern="[0-9]{4,18}"
              maxLength={18}
              title="4 to 18 digits"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              readOnly={!!product}
            />
          </label>
          {!product && (
            <button
              className="st-btn st-light"
              type="button"
              onClick={() => setScanning(true)}
              aria-label="Scan product barcode"
            >
              <ScanLine size={20} />
            </button>
          )}
        </div>
        <label>
          Product name
          <input required name="name" maxLength={80} defaultValue={product?.name} />
        </label>
        <label>
          Category
          <input
            required
            list="st-categories"
            name="category"
            maxLength={40}
            defaultValue={product?.category}
          />
          <datalist id="st-categories">
            {[...new Set(products.map((p) => p.category))].map((category) => (
              <option key={category} value={category} />
            ))}
          </datalist>
        </label>
        <div className="st-fields">
          <label>
            Pack size
            <input
              required
              name="pack"
              maxLength={40}
              placeholder="500 g"
              defaultValue={product?.pack}
            />
          </label>
          <label>
            Price incl. tax (₹)
            <input
              required
              name="price"
              type="number"
              inputMode="decimal"
              min="0.01"
              max="100000"
              step="0.01"
              defaultValue={product ? product.price / 100 : ''}
            />
          </label>
        </div>
        <label className="st-check">
          <input
            type="checkbox"
            checked={hasOffer}
            onChange={(e) => setHasOffer(e.target.checked)}
          />
          Offer QR
        </label>
        {hasOffer && (
          <>
            <div className="st-fields">
              <label>
                Offer code
                <input
                  required
                  name="offerCode"
                  pattern="[A-Za-z0-9_\-]{1,32}"
                  maxLength={32}
                  defaultValue={product?.offer?.code}
                  placeholder="SAVE8"
                />
              </label>
              <label>
                Offer price (₹)
                <input
                  required
                  type="number"
                  min="0.01"
                  max="99999.99"
                  step="0.01"
                  name="offerPrice"
                  defaultValue={product?.offer ? product.offer.price / 100 : ''}
                />
              </label>
            </div>
            <label>
              Offer ends (IST)
              <input
                name="expires"
                type="datetime-local"
                required
                defaultValue={
                  product?.offer
                    ? new Date(Date.parse(product.offer.expiresAt) + 330 * 60000)
                        .toISOString()
                        .slice(0, 16)
                    : ''
                }
              />
            </label>
          </>
        )}
        <label className="st-check">
          <input type="checkbox" name="active" defaultChecked={product?.active ?? true} /> Available
          to shoppers
        </label>
        <Warning text={error} />
        <button className="st-btn" disabled={busy}>
          {busy ? 'Saving…' : 'Save product'}
        </button>
      </form>
      {scanning && (
        <Scanner
          title="Scan product barcode"
          product
          onClose={() => setScanning(false)}
          onCode={(code) => {
            setBarcode(code.trim());
            setScanning(false);
          }}
        />
      )}
    </dialog>
  );
}

function Catalogue({
  store,
  refresh,
  showLabel,
}: {
  store: Store;
  refresh: StaffProps['refresh'];
  showLabel: (barcode: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [editor, setEditor] = useState<{ product: Product | null }>();
  const results = store.products.filter((p) =>
    [p.name, p.barcode, p.category].some((v) =>
      v.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );

  return (
    <section className="st-card st-catalogue">
      <div className="st-heading">
        <h2>Products ({store.products.length})</h2>
        <button className="st-btn" onClick={() => setEditor({ product: null })}>
          <Plus size={18} />
          Add product
        </button>
      </div>
      <label className="st-search">
        <Search size={18} />
        <input
          type="search"
          value={query}
          aria-label="Search products"
          placeholder="Search products or codes"
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {notice && (
        <p role="status">
          <CheckCircle2 size={16} />
          {notice}
        </p>
      )}
      {!results.length && (
        <p>{query ? 'No matching products.' : 'Add a product to start your catalogue.'}</p>
      )}
      {results.map((p) => (
        <article className="st-row" key={p.barcode}>
          <div>
            <strong>{p.name}</strong>
            {!p.active && <span className="st-hidden">Hidden</span>}
            <p>
              {p.pack} · {p.category}
            </p>
            <small>{p.barcode}</small>
            {p.active && (
              <button
                className="row st-label-link"
                aria-label={'Shelf label for ' + p.name}
                onClick={() => showLabel(p.barcode)}
              >
                <QrCode size={15} /> Shelf label
              </button>
            )}
          </div>
          <strong>{money(p.price)}</strong>
          <button
            className="st-plain"
            aria-label={'Edit ' + p.name}
            onClick={() => setEditor({ product: p })}
          >
            <Pencil size={18} />
          </button>
        </article>
      ))}
      {editor && (
        <Editor
          {...editor}
          products={store.products}
          close={() => setEditor(undefined)}
          saved={async (name) => {
            await refresh();
            setNotice(name + ' saved');
            setQuery('');
            setEditor(undefined);
          }}
        />
      )}
    </section>
  );
}

function Transfers() {
  const [rows, setRows] = useState<Settlement[]>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  async function load() {
    setLoading(true);
    setError('');
    try {
      setRows(await swiftcart.settlements());
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }
  return (
    <section className="st-card st-report">
      <div className="st-heading">
        <h2>Mart transfers</h2>
        <button className="st-btn st-light" disabled={loading} onClick={load}>
          {rows ? 'Refresh report' : 'View report'}
        </button>
      </div>
      <p>
        Latest 50 paid orders for this branch. Only settled transfers have provider confirmation of
        settlement.
      </p>
      <Warning text={error} />
      {rows && !rows.length && <p>No captured orders yet.</p>}
      {rows?.map((r) => (
        <article className="st-row" key={r.id}>
          <div>
            <strong>
              {new Date(r.paidAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
            </strong>
            <small>Order {r.id}</small>
            <small>
              Fee {money(r.commission)} ({r.bps / 100}%) · Mart {money(r.martAmount)}
            </small>
            {r.resolution !== 'open' && <small>Order · {r.resolution}</small>}
            {r.transferId && <small>Transfer {r.transferId}</small>}
            {r.checkedAt && (
              <small>
                Last check attempt{' '}
                {new Date(r.checkedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
              </small>
            )}
          </div>
          <strong>{money(r.total)}</strong>
          <b>{r.status}</b>
        </article>
      ))}
    </section>
  );
}

function ExitCheck({ demo }: { demo: boolean }) {
  const [scanning, setScanning] = useState(false);
  const [token, setToken] = useState('');
  const [bill, setBill] = useState<Order>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function check(raw: string, confirm: boolean) {
    const code = raw.replace(/\s/g, '').toUpperCase();
    setScanning(false);
    setToken(code);
    setBusy(true);
    setError('');
    try {
      const order = confirm ? await swiftcart.confirmExit(code) : await swiftcart.inspectBill(code);
      if (order.status !== (confirm ? 'exited' : 'paid') || order.demo !== demo) {
        throw new Error('Unexpected payment status. Ask a manager for help.');
      }
      setBill(order);
    } catch (err) {
      setBill(undefined);
      setError('Hold exit. ' + message(err));
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setBill(undefined);
    setToken('');
    setError('');
  }

  const testPayment = bill?.keyId?.startsWith('rzp_test_');
  const count = bill?.items.reduce((sum, item) => sum + item.quantity, 0);
  return (
    <section className="st-card st-exit st-stack">
      {demo && <span className="st-badge">Demo only · No money collected</span>}
      {testPayment && <span className="st-badge">Test payment · No money collected</span>}
      {!bill ? (
        <>
          <div className="st-icon">
            <ScanLine />
          </div>
          <h2>Check a bill</h2>
          <p>
            Scan the QR on the shopper’s paid bill, then count every item before confirming exit.
          </p>
          <button className="st-btn" disabled={busy} onClick={() => setScanning(true)}>
            <QrCode size={19} />
            Scan bill
          </button>
          <form
            className="st-stack"
            onSubmit={(e) => {
              e.preventDefault();
              void check(token, false);
            }}
          >
            <label>
              Or enter the exit code
              <input
                autoComplete="off"
                spellCheck={false}
                value={token}
                maxLength={80}
                required
                readOnly={busy}
                onChange={(e) => setToken(e.target.value)}
              />
            </label>
            <Warning text={error} />
            <button className="st-btn st-light" disabled={busy || !token.trim()}>
              {busy ? 'Checking…' : 'Check bill'}
            </button>
          </form>
          {scanning && (
            <Scanner
              title="Scan bill"
              onCode={(value) => check(value, false)}
              onClose={() => setScanning(false)}
            />
          )}
        </>
      ) : bill.status === 'paid' ? (
        <>
          <h2>
            <ClipboardCheck /> Match {count} {count === 1 ? 'item' : 'items'}
          </h2>
          <p>
            {demo || testPayment ? 'Simulated payment' : 'Payment verified'} ·{' '}
            {new Date(bill.paidAt || bill.createdAt).toLocaleString('en-IN', {
              timeZone: 'Asia/Kolkata',
              day: 'numeric',
              month: 'short',
              hour: 'numeric',
              minute: '2-digit',
            })}{' '}
            IST
          </p>
          <div>
            {bill.items.map((p) => (
              <article key={p.barcode} className="st-row">
                <strong>{p.quantity} ×</strong>
                <div>
                  <strong>{p.name}</strong>
                  <p>
                    {p.pack} · {p.barcode}
                  </p>
                </div>
                <strong>{money(p.price * p.quantity)}</strong>
              </article>
            ))}
            <div className="st-heading">
              <strong>Total</strong>
              <strong>{money(bill.total)}</strong>
            </div>
          </div>
          <p>Confirm only if all packs and quantities match. Send any mismatches to the cashier.</p>
          <button className="st-btn" disabled={busy} onClick={() => check(token, true)}>
            <BadgeCheck size={20} />
            {busy ? 'Confirming…' : 'Confirm exit'}
          </button>
          <button className="st-btn st-light" disabled={busy} onClick={reset}>
            Cancel check
          </button>
        </>
      ) : (
        <div className="st-success" role="status">
          <div className="st-icon">
            <CheckCircle2 />
          </div>
          <h2>
            {demo ? 'Demo exit confirmed' : testPayment ? 'Test exit confirmed' : 'Exit confirmed'}
          </h2>
          <p>
            {bill.storeName} · {count} {count === 1 ? 'item' : 'items'} · {money(bill.total)}
          </p>
          <button className="st-btn" onClick={reset}>
            <ScanLine size={19} />
            Next shopper
          </button>
        </div>
      )}
    </section>
  );
}

export default function Staff({ session, refresh }: StaffProps) {
  const [label, setLabel] = useState<string>();
  const [error, setError] = useState('');
  const staff = session.staff;
  async function logout() {
    setError('');
    try {
      await swiftcart.logout();
      await refresh();
    } catch (err) {
      setError(message(err));
    }
  }
  return (
    <main className="staff">
      {!staff ? (
        <Login session={session} refresh={refresh} />
      ) : staff.role === 'platform' ? (
        <Platform logout={logout} username={staff.username} error={error} />
      ) : (
        <div key={staff.username}>
          <div className="st-heading st-account">
            <div>
              <p>
                {staff.role === 'admin' ? 'Store admin' : 'Exit staff'} · {staff.username}
              </p>
              <h1>{staff.store.name}</h1>
              <p>{staff.store.address}</p>
            </div>
            <button className="st-btn st-light" onClick={logout}>
              <LogOut size={17} />
              Sign out
            </button>
          </div>
          <Warning text={error} />
          {staff.role === 'admin' ? (
            <>
              <Management store={staff.store} refresh={refresh} />
              <div className="st-layout">
                <Catalogue store={staff.store} refresh={refresh} showLabel={setLabel} />
                <StoreSign
                  store={staff.store}
                  demo={session.demo}
                  barcode={label}
                  clear={() => setLabel(undefined)}
                />
              </div>
              <Transfers />
            </>
          ) : (
            <ExitCheck demo={session.demo} />
          )}
        </div>
      )}
    </main>
  );
}
