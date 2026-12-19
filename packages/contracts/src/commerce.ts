export interface DeliveryZoneConfig {
  id: string;
  name: string;
  zipCodes: string[];
  minOrderCents: number;
  deliveryFeeCents: number;
  etaMinutes: number;
}

export type ExternalDeliveryProvider =
  | 'uber_direct'
  | 'uber_eats'
  | 'didi_food'
  | 'rappi';

export const EXTERNAL_PROVIDER_LABELS: Record<ExternalDeliveryProvider, string> = {
  uber_direct: 'Uber Direct',
  uber_eats: 'Uber Eats',
  didi_food: 'DiDi Food',
  rappi: 'Rappi',
};

export interface ExternalDeliveryConnectorState {
  provider: ExternalDeliveryProvider;
  enabled: boolean;
  accessVerified: boolean;
  coverageVerified: boolean;
  authorizedTestsPassed: boolean;
  statusLabel: string;
}

export type StorefrontPaymentMethod =
  | 'efectivo_entrega'
  | 'mercadopago'
  | 'stripe';

export interface StorefrontPaymentMethodsInfo {
  cashOnDelivery: boolean;
  mercadoPagoEnabled: boolean;
  mercadoPagoPublicKey: string | null;
  stripeEnabled: boolean;
  stripePublishableKey: string | null;
}

export interface StorefrontConfig {
  organizationId: string;
  branchId: string;
  slug: string;
  subdomain: string;
  customDomain: string | null;
  customDomainVerified: boolean;
  brandTitle: string;
  scheduleLabel: string;
  allowScheduledOrders: boolean;
  pickupEnabled: boolean;
  deliveryZones: DeliveryZoneConfig[];
  connectors: ExternalDeliveryConnectorState[];
  updatedAt: string;
}

export interface TableQrSession {
  id: string;
  organizationId: string;
  branchId: string;
  tableId: string;
  tableNumber: number;
  token: string;
  expiresAt: string;
  active: boolean;
  validatedByStaff: boolean;
  billRequested: boolean;
  createdAt: string;
}

export interface OwnDriverRecord {
  id: string;
  organizationId: string;
  branchId: string;
  name: string;
  phone: string;
  vehicle: string;
  active: boolean;
}

export interface DeliveryAssignmentRecord {
  id: string;
  organizationId: string;
  branchId: string;
  orderId: string;
  orderFolio: string;
  driverId: string;
  driverName: string;
  address: string;
  status: 'asignado' | 'en_camino' | 'entregado';
  trackingToken: string;
  assignedAt: string;
  updatedAt: string;
}

export interface StorefrontQuoteResponse {
  inCoverage: boolean;
  offerPickup: boolean;
  zoneName: string | null;
  minOrderCents: number;
  deliveryFeeCents: number;
  subtotalServerCents: number;
  totalServerCents: number;
  meetsMinimum: boolean;
  unavailableProducts: string[];
  message: string;
}
