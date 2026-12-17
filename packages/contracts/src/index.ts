export type TableStatus = 'libre' | 'ocupada' | 'reservada' | 'cuenta_solicitada';

export type TableShape = 'square' | 'round';

export type TableSize = 'chica' | 'mediana' | 'grande';

export type AreaId = 'salon' | 'terraza';

export interface BranchInfo {
  id: string;
  organizationName: string;
  branchName: string;
  city: string;
  timezone: string; // e.g. 'America/Mazatlan'
  shiftLabel: string;
  cashRegisterOpen: boolean;
  isDemo: boolean;
}

export interface AreaDefinition {
  id: AreaId;
  name: string;
  sortOrder: number;
}

export interface ProductCatalogItem {
  id: string;
  name: string;
  category: 'Sushi y Rollos' | 'Mariscos' | 'Bebidas';
  /** Precio unitario en centavos MXN enteros */
  priceCents: number;
  description?: string;
}

export interface OrderItem {
  id: string;
  productId: string;
  name: string;
  /** Precio unitario congelado al agregar, en centavos MXN enteros */
  unitPriceCents: number;
  quantity: number;
  note: string;
  isDraft: boolean;
}

export interface ReservationSummary {
  guestName: string;
  timeLabel: string;
  partySize: number;
  note?: string;
}

export interface DiningTable {
  id: string;
  number: number;
  areaId: AreaId;
  capacity: number;
  shape: TableShape;
  size: TableSize;
  /** Posición fija en rejilla del plano (columnas 1-6, filas 1-4) */
  gridCol: number;
  gridRow: number;
  status: TableStatus;
  guests: number;
  waiterName: string | null;
  /** Minutos transcurridos en la sesión demo */
  elapsedMinutes: number | null;
  orderItems: OrderItem[];
  /** Descuento en centavos MXN enteros */
  discountCents: number;
  /** Propina sugerida o registrada por separado en centavos MXN enteros */
  tipCents: number;
  reservation: ReservationSummary | null;
  updatedAt: string;
}

export interface FloorState {
  version: number;
  branch: BranchInfo;
  areas: AreaDefinition[];
  tables: DiningTable[];
  catalog: ProductCatalogItem[];
  waiters: string[];
}

export interface FloorDataSource {
  load(): FloorState;
  save(state: FloorState): void;
  reset(): FloorState;
}

/**
 * Calcula subtotal de los artículos en centavos MXN enteros.
 */
export function calculateSubtotalCents(items: readonly OrderItem[]): number {
  return items.reduce((acc, item) => acc + item.unitPriceCents * item.quantity, 0);
}

/**
 * Calcula el total de consumo (subtotal - descuentos) sin sumar propina a ventas.
 */
export function calculateOrderTotalCents(table: Pick<DiningTable, 'orderItems' | 'discountCents'>): number {
  const subtotal = calculateSubtotalCents(table.orderItems);
  return Math.max(0, subtotal - Math.max(0, table.discountCents));
}

/**
 * Formatea centavos MXN enteros a moneda mexicana legible (ej. $335.00 o $335).
 */
export function formatMxn(cents: number, options?: { showDecimalsWhenWhole?: boolean }): string {
  const showDecimals = options?.showDecimalsWhenWhole ?? true;
  const isNegative = cents < 0;
  const absCents = Math.abs(Math.round(cents));
  const pesos = absCents / 100;
  const hasCents = absCents % 100 !== 0;

  const formatted = new Intl.NumberFormat('es-MX', {
    minimumFractionDigits: hasCents || showDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(pesos);

  return `${isNegative ? '−' : ''}$${formatted}`;
}
