/** Datos del cliente en la app de restaurantes: solo se guardan en su propio celular */

export interface AppProfile {
  name: string;
  phone: string;
  address: string;
  zip: string;
}

export interface AppOrder {
  token: string;
  slug: string;
  restaurant: string;
  createdAt: string;
}

const PROFILE = 'restia:app:cliente:v1';
const ORDERS = 'restia:app:pedidos:v1';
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

export function forgetCustomer(): void {
  try {
    window.localStorage.removeItem(PROFILE);
    window.localStorage.removeItem(ORDERS);
  } catch {
    // Nada guardado
  }
}

/** Llegó a la tienda desde la app; se conserva al ir a pagar y volver */
export function visitingFromApp(params: URLSearchParams | null): boolean {
  try {
    if (params?.get('app') === '1') window.sessionStorage.setItem(VISIT, '1');
    return window.sessionStorage.getItem(VISIT) === '1';
  } catch {
    return params?.get('app') === '1';
  }
}
