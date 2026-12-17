import { useState } from 'react';
import { BadgeCheck, Keyboard, ScanLine } from 'lucide-react';
import { api, type ReturnCase } from '../../../shared/platform';
import Scanner from '../Scanner';
import { failure, Items, Warning } from './staffShared';

type Bill = Omit<ReturnCase, 'reason' | 'late' | 'external'>;

export default function ExitDesk({ code }: { code: string }) {
  const [scan, setScan] = useState<'camera' | 'manual'>();
  const [review, setReview] = useState<{ bill: Bill; token: string }>();
  const [exited, setExited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Keep the exit token only while this bill is being inspected. Never cache it.
  async function inspect(token: string, confirm: boolean) {
    if (busy) return;
    setScan(undefined);
    setReview(undefined);
    setExited(false);
    setError('');
    setBusy(true);
    try {
      const bill = await api<Bill>('/exit', 'POST', { token, confirm });
      if (bill.code !== code || bill.status !== (confirm ? 'exited' : 'paid')) {
        throw Error('Could not verify this bill. Please check with the service desk.');
      }
      if (confirm) setExited(true);
      else setReview({ bill, token });
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="desk-panel desk-exit">
      {review ? (
        <>
          <span className="desk-badge active">
            <BadgeCheck />
            Paid · {code}
          </span>
          <h2>Match the shopper’s items</h2>
          <p>Check every pack and quantity before confirming the exit.</p>
          <Items {...review.bill} />
          <button className="primary" onClick={() => inspect(review.token, true)}>
            <BadgeCheck />
            Confirm exit
          </button>
          <button onClick={() => setReview(undefined)}>Cancel</button>
        </>
      ) : (
        <>
          {exited ? <BadgeCheck className="desk-symbol" /> : <ScanLine className="desk-symbol" />}
          <h2 role="status">
            {busy ? 'Checking bill…' : exited ? 'Exit confirmed' : 'Verify a bill'}
          </h2>
          <p>
            {exited
              ? 'This bill is complete. You can now check the next shopper.'
              : 'Scan the QR on the paid bill, then compare the items with the shopper’s bag.'}
          </p>
          <Warning message={error} />
          <button disabled={busy} className="primary" onClick={() => setScan('camera')}>
            <ScanLine />
            Scan bill
          </button>
          <button disabled={busy} onClick={() => setScan('manual')}>
            <Keyboard />
            Enter code
          </button>
        </>
      )}
      {scan && (
        <Scanner
          title="Scan bill"
          manual={scan === 'manual'}
          onClose={() => setScan(undefined)}
          onCode={(token) => inspect(token, false)}
        />
      )}
    </section>
  );
}
