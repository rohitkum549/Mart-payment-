import { useState } from 'react';
import {
  ArrowLeft,
  Barcode,
  CheckCircle2,
  Download,
  LocateFixed,
  QrCode,
  Smartphone,
} from 'lucide-react';
import { api, type Mart } from '../../../shared/platform';
import { boundaryResult } from '../../../shared/radius';
import Scanner from '../Scanner';
import { position } from '../shared';
import './phone-check.css';

type Sample = 'barcode' | 'qr';
type Side = 'inside' | 'outside';
type Check = Sample | Side;
type Outcome =
  | 'EAN_13'
  | 'QR_CODE'
  | 'wrong label'
  | 'inside'
  | 'outside'
  | 'uncertain'
  | 'location unavailable';
type Evidence = { passed: boolean; time: string; result: Outcome; accuracyMetres?: number };
type Results = Partial<Record<Check, Evidence>>;

export function PhoneCheckLink() {
  return (
    <a className="phone-check-link" href="#device">
      <Smartphone size={18} /> Check camera and GPS
    </a>
  );
}

// Export only known outcomes. A scanned string could be another person's bill.
function download(branch: string | null, results: Results) {
  const report = {
    source: 'browser-diagnostic',
    physicalDeviceVerified: false,
    androidReportedByBrowser: /Android/i.test(navigator.userAgent),
    secureContext: window.isSecureContext,
    generatedAt: new Date().toISOString(),
    branch,
    results,
  };
  const file = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = 'swiftcart-phone-check.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export default function PhoneCheck({
  initialMarts,
  current,
}: {
  initialMarts?: Mart[];
  current?: Mart;
}) {
  const [marts, setMarts] = useState<Mart[]>(() =>
    current
      ? [current, ...(initialMarts ?? []).filter((m) => m.code !== current.code)]
      : (initialMarts ?? []),
  );
  const [code, choose] = useState<string | undefined>(marts[0]?.code);
  const [results, setResults] = useState<Results>({});
  const [scan, setScan] = useState<Sample>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const branch = marts.find((m) => m.code === code);
  const passed = Object.values(results).filter((entry) => entry.passed).length;
  const entrance = branch?.code ?? 'KOL1';

  function record(check: Check, passed: boolean, result: Outcome, accuracyMetres?: number) {
    setResults((previous) => ({
      ...previous,
      [check]: { passed, result, accuracyMetres, time: new Date().toISOString() },
    }));
  }

  function select(next?: string) {
    choose(next);
    setResults({});
    setError('');
  }

  async function discover() {
    setBusy(true);
    setError('');
    try {
      const found = await api<Mart[]>('/nearby', 'POST', { position: await position(true) });
      setMarts(found);
      select(found[0]?.code);
      if (!found.length) setError('No marts within 5 km. Move closer and try again.');
    } catch {
      setError('Could not find marts. Check precise location permission and your connection.');
    } finally {
      setBusy(false);
    }
  }

  async function check(side: Side) {
    if (!branch) return;
    setBusy(true);
    setError('');
    try {
      const fix = await position(true);
      if (!fix) throw Error();
      const result = boundaryResult(branch, fix);
      record(side, result === side, result, Math.ceil(fix.accuracy));
    } catch {
      record(side, false, 'location unavailable');
    } finally {
      setBusy(false);
    }
  }

  function start(sample: Sample) {
    // A cancelled retry cannot keep a previous successful reading.
    setResults((previous) => {
      const next = { ...previous };
      delete next[sample];
      return next;
    });
    setScan(sample);
  }

  function evidence(key: Check) {
    const entry = results[key];
    return (
      entry && (
        <small role="status" className={entry.passed ? 'met' : 'retry'}>
          {entry.passed && <CheckCircle2 size={16} />}
          {entry.passed ? 'Passed' : 'Retry'} · {entry.result}
          {entry.accuracyMetres != null && ' · ±' + entry.accuracyMetres + ' m'}
        </small>
      )
    );
  }
  return (
    <main className="narrow phone-check">
      <a className="row back" href="#shop">
        <ArrowLeft size={18} /> Back to shop
      </a>
      <div className="between">
        <h1>Phone check</h1>
        <strong role="status" aria-label="Checks passed">
          {passed}/4
        </strong>
      </div>
      <p>Try the scanner and store boundary without starting a visit or changing your cart.</p>
      {!window.isSecureContext && (
        <p className="alert" role="alert">
          Use HTTPS to allow camera and location access.
        </p>
      )}
      <section className="panel">
        <h2>Test location</h2>
        <p>Search shares one location fix with SwiftCart. Boundary checks run on this phone.</p>
        <button className="secondary" disabled={busy} onClick={discover}>
          <LocateFixed size={20} />
          {marts.length ? 'Refresh nearby marts' : 'Find nearby marts'}
        </button>
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        {!!marts.length && (
          <label>
            Test mart
            <select disabled={busy} value={code} onChange={(e) => select(e.target.value)}>
              {marts.map((m) => (
                <option value={m.code} key={m.code}>
                  {m.name} · {m.code}
                </option>
              ))}
            </select>
          </label>
        )}
        {branch && (
          <>
            <p>
              {branch.address} · {branch.radius} m radius
            </p>
            <p>
              Check inside first, then walk beyond the radius. If uncertain, move farther from the
              boundary and retry.
            </p>
            <div className="phone-check-sides">
              {(['inside', 'outside'] as const).map((side) => (
                <div key={side}>
                  <button disabled={busy} className="primary" onClick={() => check(side)}>
                    Check {side}
                  </button>
                  {evidence(side)}
                </div>
              ))}
            </div>
          </>
        )}
        {busy && <p role="status">Checking your location…</p>}
      </section>
      <section className="panel">
        <h2>Test camera</h2>
        <p>
          Scan the Fresh Milk barcode on the Kolkata practice sheet, then the entrance QR for{' '}
          {entrance}.
        </p>
        <button className="primary" disabled={busy} onClick={() => start('barcode')}>
          <Barcode size={20} /> Scan milk barcode
        </button>
        {evidence('barcode')}
        <button className="primary" disabled={busy} onClick={() => start('qr')}>
          <QrCode size={20} /> Scan entrance QR
        </button>
        {evidence('qr')}
      </section>
      <button
        className="secondary"
        disabled={busy || !Object.keys(results).length}
        onClick={() => download(branch?.code ?? null, results)}
      >
        <Download size={19} /> Save test report
      </button>
      <small>
        The report excludes your coordinates, account details and camera data. Browser results alone
        cannot verify a physical Android device. Changing or refreshing the mart clears the results.
      </small>
      {scan && (
        <Scanner
          title="Check camera"
          cameraOnly
          product={scan === 'barcode'}
          onClose={() => setScan(undefined)}
          onCode={(value, _, format) => {
            const expected = scan === 'barcode' ? 'EAN_13' : 'QR_CODE';
            const ok =
              format === expected && value === (scan === 'barcode' ? '2000000000022' : entrance);
            record(scan, ok, ok ? expected : 'wrong label');
            setScan(undefined);
          }}
        />
      )}
    </main>
  );
}
