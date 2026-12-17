import { createHmac, timingSafeEqual } from 'node:crypto';

function validOrderId(value) {
  return typeof value === 'string' && /^order_[A-Za-z0-9_-]+$/.test(value);
}

function validTotal(value) {
  return Number.isSafeInteger(value) && value > 0;
}

// Apply the same acceptance rules to provider API reads and signed webhooks.
// The caller must also match providerOrderId and total against the frozen order.
function capture(payment) {
  if (
    payment?.entity !== 'payment' ||
    typeof payment.id !== 'string' ||
    !/^pay_[A-Za-z0-9_-]+$/.test(payment.id) ||
    !validOrderId(payment.order_id) ||
    !validTotal(payment.amount) ||
    payment.method !== 'upi' ||
    payment.currency !== 'INR' ||
    payment.status !== 'captured' ||
    payment.captured !== true ||
    (payment.amount_refunded ?? 0) !== 0 ||
    payment.refund_status != null
  )
    return null;

  return { providerOrderId: payment.order_id, total: payment.amount, paymentId: payment.id };
}

export function createPayments({
  keyId = process.env.RAZORPAY_KEY_ID,
  keySecret = process.env.RAZORPAY_KEY_SECRET,
  webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (
    !/^rzp_(test|live)_[A-Za-z0-9_-]+$/.test(keyId) ||
    !keySecret?.trim() ||
    !webhookSecret?.trim()
  ) {
    throw new Error('Configure RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET.');
  }
  const authorization = 'Basic ' + Buffer.from(keyId + ':' + keySecret).toString('base64');

  async function request(path, payload, version = 'v1') {
    try {
      const response = await fetchImpl('https://api.razorpay.com/' + version + path, {
        method: payload ? 'POST' : 'GET',
        headers: { Authorization: authorization, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10_000),
        redirect: 'error',
      });
      if (!response.ok) throw new Error();
      return await response.json();
    } catch {
      // Do not forward upstream bodies, payment details or credentials to users.
      throw new Error('Payment provider unavailable. Check the order status and retry.');
    }
  }

  return {
    keyId,
    async checkOrders() {
      const orders = await request('/orders?count=1');
      if (
        orders?.entity !== 'collection' ||
        !Array.isArray(orders.items) ||
        orders.count !== orders.items.length
      )
        throw Error('Cannot verify the merchant order API.');
    },
    async checkAccount(id) {
      if (!/^acc_[a-zA-Z0-9]{1,64}$/.test(id)) throw Error('Invalid linked account.');
      const account = await request('/accounts/' + id, undefined, 'v2');
      if (
        account?.id !== id ||
        account.type !== 'route' ||
        account.status !== 'activated' ||
        account.hold_funds !== false ||
        (keyId.startsWith('rzp_live_') && account.live !== true)
      )
        throw Error('Route account identity, activation or settlement eligibility needs review.');
    },
    async createOrder({ id, total, account, martAmount = total }) {
      if (
        !validTotal(martAmount) ||
        martAmount > total ||
        typeof account !== 'string' ||
        !/^acc_[A-Za-z0-9]{1,64}$/.test(account) ||
        !validTotal(total) ||
        typeof id !== 'string' ||
        !id ||
        id.length > 40
      ) {
        throw new Error('Invalid payment order.');
      }
      const order = await request('/orders', {
        amount: total,
        currency: 'INR',
        receipt: id,
        partial_payment: false,
        transfers: [{ account, amount: martAmount, currency: 'INR' }],
      });
      if (
        order?.entity !== 'order' ||
        !validOrderId(order.id) ||
        order.status !== 'created' ||
        order.receipt !== id ||
        order.currency !== 'INR' ||
        order.amount !== total
      ) {
        throw new Error('Unexpected payment order response.');
      }
      return order.id;
    },

    async refund({ paymentId, id, total }, lookup = false) {
      if (!/^pay_[a-zA-Z0-9_-]+$/.test(paymentId) || !validTotal(total))
        throw Error('Invalid refund.');
      const path = '/payments/' + paymentId + '/refund';
      const result = lookup
        ? await request(path + 's')
        : await request(path, { amount: total, receipt: id, reverse_all: true });
      const matches = lookup ? result.items?.filter((r) => r.receipt === id) : [result];
      const r = matches?.[0];
      if (
        matches?.length !== 1 ||
        r?.entity !== 'refund' ||
        r.receipt !== id ||
        r.payment_id !== paymentId ||
        r.amount !== total ||
        r.currency !== 'INR' ||
        !/^rfnd_[A-Za-z0-9_-]+$/.test(r.id)
      )
        throw Error('Unverified refund.');
      return { id: r.id, status: r.status };
    },

    async transfers(paymentId) {
      if (!/^pay_[A-Za-z0-9_-]+$/.test(paymentId)) throw new Error('Invalid payment.');
      const result = await request('/payments/' + paymentId + '/transfers');
      if (
        result?.entity !== 'collection' ||
        !Array.isArray(result.items) ||
        result.count !== result.items.length
      )
        throw new Error('Unexpected transfers response.');
      return result.items;
    },

    async findCapture(providerOrderId, total) {
      if (!validOrderId(providerOrderId) || !validTotal(total)) {
        throw new Error('Invalid payment lookup.');
      }
      const result = await request('/orders/' + providerOrderId + '/payments');
      if (result?.entity !== 'collection' || !Array.isArray(result.items)) {
        throw new Error('Unexpected payment status response.');
      }
      for (const payment of result.items) {
        const match = capture(payment);
        if (match?.providerOrderId === providerOrderId && match.total === total) {
          return match.paymentId;
        }
      }
      return null;
    },

    verifyWebhook(rawBody, signature) {
      if (
        !Buffer.isBuffer(rawBody) ||
        typeof signature !== 'string' ||
        !/^[a-fA-F0-9]{64}$/.test(signature) ||
        !timingSafeEqual(
          createHmac('sha256', webhookSecret).update(rawBody).digest(),
          Buffer.from(signature, 'hex'),
        )
      ) {
        throw new Error('Invalid webhook signature.');
      }
      const event = JSON.parse(rawBody.toString('utf8'));
      if (['refund.created', 'refund.processed', 'refund.failed'].includes(event?.event)) {
        const r = event.payload?.refund?.entity;
        if (
          r?.entity !== 'refund' ||
          !/^rfnd_[A-Za-z0-9_-]+$/.test(r.id) ||
          !/^pay_[A-Za-z0-9_-]+$/.test(r.payment_id) ||
          !validTotal(r.amount) ||
          r.currency !== 'INR' ||
          !['pending', 'processed', 'failed'].includes(r.status)
        )
          throw Error('Invalid refund event.');
        return {
          kind: 'refund',
          id: r.id,
          paymentId: r.payment_id,
          total: r.amount,
          receipt: r.receipt,
          status: r.status,
        };
      }
      if (event?.event !== 'payment.captured') return null;
      return capture(event.payload?.payment?.entity);
    },
  };
}
