export type CustomerGroup = 'nuevo' | 'frecuente' | 'vip' | 'corporativo';

export const CUSTOMER_GROUP_LABELS: Record<CustomerGroup, string> = {
  nuevo: 'Nuevo',
  frecuente: 'Frecuente',
  vip: 'VIP',
  corporativo: 'Corporativo',
};

export interface CustomerRecord {
  id: string;
  organizationId: string;
  name: string;
  phone: string;
  email: string;
  group: CustomerGroup;
  visitsCount: number;
  lastPurchaseAt: string | null;
  preferences: string;
  creditLimitCents: number;
  creditBalanceCents: number;
  pointsBalance: number;
  /** Porcentaje de descuento automático al cobrar a este cliente (0-100) */
  autoDiscountPercent?: number;
  assignedCoupons: string[];
  /** Premios canjeados con puntos; su código se usa una vez en Caja */
  rewardCoupons?: RewardCoupon[];
  /** MM-DD */
  birthday?: string | null;
  consentEmail: boolean;
  consentWhatsapp: boolean;
  consentSms: boolean;
  /** true = usuario dado de baja; queda excluido de TODAS las campañas */
  unsubscribed: boolean;
  unsubscribedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type LoyaltyLedgerType = 'acumulacion' | 'canje' | 'reversion_reembolso';

export interface LoyaltyPointEntry {
  id: string;
  organizationId: string;
  customerId: string;
  type: LoyaltyLedgerType;
  pointsDelta: number;
  reference: string;
  eventKey: string;
  createdAt: string;
}

export interface LoyaltyReward {
  id: string;
  name: string;
  pointsCost: number;
  rewardType: 'producto_gratis' | 'descuento_fijo';
  productId: string | null;
  discountCents: number;
  active: boolean;
}

export type RewardCoupon = Pick<
  LoyaltyReward,
  'name' | 'rewardType' | 'productId' | 'discountCents'
> & { code: string };

export interface LoyaltyProgramConfig {
  organizationId: string;
  enabled: boolean;
  /** Por cada cuántos pesos MXN de venta neta se otorga 1 punto (ej. 10 = $10 MXN -> 1 pt) */
  pesosPerPoint: number;
  rewards: LoyaltyReward[];
  updatedAt: string;
}

export type ReservationStatus =
  | 'confirmada'
  | 'lista_espera'
  | 'llegada'
  | 'cancelada'
  | 'ausencia';

export const RESERVATION_STATUS_LABELS: Record<ReservationStatus, string> = {
  confirmada: 'Confirmada',
  lista_espera: 'Lista de espera',
  llegada: 'Llegó (en mesa)',
  cancelada: 'Cancelada',
  ausencia: 'No se presentó',
};

export interface WhatsappDelivery {
  status: 'enviado' | 'fallido' | 'sin_conexion' | 'sin_telefono';
  at: string;
  /** Por qué no se envió */
  detail?: string;
}

export interface ReservationRecord {
  id: string;
  organizationId: string;
  branchId: string;
  dateLocal: string; // YYYY-MM-DD
  timeLocal: string; // HH:mm
  durationMinutes: number;
  partySize: number;
  areaId: string;
  tableId: string | null;
  tableNumber: number | null;
  customerId: string | null;
  customerName: string;
  customerPhone: string;
  notes: string;
  status: ReservationStatus;
  reminderSent: boolean;
  linkedOrderId: string | null;
  source: 'manual' | 'portal_web';
  /** Confirmación automática por WhatsApp */
  whatsapp?: WhatsappDelivery;
  createdAt: string;
  updatedAt: string;
}

export function timeToMinutes(hhmm: string): number {
  const [hRaw, mRaw] = hhmm.split(':');
  const h = Number.parseInt(hRaw ?? '0', 10) || 0;
  const m = Number.parseInt(mRaw ?? '0', 10) || 0;
  return h * 60 + m;
}

export function reservationIntervalsOverlap(
  startA: string,
  durationA: number,
  startB: string,
  durationB: number,
): boolean {
  const a0 = timeToMinutes(startA);
  const a1 = a0 + Math.max(15, durationA);
  const b0 = timeToMinutes(startB);
  const b1 = b0 + Math.max(15, durationB);
  return a0 < b1 && b0 < a1;
}

/**
 * Genera el código determinista escaneable en QR para la tarjeta virtual de lealtad del cliente.
 */
export function buildLoyaltyCardCode(customerId: string): string {
  const clean = customerId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const suffix = clean.slice(-8).padStart(6, '0');
  return `MN-CLUB-${suffix}`;
}
