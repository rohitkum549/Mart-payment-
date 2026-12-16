import { useState, useEffect } from 'react';
import {
  BadgeCheck,
  ChevronRight,
  Clock3,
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
const labels = { pending: 'Pending', paid: 'Paid', exited: 'Exit verified' };

export function Bills({ orders }: { orders: Order[] }) {
  return (
    <main className="narrow">
      <h1>My bills</h1>
      <p>Signed-in orders follow your account. Save a copy of guest bills before signing in.</p>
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
}: {
  order: Order;
  requireLocation: boolean;
  update: (order: Order) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const pending = order.status === 'pending';
  const simulated = order.demo || order.keyId?.startsWith('rzp_test_');
  async function sync(simulate = false) {
    setBusy(true);
    setError('');
    try {
      const latest = simulate
        ? await swiftcart.simulate(order.id, await position(requireLocation))
        : await swiftcart.readOrder(order.id);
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
    if (order.status === 'exited') return;
    const timer = window.setInterval(() => {
      if (!document.hidden && !busy && (!pending || !order.demo)) void sync();
    }, 8000);
    return () => clearInterval(timer);
  }, [order, busy]);

  async function pay() {
    if (order.demo) return sync(true);
    setBusy(true);
    setError('');
    try {
      const latest = await swiftcart.readOrder(order.id);
      if (latest.status !== 'pending') {
        update(latest);
        setBusy(false);
        return;
      }
      // Recheck the visit before opening the payment sheet, including resumed orders.
      const checked = await swiftcart.checkout({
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
          {pending ? <Clock3 /> : <BadgeCheck />}
          <h1>
            {pending
              ? 'Pay with UPI'
              : order.status === 'paid'
                ? 'Payment complete'
                : 'Exit verified'}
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
              size={176}
              level="M"
              marginSize={3}
              title="Exit QR code"
            />
            <code>{order.token}</code>
          </div>
        )}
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
        {pending && (
          <>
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
