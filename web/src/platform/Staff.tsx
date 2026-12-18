import { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Database,
  CheckCircle2,
  LogOut,
  Package,
  RefreshCw,
  Store,
  Undo2,
  Users,
} from 'lucide-react';
import { api, type ConsoleData, type ReturnCase, type User } from '../../../shared/platform';
import { Catalogue } from './staffCatalogue';
import ExitDesk from './staffExit';
import { Marts, Team } from './staffMarts';
import { Returns } from './staffReturns';
import { failure, roleTitles, Warning } from './staffShared';
import './staff.css';

type Workspace = ConsoleData & { cases: ReturnCase[] };

function Summary({ user, data }: { user: User; data: Workspace }) {
  const { marts, cases, products, staff } = data;
  const catalogue = user.role === 'catalogue';
  const scope = user.area ?? user.code;
  const metrics: [string, number][] = catalogue
    ? [
        ['Active products', products.filter((p) => p.active).length],
        ['Out of stock', products.filter((p) => p.active && !p.stock).length],
      ]
    : [
        ['Active marts', marts.filter((m) => m.status === 'active').length],
        ['In review', marts.filter((m) => m.status === 'pending').length],
        user.role === 'admin' ? ['Open returns', cases.length] : ['Staff members', staff.length],
      ];
  return (
    <div className="desk-summary">
      <div>
        <span>
          <BadgeCheck />
          {roleTitles[user.role]}
          {scope && ' · ' + scope}
        </span>
        <h1>
          {catalogue
            ? (marts[0]?.name ?? 'Catalogue')
            : user.area
              ? user.area + ' operations'
              : 'Network overview'}
        </h1>
      </div>
      <dl>
        {metrics.map(([title, value]) => (
          <div key={title}>
            <dt>{title}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Connection({ info }: { info: NonNullable<ConsoleData['database']> }) {
  const target = info.project
    ? 'Supabase · ' + info.project
    : info.local
      ? 'Local PostgreSQL'
      : 'PostgreSQL';
  return (
    <aside className="desk-database" aria-label="Database connection">
      <Database aria-hidden="true" size={22} />
      <div>
        <strong>{target}</strong>
        <span>
          Schema <code>{info.schema}</code> · {info.tables} tables · {info.foreignKeys} foreign keys
        </span>
      </div>
      <div>
        <strong>
          Row security on {info.rlsTables} of {info.tables} tables
        </strong>
        <span>
          Checked{' '}
          <time dateTime={info.checkedAt}>
            {new Date(info.checkedAt).toLocaleTimeString('en-IN')}
          </time>
        </span>
      </div>
    </aside>
  );
}

function WorkspaceView({ user }: { user: User }) {
  const [tab, setTab] = useState<'marts' | 'second'>('marts');
  const [snapshot, setSnapshot] = useState<Workspace>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const areaAdmin = user.role === 'admin';
  const catalogue = user.role === 'catalogue';

  function refresh(message = '') {
    setSnapshot(undefined);
    setNotice(message);
    setError('');
    setRevision((v) => v + 1);
  }

  // After a mutation discard the prior snapshot, including old inventory revisions.
  useEffect(() => {
    let current = true;
    Promise.all([api<ConsoleData>('/console'), areaAdmin ? api<ReturnCase[]>('/refunds') : []])
      .then(([data, cases]) => {
        if (current) setSnapshot({ ...data, cases });
      })
      .catch((err) => {
        if (current) setError(failure(err));
      });
    return () => {
      current = false;
    };
  }, [revision, areaAdmin]);

  return (
    <>
      {notice && (
        <p className="desk-success" role="status">
          <CheckCircle2 />
          {notice}
        </p>
      )}
      {error ? (
        <>
          <Warning message={error} />
          <button onClick={() => refresh(notice)}>
            <RefreshCw />
            Try again
          </button>
        </>
      ) : !snapshot ? (
        <p role="status">Loading workspace…</p>
      ) : (
        <>
          <Summary user={user} data={snapshot} />
          {snapshot.database && <Connection info={snapshot.database} />}
          <section className="desk-panel">
            <div className="between desk-nav">
              {catalogue ? (
                <h2>
                  <Package />
                  Product catalogue
                </h2>
              ) : (
                <nav aria-label="Workspace">
                  <button
                    aria-pressed={tab === 'marts'}
                    onClick={() => {
                      setNotice('');
                      setTab('marts');
                    }}
                  >
                    <Store />
                    Marts
                  </button>
                  <button
                    aria-pressed={tab === 'second'}
                    onClick={() => {
                      setNotice('');
                      setTab('second');
                    }}
                  >
                    {areaAdmin ? (
                      <>
                        <Undo2 />
                        Returns
                      </>
                    ) : (
                      <>
                        <Users />
                        Staff
                      </>
                    )}
                  </button>
                </nav>
              )}
              <button
                className="icon"
                aria-label="Refresh"
                title="Refresh"
                onClick={() => refresh()}
              >
                <RefreshCw />
              </button>
            </div>
            {catalogue && user.code ? (
              <Catalogue code={user.code} products={snapshot.products} saved={refresh} />
            ) : tab === 'marts' ? (
              <Marts
                marts={snapshot.marts}
                area={user.area}
                canReview={user.role === 'super_admin'}
                saved={refresh}
              />
            ) : areaAdmin ? (
              <Returns cases={snapshot.cases} saved={refresh} />
            ) : (
              <Team {...snapshot} saved={refresh} />
            )}
          </section>
        </>
      )}
    </>
  );
}

export default function Staff({ user, onLogout }: { user: User; onLogout: () => void }) {
  if (user.role === 'shopper') return null;
  return (
    <div className="staff-app">
      <header>
        <div className="desk-wrap between">
          <div className="desk-brand">
            <img src="/mark.svg" alt="" />
            SwiftCart
          </div>
          <div className="desk-user">
            <strong>
              {roleTitles[user.role]}
              {user.code && ' · ' + user.code}
            </strong>
            <small>{user.email}</small>
          </div>
          <button onClick={onLogout}>
            <LogOut />
            Sign out
          </button>
        </div>
      </header>
      <main className="desk-wrap" key={[user.id, user.role, user.area, user.code].join(':')}>
        {user.role === 'exit' && user.code ? (
          <ExitDesk code={user.code} />
        ) : (
          <WorkspaceView user={user} />
        )}
      </main>
    </div>
  );
}
