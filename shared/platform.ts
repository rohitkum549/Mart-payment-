import { ApiError, type Product as Pack, type Line, type Order as BaseOrder } from './client';
export { ApiError, type Line, type PositionFix } from './client';

export type Order = BaseOrder & { cartVersion: number };
export type Role = 'shopper' | 'admin' | 'super_admin' | 'catalogue' | 'exit';
export type User = {
  id: string;
  email: string;
  role: Role;
  area: string | null;
  code: string | null;
};
export type Session = { user: User | null; demo: boolean; verificationRequired?: boolean };
export type Mart = {
  code: string;
  name: string;
  address: string;
  area: string;
  radius: number;
  latitude: number;
  longitude: number;
  status: 'pending' | 'active' | 'suspended' | 'rejected';
  distance?: number;
};
export type Product = Pack & { revision?: string };
export type Cart = { version: number; items: Line[]; total: number };
export type Visit = { mart: Mart; products: Product[]; cart: Cart };
export type ConsoleData = {
  database?: {
    schema: string;
    local: boolean;
    project: string | null;
    tables: number;
    rlsTables: number;
    foreignKeys: number;
    checkedAt: string;
  };
  marts: Mart[];
  areas: string[];
  products: Product[];
  staff: Omit<User, 'id'>[];
};
export type ReturnCase = Pick<Order, 'id' | 'code' | 'items' | 'total' | 'status'> & {
  reason: string;
  late: boolean;
  external: boolean;
};

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const result = await res.json().catch(() => {
    throw new ApiError('Service unavailable. Please try again.', res.status);
  });
  if (!res.ok) {
    if (res.status === 401 && path !== '/session') window.dispatchEvent(new Event('mart:expired'));
    throw new ApiError(result.error || 'Please try again.', res.status);
  }
  return result;
}
