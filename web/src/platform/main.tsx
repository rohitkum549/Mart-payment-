import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowRight,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  ShieldCheck,
  ShoppingBasket,
} from 'lucide-react';
import { api, type Role, type Session } from '../../../shared/platform';
import '@fontsource-variable/dm-sans';
import './shopper.css';
import Shopper from './Shopper';
import Staff from './Staff';

const roles = [
  ['admin', 'Area admin'],
  ['super_admin', 'Super admin'],
  ['catalogue', 'Catalogue'],
  ['exit', 'Exit checker'],
] as const;

function Welcome() {
  return (
    <aside className="welcome">
      <div className="brand">
        <img src="/mark.svg" alt="" width="39" />
        SwiftCart
      </div>
      <div className="promise">
        Scan. Pay.
        <br />
        <span>Skip the queue.</span>
      </div>
      <div className="welcome-art">
        <span />
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <path
            d="M13 20l-5-8m12 6-1-10M8 26 0 22m90 52 8 2m-10 4 6 7"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
        </svg>
        <img src="/groceries.webp" alt="" fetchPriority="high" />
      </div>
    </aside>
  );
}

function SignIn({
  onSession,
  expired,
}: {
  onSession: (session: Session) => void;
  expired: boolean;
}) {
  const [mode, setMode] = useState<'login' | 'register' | 'staff'>('login');
  const [role, setRole] = useState<Role>('admin');
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(expired ? 'Session expired. Sign in again.' : '');
  const [error, setError] = useState('');
  const staff = mode === 'staff';
  const register = mode === 'register';
  function switchTo(next: typeof mode) {
    setMode(next);
    setReveal(false);
    setNotice('');
    setError('');
  }
  async function submit(form: HTMLFormElement) {
    if (busy) return;
    const data = new FormData(form);
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const result = await api<Session>('/session', 'POST', {
        action: register ? 'register' : 'login',
        role: staff ? role : 'shopper',
        email: String(data.get('email')).trim(),
        password: data.get('password'),
      });
      if (result.user) return onSession(result);
      switchTo('login');
      setNotice(
        result.verificationRequired
          ? 'Check your email and verify your account before signing in.'
          : 'Please sign in to continue.',
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="shopper login">
      <Welcome />
      <section>
        <form
          key={mode}
          onSubmit={(event) => {
            event.preventDefault();
            void submit(event.currentTarget);
          }}
        >
          <h1>{staff ? 'Staff sign-in' : register ? 'Create account' : 'Welcome back'}</h1>
          <p>
            {staff
              ? 'Choose the role assigned to your account.'
              : register
                ? 'Register as a shopper to scan items and keep your bills.'
                : 'Sign in to find nearby marts and start shopping.'}
          </p>
          {notice && (
            <p className="info" role="status">
              {notice}
            </p>
          )}
          {staff && (
            <label>
              Staff role
              <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {roles.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Email address
            <span className="field">
              <Mail size={20} />
              <input
                name="email"
                type="email"
                autoComplete="username"
                placeholder="you@example.com"
                required
              />
            </span>
          </label>
          <div>
            <label htmlFor="password">Password</label>
            <span className="field">
              <LockKeyhole size={20} />
              <input
                name="password"
                id="password"
                autoComplete={register ? 'new-password' : 'current-password'}
                type={reveal ? 'text' : 'password'}
                minLength={register ? 8 : undefined}
                placeholder={register ? 'At least 8 characters' : 'Enter your password'}
                required
              />
              <button
                className="icon"
                type="button"
                aria-label={reveal ? 'Hide password' : 'Show password'}
                onClick={() => setReveal(!reveal)}
              >
                {reveal ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </span>
          </div>
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
          <button disabled={busy} className="primary" type="submit">
            {busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}
            <ArrowRight size={20} />
          </button>
          {!staff && (
            <div className="toggle">
              {register ? 'Already have an account?' : 'New to SwiftCart?'}{' '}
              <button
                disabled={busy}
                type="button"
                className="text"
                onClick={() => switchTo(register ? 'login' : 'register')}
              >
                {register ? 'Sign in' : 'Create account'}
              </button>
            </div>
          )}
          <button
            className="portal"
            disabled={busy}
            type="button"
            onClick={() => switchTo(staff ? 'login' : 'staff')}
          >
            {staff ? <ShoppingBasket size={18} /> : <ShieldCheck size={18} />}
            {staff ? 'Shopper sign-in' : 'Staff sign-in'}
          </button>
        </form>
      </section>
    </main>
  );
}

// Cookies are shared between tabs. Drop all account-bound UI when another tab signs in or out.
const accounts =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel('swiftcart-session') : null;

function App() {
  const [session, setSession] = useState<Session>();
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = () => window.location.reload();
    const expire = () => {
      history.replaceState(null, '', location.pathname);
      setSession({ demo: false, user: null });
      setExpired(true);
    };
    window.addEventListener('mart:expired', expire);
    accounts?.addEventListener('message', refresh);
    api<Session>('/session')
      .then((data) => {
        if (active) setSession(data);
      })
      .catch((err) => setError(err.message));
    return () => {
      active = false;
      window.removeEventListener('mart:expired', expire);
      accounts?.removeEventListener('message', refresh);
    };
  }, []);
  function change(next: Session) {
    history.replaceState(null, '', location.pathname);
    accounts?.postMessage('changed');
    setSession(next);
    setExpired(false);
    setError('');
  }
  async function logout() {
    try {
      await api('/session', 'DELETE');
      change({ demo: false, user: null });
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (!session)
    return (
      <main className="shopper loading">
        <img src="/mark.svg" alt="SwiftCart" width="52" />
        {!error ? (
          <p role="status">Opening SwiftCart…</p>
        ) : (
          <>
            <p className="alert" role="alert">
              {error}
            </p>
            <button className="primary" onClick={() => window.location.reload()}>
              Try again
            </button>
          </>
        )}
      </main>
    );
  const { user, demo } = session;
  if (!user) return <SignIn expired={expired} onSession={change} />;
  return (
    <>
      {error && (
        <div className="shopper">
          <p className="alert" role="alert">
            Could not sign out. {error}
          </p>
        </div>
      )}
      {user.role === 'shopper' ? (
        <Shopper user={user} demo={demo} onLogout={logout} />
      ) : (
        <Staff user={user} onLogout={logout} />
      )}
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
