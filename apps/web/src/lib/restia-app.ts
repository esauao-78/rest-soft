import type { GeoPoint } from '@mesa-norte/contracts';

/** Datos del cliente en la app de restaurantes: solo se guardan en su propio celular */

export interface AppProfile {
  name: string;
  phone: string;
  address: string;
  zip: string;
  /** Punto de entrega que marcó en el mapa */
  location?: GeoPoint | null;
}

export interface AppOrder {
  token: string;
  slug: string;
  restaurant: string;
  createdAt: string;
  /** Los pedidos guardados antes no lo tienen */
  lines?: SavedLine[];
}

/** Un producto de un pedido anterior, para repetirlo */
export interface SavedLine {
  productId: string;
  name: string;
  quantity: number;
  variantId?: string | null;
  selectedOptionIds: string[];
}

const PROFILE = 'restia:app:cliente:v1';
const ORDERS = 'restia:app:pedidos:v1';
const LAST = 'restia:tienda:ultimo-pedido:v1';
const PAYING = 'restia:tienda:por-pagar:v1';
const VISIT = 'restia:app:visita';
const MAX_ORDERS = 15;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Sin almacenamiento (modo privado): la app funciona, solo no recuerda
  }
}

export const readProfile = (): AppProfile => ({
  name: '',
  phone: '',
  address: '',
  zip: '',
  ...read<Partial<AppProfile>>(PROFILE, {}),
});

export const saveProfile = (change: Partial<AppProfile>): void =>
  write(PROFILE, { ...readProfile(), ...change });

export function readOrders(): AppOrder[] {
  const orders = read<AppOrder[]>(ORDERS, []);
  return Array.isArray(orders) ? orders : [];
}

export function rememberOrder(order: Omit<AppOrder, 'createdAt'>): void {
  const orders = readOrders();
  if (orders.some((o) => o.token === order.token)) return;
  write(ORDERS, [{ ...order, createdAt: new Date().toISOString() }, ...orders].slice(0, MAX_ORDERS));
}

const DAY_MS = 24 * 60 * 60_000;

/** Último pedido de las últimas 24 horas en una tienda, para volver a su seguimiento */
export const recentOrder = (slug: string): string | null =>
  readOrders().find((o) => o.slug === slug && Date.now() - Date.parse(o.createdAt) < DAY_MS)
    ?.token ?? null;

type CartByStore = Record<string, SavedLine[]>;

/** Último pedido confirmado en cada tienda; sin datos personales */
export const readLastCart = (slug: string): SavedLine[] => {
  const lines = read<CartByStore>(LAST, {})[slug];
  return Array.isArray(lines) ? lines : [];
};

export const saveLastCart = (slug: string, lines: SavedLine[]): void =>
  write(LAST, { ...read<CartByStore>(LAST, {}), [slug]: lines });

/** El cliente sale a pagar: el pedido cuenta como hecho cuando el pago se aprueba */
export const savePayingCart = (slug: string, lines: SavedLine[]): void =>
  write(PAYING, { [slug]: lines });

export const readPayingCart = (slug: string): SavedLine[] =>
  read<CartByStore>(PAYING, {})[slug] ?? [];

export function forgetCustomer(): void {
  try {
    window.localStorage.removeItem(LAST);
    window.localStorage.removeItem(PAYING);
    window.localStorage.removeItem(PROFILE);
    window.localStorage.removeItem(ORDERS);
  } catch {
    // Nada guardado
  }
}

/** App desde la que se abre la tienda: la de Restia o la propia del restaurante */
export type StoreVisit = 'restia' | 'propia' | null;

/** Llegó a la tienda desde una app; se conserva al ir a pagar y volver */
export function appVisit(params: URLSearchParams | null): StoreVisit {
  const read = (value: string | null | undefined): StoreVisit =>
    value === '1' ? 'restia' : value === 'propia' ? 'propia' : null;
  const now = params?.get('app');
  try {
    if (now && read(now)) window.sessionStorage.setItem(VISIT, now);
    return read(window.sessionStorage.getItem(VISIT));
  } catch {
    return read(now);
  }
}
