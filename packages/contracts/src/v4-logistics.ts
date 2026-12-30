import type { PaymentMethod } from './cash';

export interface GeoPoint {
  lat: number;
  lng: number;
}

/** Punto en el mapa; `approximate` cuando se dedujo de la dirección escrita */
export interface DeliveryPoint extends GeoPoint {
  approximate?: boolean;
}

/** Descarta lo que no sea un punto dentro de México */
export function cleanPoint(value: unknown): GeoPoint | null {
  const point = value as Partial<GeoPoint> | null | undefined;
  if (typeof point?.lat !== 'number' || typeof point.lng !== 'number') return null;
  const inMexico = point.lat > 14 && point.lat < 33 && point.lng > -119 && point.lng < -86;
  return inMexico
    ? { lat: Number(point.lat.toFixed(6)), lng: Number(point.lng.toFixed(6)) }
    : null;
}

/** Distancia en línea recta */
export function distanceKm(a: GeoPoint, b: GeoPoint): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h));
}

/** Con lo que un repartidor puede cobrar en la puerta */
export const DELIVERY_PAYMENT_METHODS = [
  'efectivo',
  'tarjeta_debito',
  'tarjeta_credito',
  'transferencia',
] as const satisfies readonly PaymentMethod[];

export const DEFAULT_PREP_MINUTES = 20;

export type LogisticsOrderStage =
  | 'recibido'
  | 'en_preparacion'
  | 'listo_para_despacho'
  | 'en_entrega'
  | 'entregado'
  | 'incidencia';

export interface LogisticsBranchPolicy {
  branchId: string;
  requireDeliveryPin: boolean;
  maxPinAttempts: number;
  allowMultiStopRoutes: boolean;
  shadowEtaEnabled: boolean;
  /** Dónde está el restaurante: de ahí salen las rutas */
  origin?: GeoPoint | null;
  /** Minutos que tarda cocina normalmente; se le muestra al cliente */
  prepMinutes?: number;
  updatedAt: string;
}

export interface DeliveryTripRecord {
  id: string;
  organizationId: string;
  branchId: string;
  orderId: string;
  orderFolio: string;
  driverUserId: string;
  driverName: string;
  stage: LogisticsOrderStage;
  routeId: string | null;
  stopIndex: number;
  customerAddress: string;
  dispatchedBy: string;
  dispatchedAt: string;
  deliveredAt: string | null;
  /** Último punto GPS temporal — se borra automáticamente al cerrar o cancelar el viaje */
  lastLocation: {
    lat: number;
    lng: number;
    accuracyMeters: number;
    measuredAt: string;
    seq: number;
  } | null;
  pinRequired: boolean;
  pinAttempts: number;
  pinLocked: boolean;
  incidentReason: string | null;
  destination?: DeliveryPoint | null;
  /** Ya tiene lugar en la ruta; un viaje nuevo hace que se calcule otra vez */
  routed?: boolean;
  /** Cómo dijo el repartidor que le pagaron */
  collectedMethod?: PaymentMethod | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryRouteRecord {
  id: string;
  organizationId: string;
  branchId: string;
  driverUserId: string;
  driverName: string;
  status: 'activa' | 'completada' | 'cancelada';
  activeStopIndex: number;
  stops: Array<{
    stopIndex: number;
    tripId: string;
    orderId: string;
    orderFolio: string;
    status: 'pendiente' | 'en_curso' | 'entregado' | 'incidencia';
  }>;
  estimatedDistanceKm: number;
  estimatedDurationMin: number;
  createdAt: string;
}

export interface DeliveryPath {
  line: Array<[lat: number, lng: number]>;
  minutes: number;
  km: number;
  /** Falso: línea recta y tiempo aproximado */
  byStreets: boolean;
}

export interface DriverStop {
  tripId: string;
  orderId: string;
  folio: string;
  customerName: string;
  phone: string | null;
  address: string;
  comment: string;
  destination: DeliveryPoint | null;
  items: Array<{ name: string; quantity: number }>;
  /** Lo que falta por cobrar al entregar */
  dueCents: number;
  suggestedMethod: PaymentMethod;
  pinRequired: boolean;
}

/** Entrega terminada cuyo dinero todavía no llega a caja */
export interface DriverCollection {
  orderId: string;
  folio: string;
  customerName: string;
  deliveredAt: string | null;
  amountCents: number;
  method: PaymentMethod;
}

export interface DriverCashSummary {
  driverUserId: string;
  driverName: string;
  collections: DriverCollection[];
  /** Solo efectivo */
  cashCents: number;
}

export interface DriverRun {
  isDriver: boolean;
  driverName: string;
  origin: GeoPoint | null;
  /** Ciudad de las zonas de entrega, para ubicar direcciones escritas */
  place: { city: string; state: string } | null;
  stops: DriverStop[];
  path: DeliveryPath | null;
  /** Asignados que todavía no salen del restaurante */
  upcoming: Array<{ orderId: string; folio: string; address: string; ready: boolean }>;
  deliveredToday: number;
  cash: DriverCashSummary;
}

/** Lo que ve el cliente mientras su pedido va en camino */
export interface LiveDelivery {
  /** Entregas que el repartidor hace antes de la suya */
  stopsAhead: number;
  destination: DeliveryPoint | null;
  driver: (GeoPoint & { measuredAt: string }) | null;
  path: DeliveryPath | null;
}

export interface DriverRecommendation {
  driverUserId: string;
  driverName: string;
  available: boolean;
  activeTrips: number;
  maxCapacity: number;
  etaMinutes: number | null;
  distanceLabel: string;
  score: number;
  reason: string;
}

export interface DriverSettlementRecord {
  id: string;
  organizationId: string;
  branchId: string;
  driverUserId: string;
  driverName: string;
  shiftDate: string;
  openingFundCents: number;
  cashCollectedCents: number;
  cardCollectedCents: number;
  transferCollectedCents: number;
  prepaidOrdersCents: number;
  cashRefundsCents: number;
  authorizedExpensesCents: number;
  priorRemittancesCents: number;
  tipsCents: number;
  commissionCents: number;
  expectedCashCents: number;
  declaredCashCents: number;
  differenceCents: number;
  status: 'cerrado';
  closedBy: string;
  closedAt: string;
  idempotencyKey: string;
  /** Cortes que registran el cobro en caja; los anteriores se capturaban a mano */
  cashSessionId?: string;
  orders?: Array<{ orderId: string; folio: string; method: PaymentMethod; amountCents: number }>;
}

export interface OrderServiceReviewRecord {
  id: string;
  organizationId: string;
  branchId: string;
  orderId: string;
  orderFolio: string;
  foodScore: number;
  presentationScore: number;
  punctualityScore: number;
  deliveryScore: number | null;
  comment: string;
  recoveryCaseId: string | null;
  createdAt: string;
}

export interface ServiceRecoveryCaseRecord {
  id: string;
  organizationId: string;
  branchId: string;
  orderId: string;
  orderFolio: string;
  reviewId: string;
  stageCause: 'comida' | 'presentacion' | 'puntualidad' | 'reparto';
  priority: 'alta' | 'media';
  status: 'abierto' | 'en_seguimiento' | 'resuelto';
  createdAt: string;
}

export interface PushNotificationInboxItem {
  id: string;
  organizationId: string;
  branchId: string;
  recipientId: string;
  eventKey: string;
  title: string;
  body: string;
  stage: string;
  read: boolean;
  provider: 'inbox_local' | 'fcm_sandbox' | 'web_push_sandbox';
  createdAt: string;
}

export interface ShadowEtaEvaluation {
  branchId: string;
  sampleSize: number;
  sufficientData: boolean;
  mode: 'manual_base' | 'shadow_evaluating';
  basePrepMinutes: number;
  predictedQueueMinutes: number;
  predictedDispatchMinutes: number;
  predictedTransitMinutes: number;
  projectedReadyMinutes: number;
  projectedDeliveryMinutes: number;
  maeMinutes: number | null;
  biasMinutes: number | null;
}
