import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Building2,
  History,
  Landmark,
  LogOut,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Store as ShopIcon,
  UserPlus,
} from 'lucide-react';
import { swiftcart, type Dashboard, type Store, type RefundCase } from '../../shared/client';
import { money } from './shared';
import './operations.css';

const fields = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const data = new FormData(e.currentTarget);
  return (key: string) => String(data.get(key) ?? '');
};
function useAction() {
  const [pending, setPending] = useState(false),
    [notice, setNotice] = useState(''),
    [error, setError] = useState('');
  async function run(work: () => Promise<void>, success = '') {
    if (pending) return;
    setPending(true);
    setNotice('');
    setError('');
    try {
      await work();
      setNotice(success);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  return {
    pending,
    run,
    feedback: error ? (
      <p className="alert" role="alert">
        {error}
      </p>
    ) : notice ? (
      <p className="op-success" role="status">
        {notice}
      </p>
    ) : null,
  };
}
const time = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }) + ' IST';

export function Applications({ close }: { close: () => void }) {
  const [track, setTrack] = useState(false),
    [receipt, setReceipt] = useState('');
  const [result, setResult] = useState<{ code: string; status: string; reason: string | null }>();
  const { run, pending, feedback } = useAction();
  function submit(e: FormEvent<HTMLFormElement>) {
    const value = fields(e);
    void run(async () => {
      if (track) {
        setResult(await swiftcart.applicationStatus(receipt.trim()));
        return;
      }
      const { id } = await swiftcart.apply({
        code: value('code'),
        name: value('name'),
        address: value('address'),
        email: value('email'),
        username: value('username'),
        password: value('password'),
        latitude: Number(value('latitude')),
        longitude: Number(value('longitude')),
        radius: Number(value('radius')),
      });
      setReceipt(id);
      setTrack(true);
      setResult({ code: value('code').toUpperCase(), status: 'pending', reason: null });
    });
  }
  return (
    <section className="st-card op-apply st-stack">
      <button className="row accountText" onClick={close}>
        <ArrowLeft size={18} /> Back to staff sign in
      </button>
      <h1>{track ? 'Track application' : 'Register your mart'}</h1>
      <p>
        {track
          ? 'Keep this private receipt to check the decision.'
          : 'Your branch becomes visible after platform approval. Use its location and manager details.'}
      </p>
      <form key={String(track)} className="st-stack" onSubmit={submit}>
        {track ? (
          <label>
            Application receipt
            <input
              value={receipt}
              onChange={(e) => {
                setReceipt(e.target.value);
                setResult(undefined);
              }}
              required
            />
          </label>
        ) : (
          <>
            <div className="st-fields">
              <label>
                Mart name
                <input name="name" required maxLength={80} />
              </label>
              <label>
                Branch code
                <input name="code" placeholder="WEST01" required maxLength={32} />
              </label>
            </div>
            <label>
              Street address
              <input required name="address" maxLength={200} />
            </label>
            <div className="st-fields">
              <label>
                Latitude
                <input type="number" name="latitude" min="-90" max="90" step="any" required />
              </label>
              <label>
                Longitude
                <input type="number" min="-180" max="180" step="any" name="longitude" required />
              </label>
            </div>
            <label>
              Radius in metres
              <input type="number" name="radius" min="1" max="1000" defaultValue="100" required />
            </label>
            <label>
              Manager email
              <input type="email" required name="email" maxLength={160} />
            </label>
            <label>
              Manager username
              <input required name="username" autoComplete="username" maxLength={64} />
            </label>
            <label>
              Manager password
              <input
                type="password"
                required
                name="password"
                minLength={12}
                maxLength={128}
                placeholder="At least 12 characters"
                autoComplete="new-password"
              />
            </label>
          </>
        )}
        {result && (
          <div className="op-success" role="status">
            <strong>
              {result.code} · {result.status}
            </strong>
            {result.reason && <p>{result.reason}</p>}
          </div>
        )}
        {feedback}
        <button className="st-btn" disabled={pending}>
          {track ? 'Check application' : 'Submit application'}
        </button>
      </form>
      <button
        className="accountText"
        onClick={() => {
          setTrack(!track);
          setResult(undefined);
        }}
      >
        {track ? 'New application' : 'Track existing application'}
      </button>
    </section>
  );
}

export function Platform({
  username,
  logout,
  error,
}: {
  username: string;
  logout: () => void;
  error: string;
}) {
  const [dashboard, setDashboard] = useState<Dashboard>();
  const [tab, setTab] = useState('Marts');
  const { pending, run, feedback } = useAction();
  async function load() {
    setDashboard(await swiftcart.dashboard());
  }
  useEffect(() => {
    void run(load);
  }, []);
  const branches = dashboard?.branches ?? [];
  const queue = dashboard?.applications ?? [];
  const sum = (key: 'gross' | 'commission' | 'refunded' | 'orders') =>
    branches.reduce((total, b) => total + b[key], 0);
  function decide(id: string, approve: boolean) {
    const reason = approve ? undefined : window.prompt('Why is this application being rejected?');
    if (!approve && !reason) return;
    if (approve && !window.confirm('Approve this verified mart and activate its manager account?'))
      return;
    void run(
      async () => {
        await swiftcart.decide(id, approve ? 'approve' : 'reject', reason ?? undefined);
        await load();
      },
      approve ? 'Mart approved' : 'Application rejected',
    );
  }
  return (
    <div className="op-console">
      <div className="st-heading st-account">
        <div>
          <p>Platform operator · {username}</p>
          <h1>Marketplace overview</h1>
        </div>
        <button className="st-btn st-light" onClick={logout}>
          <LogOut size={17} />
          Sign out
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <section className="op-metrics">
        <div>
          <ShopIcon />
          <small>Active marts</small>
          <strong>{branches.filter((b) => !b.suspended).length}</strong>
        </div>
        <div>
          <Landmark />
          <small>Sales after refunds</small>
          <strong>{money(sum('gross'))}</strong>
        </div>
        <div>
          <ShieldCheck />
          <small>Commission</small>
          <strong>{money(sum('commission'))}</strong>
        </div>
        <div>
          <RotateCcw />
          <small>Refunded</small>
          <strong>{money(sum('refunded'))}</strong>
        </div>
      </section>
      <div className="op-tabs">
        <button aria-pressed={tab === 'Marts'} onClick={() => setTab('Marts')}>
          <Building2 />
          Marts
        </button>
        <button aria-pressed={tab === 'Applications'} onClick={() => setTab('Applications')}>
          <UserPlus />
          Applications ({queue.length})
        </button>
        <button aria-pressed={tab === 'Activity'} onClick={() => setTab('Activity')}>
          <History />
          Activity
        </button>
        <button disabled={pending} onClick={() => void run(load)}>
          <RefreshCw />
          Refresh
        </button>
      </div>
      {feedback}
      {tab === 'Marts' && (
        <section className="st-card op-panel">
          <h2>Branch settings</h2>
          <p>
            {sum('orders')} captured {sum('orders') === 1 ? 'order' : 'orders'} across{' '}
            {branches.length} {branches.length === 1 ? 'mart' : 'marts'}. New rates apply to future
            orders.
          </p>
          {branches.map((b) => (
            <form
              key={b.code + '-' + b.bps + '-' + b.suspended}
              className="op-branch st-stack"
              onSubmit={(e) => {
                const value = fields(e);
                const bps = Math.round(Number(value('rate')) * 100);
                const suspended = value('suspended') === 'on';
                void run(async () => {
                  await swiftcart.policy(b.code, bps, suspended);
                  await load();
                }, b.name + ' updated');
              }}
            >
              <div>
                <h3>{b.name}</h3>
                <small>
                  {b.code} · {b.address}
                </small>
                <small>
                  {b.orders} {b.orders === 1 ? 'order' : 'orders'} · {b.empty} sold out ·{' '}
                  {b.refundCases} open {b.refundCases === 1 ? 'refund' : 'refunds'}
                </small>
              </div>
              <div>
                <small>Mart share</small>
                <strong>{money(b.gross - b.commission)}</strong>
                <small>Fee {money(b.commission)}</small>
              </div>
              <label>
                Commission %
                <input
                  aria-label={'Commission for ' + b.code}
                  type="number"
                  name="rate"
                  step="0.01"
                  min="0"
                  max="99.99"
                  required
                  defaultValue={b.bps / 100}
                />
              </label>
              <label className="st-check">
                <input
                  aria-label={'Suspend ' + b.code}
                  type="checkbox"
                  name="suspended"
                  defaultChecked={b.suspended}
                />
                Suspend
              </label>
              <button className="st-btn" disabled={pending} aria-label={'Save ' + b.code}>
                Save
              </button>
            </form>
          ))}
          {!branches.length && <p>Approve an application to add your first mart.</p>}
        </section>
      )}
      {tab === 'Applications' && (
        <section className="st-card op-panel">
          <h2>Pending review</h2>
          <p>Verify the retailer, address and linked account before approval.</p>
          {queue.length === 0 && <p>No applications awaiting review.</p>}
          {queue.map((a) => (
            <article key={a.id} className="op-review">
              <div>
                <h3>
                  {a.name} · {a.code}
                </h3>
                <p>{a.address}</p>
                <small>
                  {a.latitude}, {a.longitude} · {a.radius} m
                </small>
                <small>
                  {a.username} · {a.email}
                </small>
              </div>
              <button
                className="st-btn st-light"
                disabled={pending}
                onClick={() => decide(a.id, false)}
              >
                Reject
              </button>
              <button className="st-btn" disabled={pending} onClick={() => decide(a.id, true)}>
                Approve mart
              </button>
            </article>
          ))}
        </section>
      )}
      {tab === 'Activity' && (
        <section className="st-card op-panel">
          <h2>Recent activity</h2>
          {dashboard?.activity.map((e) => (
            <article key={e.id} className="op-review">
              <div>
                <strong>{e.event}</strong>
                <small>
                  {e.subject} · {e.actor}
                </small>
              </div>
              <small>{time(e.createdAt)}</small>
            </article>
          ))}
          {!dashboard?.activity.length && <p>No changes recorded yet.</p>}
        </section>
      )}
    </div>
  );
}

export function Management({ store, refresh }: { store: Store; refresh: () => Promise<void> }) {
  const [tab, setTab] = useState('');
  const [cases, setCases] = useState<RefundCase[]>([]);
  const [query, setQuery] = useState('');
  const { pending, run, feedback } = useAction();
  async function load() {
    setCases(await swiftcart.refunds());
    await refresh();
  }
  const select = (name: string) => {
    setTab(tab === name ? '' : name);
    if (tab !== name) void run(load);
  };
  function handle(id: string, action: 'approve' | 'decline' | 'check', total: number) {
    const reason =
      action === 'decline' ? window.prompt('Reason for declining the refund') : undefined;
    if (action === 'decline' && !reason) return;
    if (
      action === 'approve' &&
      !window.confirm('Confirm return of all goods and refund ' + money(total) + '?')
    )
      return;
    void run(async () => {
      await swiftcart.action(id, action, reason ?? undefined);
      await load();
    }, 'Refund queue updated');
  }
  return (
    <section className="op-management">
      <div className="op-tabs">
        <button aria-pressed={tab === 'stock'} onClick={() => select('stock')}>
          <PackageCheck />
          Inventory
        </button>
        <button aria-pressed={tab === 'refunds'} onClick={() => select('refunds')}>
          <RotateCcw />
          Refunds
        </button>
        <button aria-pressed={tab === 'staff'} onClick={() => select('staff')}>
          <UserPlus />
          Exit team
        </button>
        {tab && (
          <button disabled={pending} onClick={() => void run(load)}>
            <RefreshCw />
            Refresh
          </button>
        )}
      </div>
      {feedback}
      {tab === 'stock' && (
        <section className="st-card op-panel">
          <h2>Available inventory</h2>
          <p>
            Enter available packs excluding active reservations. Each adjustment needs a reason.
          </p>
          <label className="st-search">
            <input
              aria-label="Search stock"
              type="search"
              placeholder="Find pack or barcode"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {store.products
            .filter((p) =>
              (p.name + ' ' + p.barcode).toLowerCase().includes(query.trim().toLowerCase()),
            )
            .map((p) => (
              <form
                key={p.barcode + '-' + p.stock}
                className="st-stack op-stock"
                onSubmit={(e) => {
                  const value = fields(e);
                  void run(async () => {
                    await swiftcart.adjust(
                      p.barcode,
                      Number(value('units')),
                      p.stock!,
                      value('reason'),
                    );
                    await refresh();
                  }, p.name + ' updated');
                }}
              >
                <div>
                  <h3>{p.name}</h3>
                  <small>
                    {p.pack} · {p.barcode}
                  </small>
                  <strong>{p.stock} available</strong>
                </div>
                <label>
                  Available packs
                  <input
                    aria-label={'Packs of ' + p.name}
                    type="number"
                    name="units"
                    required
                    min="0"
                    max="10000000"
                    defaultValue={p.stock}
                  />
                </label>
                <label>
                  Reason
                  <input
                    name="reason"
                    aria-label={'Reason for ' + p.name}
                    placeholder="Delivery, count…"
                    required
                    maxLength={100}
                  />
                </label>
                <button
                  className="st-btn"
                  disabled={pending}
                  aria-label={'Save stock for ' + p.name}
                >
                  Save stock
                </button>
              </form>
            ))}
          {!store.products.length && <p>Add a product to start recording stock.</p>}
        </section>
      )}
      {tab === 'staff' && (
        <form
          className="st-card op-panel st-stack"
          onSubmit={(e) => {
            const value = fields(e),
              form = e.currentTarget;
            void run(async () => {
              await swiftcart.attendant(value('username'), value('password'));
              form.reset();
            }, 'Exit login created');
          }}
        >
          <h2>Add an exit checker</h2>
          <p>This login can verify bills only at {store.name}.</p>
          <div className="st-fields">
            <label>
              Exit username
              <input name="username" required minLength={2} maxLength={64} autoComplete="off" />
            </label>
            <label>
              Staff password
              <input
                name="password"
                type="password"
                required
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
              />
            </label>
          </div>
          <button className="st-btn" disabled={pending}>
            Create exit login
          </button>
        </form>
      )}
      {tab === 'refunds' && (
        <section className="st-card op-panel">
          <h2>Full refund requests</h2>
          <p>
            Confirm the goods have been returned before approval. A status check never resubmits a
            refund.
          </p>
          {!cases.length && !pending && <p>No open refunds.</p>}
          {cases.map((c) => (
            <article key={c.id} className="op-review">
              <div>
                <h3>
                  {money(c.total)} · {c.state}
                </h3>
                <p>{c.reason}</p>
                <small>{c.items.map((i) => i.quantity + ' × ' + i.name).join(', ')}</small>
                <small>
                  {time(c.paidAt)} · {c.id}
                </small>
              </div>
              {c.state === 'requested' ? (
                <>
                  {!c.late && (
                    <button
                      className="st-btn st-light"
                      disabled={pending}
                      onClick={() => handle(c.id, 'decline', c.total)}
                    >
                      Decline
                    </button>
                  )}
                  <button
                    className="st-btn"
                    disabled={pending}
                    onClick={() => handle(c.id, 'approve', c.total)}
                  >
                    Approve refund
                  </button>
                </>
              ) : (
                <button
                  className="st-btn"
                  disabled={pending}
                  onClick={() => handle(c.id, 'check', c.total)}
                >
                  Check refund status
                </button>
              )}
            </article>
          ))}
        </section>
      )}
    </section>
  );
}
