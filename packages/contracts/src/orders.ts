import { calculateDiscountCents, type AppliedBenefit } from './index';
import type { PaymentMethod } from './cash';
import type { OrderCoupon } from './coupons';
import type { SalesChannel } from './catalog';
import type { DeliveryPoint } from './v4-logistics';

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

export type OrderPaymentStatus = 'pendiente' | 'parcial' | 'pagado' | 'reembolsado';

export const PAYMENT_STATUS_LABELS: Record<OrderPaymentStatus, string> = {
  pendiente: 'Pago pendiente',
  parcial: 'Pago parcial',
  pagado: 'Pagado',
  reembolsado: 'Reembolsado',
};

/** Cuenta terminada: ya no admite cobros, productos nuevos ni ocupa la mesa. */
export function isOrderSettled(order: { paymentStatus: string }): boolean {
  return order.paymentStatus === 'pagado' || order.paymentStatus === 'reembolsado';
}

/** Cuenta con productos que todavía se debe cobrar */
export function isOpenAccount(
  order: Pick<PersistedOrder, 'paymentStatus' | 'elaborationStatus' | 'items'>,
): boolean {
  return (
    !isOrderSettled(order) &&
    order.elaborationStatus !== 'cancelado' &&
    order.items.some((item) => item.elaborationStatus !== 'cancelado')
  );
}

export interface OrderLineItem {
  id: string;
  productId: string;
  /** Descripción congelada al momento de ordenar */
  name: string;
  /** Precio unitario congelado al momento de ordenar en centavos MXN enteros */
  unitPriceCents: number;
  quantity: number;
  note: string;
  /** Datos del catálogo para evaluar promociones por subcategoría */
  subcategory?: string | null;
  categoryId?: string | null;
  eligibleForPromos?: boolean;
  /** Precio del producto sin extras: es lo que cubre un regalo */
  minPriceCents?: number;
  prepAreaName: string;
  /** true = editable en borrador; false = congelada tras enviar ronda a cocina */
  isDraft: boolean;
  roundNumber: number | null;
  elaborationStatus: ElaborationStatus;
  sentAt: string | null;
  canceledAt: string | null;
  cancelReason: string | null;
  canceledBy: string | null;
  /** Insumos ya descontados del inventario por esta línea (id del insumo → cantidad base) */
  stockUsed?: Record<string, number>;
}

export interface KitchenTicketLine {
  lineItemId: string;
  name: string;
  quantity: number;
  note: string;
  /** Combo del que forma parte: sus demás piezas pueden salir de otras barras */
  combo?: string;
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
  /** Cliente registrado al que se le suman los puntos al cobrar */
  customerId?: string;
  phone?: string;
  /** Dirección completa, como se imprime y la ve el repartidor */
  address?: string;
  /** La misma dirección por partes, para poder editarla */
  addressParts?: OrderAddressParts;
  /** Punto que el cliente marcó en el mapa */
  location?: DeliveryPoint;
}

export interface OrderAddressParts {
  street: string;
  number: string;
  interior: string;
  neighborhood: string;
}

export function formatOrderAddress(parts: OrderAddressParts): string {
  const street = [parts.street.trim(), parts.number.trim()].filter(Boolean).join(' ');
  return [street, parts.interior.trim() && `Int. ${parts.interior.trim()}`, parts.neighborhood.trim()]
    .filter(Boolean)
    .join(', ');
}

/** Datos de envío de un pedido a domicilio */
export interface OrderDeliveryInfo {
  driverId: string | null;
  driverName: string | null;
  estimatedMinutes: number | null;
  comment: string;
  /** Salió del restaurante con el repartidor */
  dispatchedAt: string | null;
  deliveredAt: string | null;
  /** El cliente debe dar un código al recibir */
  pinRequired?: boolean;
}

/** Forma de pago acordada con el cliente; todavía no es un cobro */
export interface PlannedPayment {
  method: PaymentMethod;
  amountCents: number;
}

/** Quien puede llevar pedidos: personal con la app de repartidor o repartidores propios sin acceso */
export interface DeliveryDriverOption {
  id: string;
  name: string;
  hasApp: boolean;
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
  /** Cliente elegido al cobrar, aunque el pedido no lo tuviera */
  paidByCustomerId?: string;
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
  /** Motivo del descuento elegido al cobrar */
  discountReason?: string | null;
  coupon?: OrderCoupon | null;
  /** Código del enlace de campaña con el que llegó el cliente */
  campaign?: string;
  /** Costo de envío de la tienda en línea; no recibe descuentos */
  deliveryFeeCents?: number;
  /** Solo domicilio; los pedidos antiguos no lo tienen */
  delivery?: OrderDeliveryInfo | null;
  paymentPlan?: PlannedPayment[];
  /** Clave del enlace de seguimiento del cliente */
  trackingToken?: string;
  /** Cancelado que se quitó de las listas y del historial; se guarda para no repetir su folio */
  removedAt?: string;
  createdAt: string;
  updatedAt: string;
}

/** Cancelado y sin dinero de por medio: se puede quitar del historial */
export function isRemovableOrder(order: PersistedOrder): boolean {
  return (
    order.elaborationStatus === 'cancelado' &&
    order.paymentStatus === 'pendiente' &&
    order.items.every((i) => i.elaborationStatus === 'cancelado')
  );
}

/** Lista de precios que usa cada tipo de pedido tomado en el restaurante */
export const ORDER_PRICE_CHANNEL: Record<OrderChannel, SalesChannel> = {
  mesa: 'mesa',
  mostrador: 'mostrador',
  express: 'mostrador',
  para_llevar: 'mostrador',
  domicilio: 'mesa',
};

/** Etapa del pedido como la ven recepción y el cliente */
export type OrderStage =
  | 'pendiente'
  | 'en_preparacion'
  | 'listo'
  | 'enviado'
  | 'entregado'
  | 'cancelado';

export const ORDER_STAGE_LABELS: Record<OrderStage, string> = {
  pendiente: 'Pendiente',
  en_preparacion: 'En preparación',
  listo: 'Listo para entregar',
  enviado: 'Enviado',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

export function orderStage(
  order: Pick<PersistedOrder, 'elaborationStatus' | 'channel' | 'delivery'>,
): OrderStage {
  if (order.elaborationStatus === 'cancelado') return 'cancelado';
  if (order.channel === 'domicilio' && order.delivery) {
    if (order.delivery.deliveredAt) return 'entregado';
    if (order.delivery.dispatchedAt) return 'enviado';
    // Que cocina lo entregue a recepción no significa que el cliente lo recibió
    if (order.elaborationStatus === 'entregado') return 'listo';
  }
  if (order.elaborationStatus === 'borrador') return 'pendiente';
  if (order.elaborationStatus === 'enviado') return 'en_preparacion';
  return order.elaborationStatus;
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
 * Descuento efectivo del pedido (cupón, promoción N×M, porcentaje o monto fijo).
 */
export function calculatePersistedOrderDiscountCents(
  order: Pick<PersistedOrder, 'items' | 'discountCents' | 'appliedBenefit'>,
): number {
  return calculateDiscountCents({
    orderItems: order.items.filter((item) => item.elaborationStatus !== 'cancelado'),
    discountCents: order.discountCents,
    appliedBenefit: order.appliedBenefit ?? null,
  });
}

/**
 * Calcula total neto del pedido en centavos MXN enteros.
 */
export function calculatePersistedOrderTotalCents(order: PersistedOrder): number {
  const subtotal = calculatePersistedOrderSubtotalCents(order.items);
  return (
    Math.max(0, subtotal - calculatePersistedOrderDiscountCents(order)) +
    calculateOrderDeliveryFeeCents(order)
  );
}

/** El envío deja de cobrarse si se cancelan todos los productos */
export function calculateOrderDeliveryFeeCents(
  order: Pick<PersistedOrder, 'items' | 'deliveryFeeCents'>,
): number {
  return order.items.some((item) => item.elaborationStatus !== 'cancelado')
    ? (order.deliveryFeeCents ?? 0)
    : 0;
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
