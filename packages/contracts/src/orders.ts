import type { AppliedBenefit } from './index';

export type OrderChannel =
  | 'mesa'
  | 'mostrador'
  | 'express'
  | 'para_llevar'
  | 'domicilio';

export const ORDER_CHANNEL_LABELS: Record<OrderChannel, string> = {
  mesa: 'Mesa',
  mostrador: 'Mostrador',
  express: 'Express',
  para_llevar: 'Para llevar',
  domicilio: 'Domicilio',
};

export type ElaborationStatus =
  | 'borrador'
  | 'enviado'
  | 'en_preparacion'
  | 'listo'
  | 'entregado'
  | 'cancelado';

export const ELABORATION_LABELS: Record<ElaborationStatus, string> = {
  borrador: 'En borrador',
  enviado: 'Enviado a cocina',
  en_preparacion: 'En preparación',
  listo: 'Listo',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

export type OrderPaymentStatus = 'pendiente' | 'parcial' | 'pagado';

export const PAYMENT_STATUS_LABELS: Record<OrderPaymentStatus, string> = {
  pendiente: 'Pago pendiente',
  parcial: 'Pago parcial',
  pagado: 'Pagado',
};

export interface OrderLineItem {
  id: string;
  productId: string;
  /** Descripción congelada al momento de ordenar */
  name: string;
  /** Precio unitario congelado al momento de ordenar en centavos MXN enteros */
  unitPriceCents: number;
  quantity: number;
  note: string;
  prepAreaName: string;
  /** true = editable en borrador; false = congelada tras enviar ronda a cocina */
  isDraft: boolean;
  roundNumber: number | null;
  elaborationStatus: ElaborationStatus;
  sentAt: string | null;
  canceledAt: string | null;
  cancelReason: string | null;
  canceledBy: string | null;
}

export interface KitchenTicketLine {
  lineItemId: string;
  name: string;
  quantity: number;
  note: string;
}

export interface KitchenTicket {
  id: string;
  organizationId: string;
  branchId: string;
  orderId: string;
  channel: OrderChannel;
  tableNumber: number | null;
  roundNumber: number;
  stationName: string;
  items: KitchenTicketLine[];
  createdBy: string;
  createdAt: string;
}

export interface OrderCorrectionMovement {
  id: string;
  orderId: string;
  lineItemId: string;
  lineName: string;
  type: 'cancelacion' | 'correccion';
  quantityDelta: number;
  amountDeltaCents: number;
  reason: string;
  authorizedBy: string;
  createdAt: string;
}

export interface OrderCustomerInfo {
  name: string;
  phone?: string;
  address?: string;
}

export interface PersistedOrder {
  id: string;
  folio: string;
  organizationId: string;
  branchId: string;
  channel: OrderChannel;
  tableId: string | null;
  tableNumber: number | null;
  guests: number;
  waiterName: string;
  /** Etiqueta rápida de venta (ej. VIP, Cumpleaños, Sin picante) */
  tag?: string | null;
  customer: OrderCustomerInfo | null;
  /** Control de concurrencia optimista */
  version: number;
  elaborationStatus: ElaborationStatus;
  paymentStatus: OrderPaymentStatus;
  roundsSent: number;
  items: OrderLineItem[];
  kitchenTickets: KitchenTicket[];
  corrections: OrderCorrectionMovement[];
  discountCents: number;
  appliedBenefit?: AppliedBenefit | null;
  createdAt: string;
  updatedAt: string;
}

export interface SplitPart {
  index: number;
  label: string;
  amountCents: number;
  itemNames?: string[];
}

/**
 * Calcula subtotal activo del pedido excluyendo líneas canceladas.
 */
export function calculatePersistedOrderSubtotalCents(
  items: readonly OrderLineItem[],
): number {
  return items.reduce((sum, item) => {
    if (item.elaborationStatus === 'cancelado') return sum;
    return sum + item.unitPriceCents * item.quantity;
  }, 0);
}

/**
 * Calcula total neto del pedido en centavos MXN enteros.
 */
export function calculatePersistedOrderTotalCents(order: PersistedOrder): number {
  const subtotal = calculatePersistedOrderSubtotalCents(order.items);
  let discount = Math.max(0, order.discountCents);
  if (order.appliedBenefit?.percent) {
    discount = Math.round((subtotal * order.appliedBenefit.percent) / 100);
  } else if (order.appliedBenefit?.fixedCents) {
    discount = order.appliedBenefit.fixedCents;
  }
  return Math.max(0, subtotal - Math.min(subtotal, discount));
}

/**
 * Reparto determinista de centavos entre N personas (ej. $100 / 3 -> $33.34, $33.33, $33.33).
 */
export function splitAmountEvenlyCents(totalCents: number, people: number): SplitPart[] {
  const count = Math.max(1, Math.floor(people));
  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;

  return Array.from({ length: count }, (_, idx) => ({
    index: idx + 1,
    label: `Persona ${idx + 1}`,
    amountCents: base + (idx < remainder ? 1 : 0),
  }));
}
