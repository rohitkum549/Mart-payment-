// Browser client shared by any UI on a host that routes /api to SwiftCart.
// Authentication is handled by the server's HTTP-only cookies.
export type Product = {
  barcode: string;
  name: string;
  pack: string;
  category: string;
  price: number;
  active: boolean;
  offer?: { code: string; price: number; expiresAt: string } | null;
  image?: number | null;
};
export type Store = { code: string; name: string; address: string; products: Product[] };
export type Line = Product & { quantity: number; offerCode?: string; regularPrice?: number };
export type Settlement = {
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
  status: 'pending' | 'paid' | 'exited';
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
  staff: { role: 'admin' | 'exit'; username: string; store: Store } | null;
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
  login: (username: string, password: string) =>
    request<Acknowledgement>('/staff', 'POST', { username, password }),
  logout: () => request<Acknowledgement>('/staff', 'DELETE'),
  setProduct: (product: Product) =>
    request<Acknowledgement>('/products/' + encodeURIComponent(product.barcode), 'PUT', product),
  inspectBill: (token: string) => request<Order>('/exit', 'POST', { token, confirm: false }),
  confirmExit: (token: string) => request<Order>('/exit', 'POST', { token, confirm: true }),
};
