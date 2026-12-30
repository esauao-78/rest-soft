import type { StoreDesign } from './store-design';
import type { PromotionGift } from './index';
import type { StoreListing } from './store-directory';

export interface DeliveryZoneConfig {
  id: string;
  name: string;
  /** Dónde está la zona; solo ayuda a buscar colonias, la cobertura la deciden los códigos */
  state?: string;
  city?: string;
  zipCodes: string[];
  /** Entrega en todo el municipio: `zipCodes` son los que tiene el mapa */
  wholeCity?: boolean;
  /** Con todo el municipio: tres primeros números cuyos códigos son todos de ahí, aunque no estén en el mapa */
  zipPrefixes?: string[];
  minOrderCents: number;
  deliveryFeeCents: number;
  etaMinutes: number;
}

/** Zona que entrega en ese código postal; una zona con códigos propios va antes que la del municipio */
export function findDeliveryZone(
  zones: readonly DeliveryZoneConfig[],
  zip: string,
): DeliveryZoneConfig | null {
  if (!/^\d{5}$/.test(zip)) return null;
  return (
    zones.find((z) => !z.wholeCity && z.zipCodes.includes(zip)) ??
    zones.find(
      (z) =>
        z.wholeCity && (z.zipCodes.includes(zip) || z.zipPrefixes?.includes(zip.slice(0, 3))),
    ) ??
    null
  );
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
  /** Cobro de prueba: no mueve dinero real */
  mercadoPagoTest?: boolean;
  stripeEnabled: boolean;
  stripePublishableKey: string | null;
}

/** Cuenta de Mercado Pago del restaurante; sus permisos se guardan cifrados aparte */
export interface StoreMercadoPagoConnection {
  sellerId: string;
  accountName: string;
  test: boolean;
  connectedAt: string;
  connectedBy: string;
  expiresAt: string;
  /** Mercado Pago dejó de aceptar los permisos: el Dueño debe conectar de nuevo */
  needsReconnect: boolean;
  /** false mientras se desconecta y terminan los pagos en curso */
  accepting: boolean;
  refreshTriedAt?: string;
}

export type StorePaymentStatus =
  | 'pending'
  | 'expired'
  | 'paid'
  /** Pago recibido sin poder crear el pedido: el dinero se está devolviendo */
  | 'refund_due'
  | 'returned'
  | 'refunded'
  /** Requiere que el restaurante lo revise en Mercado Pago */
  | 'review';

export interface StorePaymentIssue {
  id: string;
  amountCents: number;
  status: StorePaymentStatus;
  detail: string;
  createdAt: string;
}

export interface StorePaymentsOverview {
  mode: 'off' | 'test' | 'live';
  /** La tienda ofrece hoy el pago en línea */
  active: boolean;
  connection: StoreMercadoPagoConnection | null;
  issues: StorePaymentIssue[];
}

/** Lo que ve el cliente al volver de Mercado Pago */
export interface StorePaymentPublicState {
  status: StorePaymentStatus;
  message: string;
  amountCents: number;
  /** Para intentar el mismo pago otra vez */
  url: string | null;
  trackingToken: string | null;
}

/** Cómo encontrar al restaurante; se muestra en su tienda en línea */
export interface StoreContact {
  phone: string;
  whatsapp: string;
  /** Texto con el que el cliente abre el chat; vacío usa uno general */
  whatsappMessage: string;
  address: string;
  /** Direcciones completas `https://…` */
  facebook: string;
  instagram: string;
  /** Página donde el cliente factura si no usa la de Restia */
  invoiceUrl: string;
}

export const EMPTY_STORE_CONTACT: StoreContact = {
  phone: '',
  whatsapp: '',
  whatsappMessage: '',
  address: '',
  facebook: '',
  instagram: '',
  invoiceUrl: '',
};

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
  /** Aspecto publicado; sin él se muestra el diseño de Restia */
  design?: StoreDesign | null;
  contact?: StoreContact;
  /** App de restaurantes y horario; sin él no aparece y recibe pedidos a cualquier hora */
  listing?: StoreListing;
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
  /** Promoción de la tienda ya restada del total; una api anterior no la envía */
  discountCents?: number;
  discountLabel?: string | null;
  /** Regalo ganado que todavía no está en el pedido */
  pendingGift?:
    | (Pick<PromotionGift, 'productId' | 'categories' | 'subcategories'> & {
        name: string;
        label: string;
        quantity: number;
      })
    | null;
  totalServerCents: number;
  meetsMinimum: boolean;
  unavailableProducts: string[];
  message: string;
}
