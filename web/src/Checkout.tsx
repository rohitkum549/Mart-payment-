import { useState, useEffect } from 'react';
import {
  BadgeCheck,
  ChevronRight,
  Clock3,
  CircleX,
  ArrowLeft,
  Printer,
  RefreshCw,
  ReceiptText,
  ShieldCheck,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { money, position } from './shared';
import { swiftcart, type Order } from '../../shared/client';

type RazorpayConstructor = new (options: object) => { open: () => void };
declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

async function openUpi(order: Order, done: () => void) {
  if (!window.Razorpay) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve();
      script.onerror = () => reject(Error('Could not open UPI checkout. Check your connection.'));
      document.head.appendChild(script);
    });
  }
  if (!window.Razorpay || !order.keyId || !order.providerOrderId)
    throw Error('UPI checkout is unavailable.');
  new window.Razorpay({
    key: order.keyId,
    amount: order.total,
    order_id: order.providerOrderId,
    currency: 'INR',
    name: order.storeName,
    config: {
      display: {
        blocks: { upi: { name: 'Pay via UPI', instruments: [{ method: 'upi' }] } },
        sequence: ['block.upi'],
        preferences: { show_default_blocks: false },
      },
    },
    handler: done,
    modal: { ondismiss: done },
  }).open();
}

const date = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }) + ' IST';
const labels = {
  pending: 'Pending',
  paid: 'Paid',
  exited: 'Exit verified',
  cancelled: 'Cancelled',
  requested: 'Refund requested',
  processing: 'Refund processing',
  review: 'Refund under review',
  refunded: 'Refunded',
};

export function Bills({
  orders,
  signedInOnly = false,
}: {
  orders: Order[];
  signedInOnly?: boolean;
}) {
  return (
    <main className="narrow">
      <h1>My bills</h1>
      <p>
        {signedInOnly
          ? 'Your 30 most recent orders, including any awaiting payment.'
          : 'Signed-in orders follow your account. Save a copy of guest bills before signing in.'}
      </p>
      {!orders.length && (
        <div className="panel empty">
          <ReceiptText size={36} />
          <h2>No bills yet</h2>
          <a href="#shop" className="primary">
            Start shopping
          </a>
        </div>
      )}
      {orders.map((o) => (
        <a className="panel bill-link" key={o.id} href={'#bill/' + o.id}>
          <div>
            <strong>{o.storeName}</strong>
            <small>{date(o.createdAt)}</small>
          </div>
          <div>
            <strong>{money(o.total)}</strong>
            <small>
              {o.demo ? 'Demo · ' : o.keyId?.startsWith('rzp_test_') ? 'Test · ' : ''}
              {labels[o.status]}
            </small>
          </div>
          <ChevronRight />
        </a>
      ))}
    </main>
  );
}

export default function Checkout({
  order,
  update,
  requireLocation,
  client = swiftcart,
}: {
  client?: Pick<typeof swiftcart, 'readOrder' | 'simulate' | 'action' | 'checkout'>;
  order: Order;
  requireLocation: boolean;
  update: (order: Order) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState('');
  const [action, setAction] = useState<'cancel' | 'request'>();
  async function resolve() {
    if (!action) return;
    setBusy(true);
    setError('');
    try {
      await client.action(order.id, action, reason);
      setAction(undefined);
      update(await client.readOrder(order.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const pending = order.status === 'pending';
  const refundPending = ['requested', 'processing', 'review'].includes(order.status);
  const simulated = order.demo || order.keyId?.startsWith('rzp_test_');
  async function sync(simulate = false) {
    setBusy(true);
    setError('');
    try {
      const latest = simulate
        ? await client.simulate(order.id, await position(requireLocation))
        : await client.readOrder(order.id);
      update(latest);
      setMessage(
        latest.status === 'pending'
          ? 'Awaiting confirmation. If debited, check status before trying again.'
          : '',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (['exited', 'refunded', 'cancelled'].includes(order.status)) return;
    const timer = window.setInterval(() => {
      const due = order.expiresAt && Date.parse(order.expiresAt) <= Date.now();
      if (!document.hidden && !busy && (!pending || !order.demo || due)) void sync();
    }, 8000);
    return () => clearInterval(timer);
  }, [order, busy]);

  async function pay() {
    if (order.demo) return sync(true);
    setBusy(true);
    setError('');
    try {
      const latest = await client.readOrder(order.id);
      if (latest.status !== 'pending') {
        update(latest);
        setBusy(false);
        return;
      }
      // Recheck the visit before opening the payment sheet, including resumed orders.
      const checked = await client.checkout({
        code: latest.code,
        requestId: latest.requestId,
        position: await position(requireLocation),
        items: latest.items,
      });
      if (checked.status !== 'pending') {
        update(checked);
        setBusy(false);
        return;
      }
      await openUpi(checked, () => void sync());
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <main className="narrow">
      <a className="row back" href={pending ? '#shop' : '#bills'}>
        <ArrowLeft size={17} />
        {pending ? 'Back to shop' : 'All bills'}
      </a>
      <section className="panel receipt">
        {simulated && (
          <div className="notice">{order.demo ? 'Demo' : 'Test'} payment · No money moves</div>
        )}
        <div className="receiptHead">
          {pending || refundPending ? (
            <Clock3 />
          ) : order.status === 'cancelled' ? (
            <CircleX />
          ) : (
            <BadgeCheck />
          )}
          <h1>
            {pending
              ? 'Pay with UPI'
              : order.status === 'paid'
                ? 'Payment complete'
                : labels[order.status]}
          </h1>
          <strong>{order.storeName}</strong>
          <p>{order.address}</p>
          <small>{date(order.paidAt || order.createdAt)}</small>
        </div>
        {order.status === 'paid' && order.token && (
          <div className="ticket">
            <strong>Show this code to exit staff</strong>
            <QRCodeSVG
              value={order.token}
              size={198}
              level="M"
              marginSize={4}
              shapeRendering="crispEdges"
              title="Exit QR code"
            />
            <code>{order.token}</code>
          </div>
        )}
        {refundPending && (
          <p className="notice">
            Exit paused. Keep the goods with staff until the mart resolves your refund.
          </p>
        )}
        {order.reason && (
          <p>
            {order.status === 'paid' ? 'Refund declined · ' : ''}
            {order.reason}
          </p>
        )}
        {order.refundId && <small>Refund reference {order.refundId}</small>}
        {order.exitedAt && (
          <p>Exit confirmed on {date(order.exitedAt)}. This bill has been used.</p>
        )}
        {order.items.map((item) => (
          <div className="between receiptLine" key={item.barcode}>
            <div>
              {item.name}
              {item.offerCode && (
                <small className="offerNote">
                  Offer {item.offerCode} · Saved{' '}
                  {money((item.regularPrice! - item.price) * item.quantity)}
                </small>
              )}
              <small>
                {item.pack} · {item.quantity} × {money(item.price)}
              </small>
            </div>
            <b>{money(item.price * item.quantity)}</b>
          </div>
        ))}
        <div className="between total">
          <strong>Total incl. taxes</strong>
          <strong>{money(order.total)}</strong>
        </div>
        <small>Order {order.id}</small>
        {order.paymentId && <small>Payment reference {order.paymentId}</small>}
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        {pending && !action && (
          <>
            {order.expiresAt && <small>Stock held until {date(order.expiresAt)}</small>}
            <p>{message || 'Check the amount and items before continuing.'}</p>
            <button className="primary full" disabled={busy} onClick={pay}>
              <ShieldCheck size={19} />
              {busy
                ? 'Please wait…'
                : (order.demo ? 'Simulate UPI payment' : 'Pay via UPI') +
                  ' · ' +
                  money(order.total)}
            </button>
          </>
        )}
        {(pending || order.refundEligible) && (
          <div className="billActions">
            {action ? (
              <form
                className="shopperForm"
                onSubmit={(e) => {
                  e.preventDefault();
                  void resolve();
                }}
              >
                {action === 'request' ? (
                  <>
                    <p>
                      Exit will pause until your mart reviews the full refund. Leave the goods with
                      staff.
                    </p>
                    <label>
                      Reason for refund
                      <input
                        name="reason"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        required
                        maxLength={200}
                      />
                    </label>
                  </>
                ) : (
                  <p>
                    Cancel this checkout and release your packs? If already debited, check payment
                    status first.
                  </p>
                )}
                <button className="primary" disabled={busy}>
                  {action === 'cancel' ? 'Confirm cancellation' : 'Send refund request'}
                </button>
                <button type="button" onClick={() => setAction(undefined)}>
                  Go back
                </button>
              </form>
            ) : (
              <button
                className="subtle full"
                disabled={busy}
                onClick={() => setAction(pending ? 'cancel' : 'request')}
              >
                {pending ? 'Cancel order' : 'Request refund'}
              </button>
            )}
          </div>
        )}
        <div className="row receiptActions">
          {order.status !== 'exited' && (
            <button className="subtle" disabled={busy} onClick={() => sync()}>
              <RefreshCw size={17} />
              Check status
            </button>
          )}
          {!pending && (
            <button className="subtle" onClick={() => window.print()}>
              <Printer size={17} />
              Print bill
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
