// Browser client shared by any UI on a host that routes /api to SwiftCart.
// Authentication is handled by the server's HTTP-only cookies.
export type Product = {
  barcode: string;
  name: string;
  pack: string;
  category: string;
  price: number;
  active: boolean;
  stock?: number;
  offer?: { code: string; price: number; expiresAt: string } | null;
  image?: number | null;
};
export type Store = { code: string; name: string; address: string; products: Product[] };
export type Line = Product & { quantity: number; offerCode?: string; regularPrice?: number };
export type Proposal = {
  code: string;
  name: string;
  address: string;
  radius: number;
  latitude: number;
  longitude: number;
  username: string;
  email: string;
};
export type Dashboard = {
  applications: (Proposal & { id: string; createdAt: string })[];
  branches: {
    name: string;
    code: string;
    address: string;
    suspended: boolean;
    bps: number;
    orders: number;
    commission: number;
    gross: number;
    refunded: number;
    refundCases: number;
    empty: number;
  }[];
  activity: { id: number; actor: string; subject: string; event: string; createdAt: string }[];
};
export type RefundCase = {
  id: string;
  items: Line[];
  total: number;
  reason: string;
  state: string;
  late: boolean;
  paidAt: string;
  refundId: string | null;
};
export type Action = 'cancel' | 'request' | 'approve' | 'decline' | 'check';
export type Settlement = {
  commission: number;
  martAmount: number;
  bps: number;
  resolution: string;
  id: string;
  paidAt: string;
  total: number;
  status:
    | 'simulated'
    | 'pending'
    | 'processed'
    | 'held'
    | 'settled'
    | 'review'
    | 'failed'
    | 'reversed'
    | 'legacy';
  transferId: string | null;
  checkedAt: string | null;
};
export type Order = {
  id: string;
  requestId: string;
  code: string;
  storeName: string;
  address: string;
  createdAt: string;
  status:
    | 'pending'
    | 'paid'
    | 'exited'
    | 'cancelled'
    | 'requested'
    | 'processing'
    | 'review'
    | 'refunded';
  reason?: string | null;
  expiresAt?: string | null;
  refundEligible?: boolean;
  refundId?: string | null;
  total: number;
  items: Line[];
  demo: boolean;
  providerOrderId?: string | null;
  keyId?: string | null;
  paymentId?: string | null;
  token?: string | null;
  paidAt?: string | null;
  exitedAt?: string | null;
};
export type Session = {
  demo: boolean;
  requireLocation: boolean;
  orders: Order[];
  shopper: string | null;
  stores: Pick<Store, 'name' | 'code' | 'address'>[];
  staff:
    | { role: 'platform'; username: string }
    | { role: 'admin' | 'exit'; username: string; store: Store }
    | null;
};
export type Visit = {
  store: Store;
  boundary: { latitude: number; longitude: number; radius: number };
  expiresAt: string;
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(25000),
  });
  const data = await res.json().catch(() => {
    throw Error('Service unavailable. Please retry.');
  });
  if (!res.ok) throw new ApiError(data.error || 'Please try again.', res.status);
  return data;
}

export type PositionFix = { latitude: number; longitude: number; accuracy: number };
export type CheckoutInput = {
  code: string;
  requestId: string;
  position?: PositionFix;
  items: Pick<Line, 'barcode' | 'quantity' | 'price' | 'offerCode'>[];
};
type Acknowledgement = { ok: true };

export const swiftcart = {
  session: () => request<Session>('/session'),
  authenticateShopper: (action: 'register' | 'login', username: string, password: string) =>
    request<Acknowledgement>('/shopper', 'POST', { action, username, password }),
  signOutShopper: () => request<Acknowledgement>('/shopper', 'DELETE'),
  settlements: () => request<Settlement[]>('/settlements'),
  checkLocation: (code: string, position: PositionFix) =>
    request<{ result: 'inside' | 'outside' | 'uncertain' }>('/store', 'POST', {
      code,
      position,
      checkOnly: true,
    }),
  enterStore: (code: string, position?: PositionFix) =>
    request<Visit>('/store', 'POST', { code, position }),
  checkout: ({ code, requestId, position, items }: CheckoutInput) =>
    request<Order>('/orders', 'POST', {
      code,
      requestId,
      position,
      items: items.map(({ barcode, quantity, price, offerCode }) => ({
        barcode,
        quantity,
        price,
        offerCode,
      })),
    }),
  readOrder: (id: string) => request<Order>('/orders/' + encodeURIComponent(id)),
  simulate: (id: string, position?: PositionFix) =>
    request<Order>('/orders/' + encodeURIComponent(id) + '/simulate', 'POST', { position }),
  login: (username: string, password: string, platform = false) =>
    request<Acknowledgement>('/staff', 'POST', { username, password, platform }),
  dashboard: () => request<Dashboard>('/platform'),
  apply: (proposal: Proposal & { password: string }) =>
    request<{ id: string }>('/applications', 'POST', proposal),
  applicationStatus: (id: string) =>
    request<{ status: string; reason: string | null; code: string }>(
      '/applications/' + encodeURIComponent(id),
    ),
  decide: (id: string, decision: 'approve' | 'reject', reason?: string) =>
    request<Acknowledgement>('/applications/' + encodeURIComponent(id), 'PUT', {
      decision,
      reason,
    }),
  policy: (code: string, bps: number, suspended: boolean) =>
    request<Acknowledgement>('/branches/' + encodeURIComponent(code), 'PUT', { bps, suspended }),
  attendant: (username: string, password: string) =>
    request<Acknowledgement>('/attendants', 'POST', { username, password }),
  adjust: (barcode: string, units: number, expected: number, reason: string) =>
    request<Acknowledgement>('/stock/' + encodeURIComponent(barcode), 'PUT', {
      units,
      expected,
      reason,
    }),
  refunds: () => request<RefundCase[]>('/refunds'),
  action: (id: string, action: Action, reason?: string) =>
    request<{ status: string }>('/orders/' + encodeURIComponent(id) + '/action', 'POST', {
      action,
      reason,
    }),
  recovery: (password: string, username?: string, key?: string) =>
    request<{ key: string }>('/recovery', 'POST', {
      action: username ? 'reset' : 'issue',
      username,
      password,
      key,
    }),
  logout: () => request<Acknowledgement>('/staff', 'DELETE'),
  setProduct: (product: Product) =>
    request<Acknowledgement>('/products/' + encodeURIComponent(product.barcode), 'PUT', product),
  inspectBill: (token: string) => request<Order>('/exit', 'POST', { token, confirm: false }),
  confirmExit: (token: string) => request<Order>('/exit', 'POST', { token, confirm: true }),
};
