import { useState } from 'react';
import { ArrowLeft, Barcode, CheckCircle2, Download, LocateFixed, QrCode } from 'lucide-react';
import { swiftcart, type Session } from '../../shared/client';
import Scanner from './Scanner';
import { position } from './shared';
import './device.css';

const samples = {
  barcode: { value: '2000000000022', format: 'EAN_13' },
  qr: { value: 'FRESH', format: 'QR_CODE' },
};
type Sample = keyof typeof samples;
type Check = Sample | 'inside' | 'outside';
type Evidence = { time: string; passed: boolean; accuracyMetres?: number; result: string };
type Results = Partial<Record<Check, Evidence>>;

export default function DeviceCheck({ session }: { session: Session }) {
  const [code, choose] = useState(
    session.stores.find((s) => s.code === 'FRESH')?.code ?? session.stores[0]?.code ?? '',
  );
  const [scan, setScan] = useState<Sample>();
  const [busy, locate] = useState(false);
  const [results, set] = useState<Results>({});
  const locked = !session.demo && !session.shopper;
  const passed = Object.values(results).filter((r) => r.passed).length;
  function record(check: Check, passed: boolean, result: string, accuracyMetres?: number) {
    set((prev) => ({
      ...prev,
      [check]: { passed, result, time: new Date().toISOString(), accuracyMetres },
    }));
  }
  async function checkLocation(expected: 'inside' | 'outside') {
    locate(true);
    try {
      const coords = await position(true);
      if (!coords) throw Error();
      const { result } = await swiftcart.checkLocation(code, coords);
      record(expected, result === expected, result, Math.ceil(coords.accuracy));
    } catch (e) {
      record(expected, false, e instanceof Error ? e.message : 'Could not check location.');
    } finally {
      locate(false);
    }
  }
  function evidence(key: Check) {
    const entry = results[key];
    return (
      entry && (
        <small role="status" className={entry.passed ? 'met' : 'miss'}>
          {entry.passed ? <CheckCircle2 size={15} /> : null}
          {entry.passed ? 'Passed' : 'Retry'} · {entry.result}
          {entry.accuracyMetres != null ? ' · ±' + entry.accuracyMetres + ' m' : ''}
        </small>
      )
    );
  }
  function download() {
    const report = {
      branch: code,
      android: /Android/i.test(navigator.userAgent),
      secureContext: window.isSecureContext,
      passed,
      results,
      generatedAt: new Date().toISOString(),
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.download = 'swiftcart-device-check.json';
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <main className="narrow device">
      <a className="row back" href="#shop">
        <ArrowLeft size={18} /> Back to shop
      </a>
      <section className="panel">
        <div className="between">
          <h1>Phone check</h1>
          <strong>{passed}/4</strong>
        </div>
        <p>Test the camera and store boundary without starting a visit or adding items.</p>
        {!window.isSecureContext && (
          <p className="alert">Open this page over HTTPS to test camera and location.</p>
        )}
        <label>
          Test branch
          <select
            disabled={busy}
            value={code}
            onChange={(e) => {
              choose(e.target.value);
              set({});
            }}
          >
            {session.stores.map((s) => (
              <option key={s.code} value={s.code}>
                {s.name} · {s.code}
              </option>
            ))}
          </select>
        </label>
        <h2>Camera</h2>
        <p>Use the Fresh Milk barcode and FreshMart entrance QR on page 1 of the practice sheet.</p>
        <button className="primary full" disabled={busy} onClick={() => setScan('barcode')}>
          <Barcode />
          Scan milk barcode
        </button>
        {evidence('barcode')}
        <button className="primary full" disabled={busy} onClick={() => setScan('qr')}>
          <QrCode />
          Scan entrance QR
        </button>
        {evidence('qr')}
        <h2>Store boundary</h2>
        <p>
          Check inside first. Then move beyond the branch radius and check outside. Your coordinates
          go to the server for this check and stay out of the report.
        </p>
        {locked && <p>Sign in to test this branch.</p>}
        {(['inside', 'outside'] as const).map((side) => (
          <div key={side}>
            <button
              disabled={!code || busy || locked}
              className="primary full"
              onClick={() => void checkLocation(side)}
            >
              <LocateFixed />
              Check {side}
            </button>
            {evidence(side)}
          </div>
        ))}
        {busy && <p role="status">Waiting for a precise location…</p>}
        <button
          className="subtle full"
          disabled={busy || !Object.keys(results).length}
          onClick={download}
        >
          <Download size={18} />
          Save test report
        </button>
      </section>
      {scan && (
        <Scanner
          title="Check camera"
          cameraOnly
          product={scan === 'barcode'}
          onClose={() => setScan(undefined)}
          onCode={(value, _, format) => {
            const ok = samples[scan].value === value && samples[scan].format === format;
            record(scan, ok, ok ? samples[scan].format : 'Scan the matching practice label.');
            setScan(undefined);
          }}
        />
      )}
    </main>
  );
}
