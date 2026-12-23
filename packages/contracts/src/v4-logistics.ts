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
