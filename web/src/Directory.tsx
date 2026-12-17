import { useState, type FormEvent } from 'react';
import {
  ChevronRight,
  CircleUserRound,
  MapPin,
  ScanQrCode,
  Search,
  Store,
  LogOut,
} from 'lucide-react';
import { swiftcart, type Session } from '../../shared/client';
import { Modal } from './Scanner';
import './directory.css';

export function ShopperAccount({
  session,
  close,
  done,
}: {
  session: Session;
  close: () => void;
  done: () => void;
}) {
  const [recover, setRecover] = useState(false);
  const [savedKey, setSavedKey] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const data = new FormData(event.currentTarget);
    try {
      if (recover) {
        const result = await swiftcart.recovery(
          String(data.get('password')),
          session.shopper ? undefined : String(data.get('username')).trim(),
          session.shopper ? undefined : String(data.get('key')).trim(),
        );
        setSavedKey(result.key);
        setBusy(false);
        return;
      }
      if (session.shopper) await swiftcart.signOutShopper();
      else
        await swiftcart.authenticateShopper(
          creating ? 'register' : 'login',
          String(data.get('username')),
          String(data.get('password')),
        );
      done();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  if (recover)
    return (
      <Modal
        title={
          savedKey
            ? 'Save your recovery key'
            : session.shopper
              ? 'Create a recovery key'
              : 'Reset password'
        }
        onClose={close}
      >
        {savedKey ? (
          <div className="shopperForm">
            <p>
              {session.shopper
                ? 'Key created.'
                : 'Password changed. Sign in with your new password.'}{' '}
              Keep this new key private. It replaces any previous key and will only be shown once.
            </p>
            <code style={{ overflowWrap: 'anywhere' }}>{savedKey}</code>
            <button className="primary" onClick={close}>
              I saved my key
            </button>
          </div>
        ) : (
          <form className="shopperForm" onSubmit={submit}>
            {session.shopper ? (
              <p>Confirm your password. Creating a key replaces any earlier one.</p>
            ) : (
              <>
                <p>Use the key saved from My account. Resetting signs you out on all devices.</p>
                <label>
                  Username
                  <input required name="username" autoComplete="username" />
                </label>
                <label>
                  Recovery key
                  <input required name="key" type="password" autoComplete="off" />
                </label>
              </>
            )}
            <label>
              {session.shopper ? 'Current password' : 'New password'}
              <input
                name="password"
                type="password"
                autoComplete={session.shopper ? 'current-password' : 'new-password'}
                required
                minLength={10}
                maxLength={128}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={busy}>
              {session.shopper ? 'Generate key' : 'Reset password'}
            </button>
          </form>
        )}
      </Modal>
    );
  return (
    <Modal
      title={
        session.shopper ? 'My account' : creating ? 'Create shopper account' : 'Shopper sign in'
      }
      onClose={close}
    >
      <form className="shopperForm" onSubmit={submit}>
        {session.shopper ? (
          <>
            <strong className="row">
              <CircleUserRound />
              {session.shopper}
            </strong>
            <p>Signing out clears this device’s cart. Sign in again to see your bills.</p>
            <button disabled={busy} className="primary">
              <LogOut size={18} /> Sign out
            </button>
          </>
        ) : (
          <>
            <p>
              Access your bills on any device. Signing in starts a fresh cart. Save guest bills
              first. Guest access ends at sign-in.
            </p>
            <label>
              Username
              <input
                name="username"
                autoComplete="username"
                minLength={3}
                maxLength={40}
                required
                placeholder="Your username"
              />
            </label>
            <label>
              Password
              <input
                type="password"
                name="password"
                autoComplete={creating ? 'new-password' : 'current-password'}
                minLength={10}
                maxLength={128}
                placeholder="At least 10 characters"
                required
              />
            </label>
            <button className="primary" disabled={busy}>
              {busy ? 'Please wait…' : creating ? 'Create account' : 'Sign in'}
            </button>
            <button
              className="accountText"
              type="button"
              disabled={busy}
              onClick={() => {
                setCreating(!creating);
                setError('');
              }}
            >
              {creating ? 'Already have an account? Sign in' : 'Create shopper account'}
            </button>
          </>
        )}
        {!creating && (
          <button
            className="accountText"
            type="button"
            disabled={busy}
            onClick={() => {
              setRecover(true);
              setError('');
            }}
          >
            {session.shopper ? 'Create recovery key' : 'Forgot password?'}
          </button>
        )}
        {error && (
          <p role="alert" className="alert">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}

type DirectoryProps = {
  session: Session;
  enter: (code: string) => void;
  scan: () => void;
  account: () => void;
  busy: boolean;
  previous?: string;
};
export function Directory({ session, enter, scan, account, busy, previous }: DirectoryProps) {
  const [query, setQuery] = useState('');
  const stores = session.stores.filter((s) =>
    [s.name, s.code, s.address].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  );
  const locked = !session.demo && !session.shopper;
  return (
    <div className="directory">
      <section className="directoryBanner">
        <span className="row">
          <MapPin size={17} />
          {session.requireLocation ? 'Location required' : 'Demo stores'}
        </span>
        <h1>Choose your mart</h1>
        <p>
          {locked
            ? 'Sign in to start shopping.'
            : session.requireLocation
              ? 'Choose the branch you’re inside.'
              : 'Select a store or scan its entrance QR.'}
        </p>
        <button disabled={busy} className="primary" onClick={locked ? account : scan}>
          {locked ? (
            <>
              <CircleUserRound /> Sign in to shop
            </>
          ) : (
            <>
              <ScanQrCode size={20} /> Scan store QR
            </>
          )}
        </button>
      </section>
      {session.demo && !session.shopper && (
        <button className="between guestPrompt" onClick={account}>
          <span className="row">
            <CircleUserRound size={19} /> Sign in to keep your bills
          </span>
          <ChevronRight size={18} />
        </button>
      )}
      {previous && !locked && (
        <button className="subtle full" disabled={busy} onClick={() => enter(previous)}>
          Rejoin {previous}
        </button>
      )}
      <label className="row branchSearch">
        <Search size={19} />
        <input
          type="search"
          aria-label="Find a mart"
          placeholder="Search by mart, area or code"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="branchList">
        {stores.map((s) => (
          <button
            className="panel row branchOption"
            key={s.code}
            disabled={busy}
            onClick={() => (locked ? account() : enter(s.code))}
          >
            <span className="storeIcon">
              <Store size={23} />
            </span>
            <span>
              <strong>{s.name}</strong>
              <small>{s.address}</small>
            </span>
            <ChevronRight size={19} />
          </button>
        ))}
        {!stores.length && (
          <p>
            {query
              ? 'No matching mart. Try a different name or area.'
              : 'No participating stores are available.'}
          </p>
        )}
      </div>
      {busy && <p role="status">Checking store access…</p>}
      <a className="subtle full" href="#device">
        Check camera and GPS
      </a>
    </div>
  );
}
