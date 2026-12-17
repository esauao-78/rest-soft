import type { KitchenTicketLine, OrderChannel } from './orders';

export type KdsTicketStatus =
  | 'pendiente'
  | 'en_preparacion'
  | 'listo'
  | 'entregado'
  | 'cancelado';

export type KdsStationKind = 'cocina' | 'barra' | 'postres' | 'otro';

export const KDS_STATUS_LABELS: Record<KdsTicketStatus, string> = {
  pendiente: 'Pendiente',
  en_preparacion: 'En preparación',
  listo: 'Listo',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

export const KDS_ALLOWED_TRANSITIONS: Record<
  KdsTicketStatus,
  readonly KdsTicketStatus[]
> = {
  pendiente: ['en_preparacion', 'cancelado'],
  en_preparacion: ['listo', 'cancelado'],
  listo: ['entregado', 'en_preparacion'],
  entregado: [],
  cancelado: [],
};

export interface KdsTicketLineItem extends KitchenTicketLine {
  canceled?: boolean;
  cancelReason?: string | null;
}

export interface KdsTicket {
  id: string;
  organizationId: string;
  branchId: string;
  orderId: string;
  orderFolio: string;
  channel: OrderChannel;
  tableNumber: number | null;
  roundNumber: number;
  stationName: string;
  stationKind: KdsStationKind;
  status: KdsTicketStatus;
  version: number;
  items: KdsTicketLineItem[];
  createdBy: string;
  createdAt: string;
  startedAt: string | null;
  readyAt: string | null;
  deliveredAt: string | null;
  updatedAt: string;
}

export interface WaiterNotification {
  id: string;
  organizationId: string;
  branchId: string;
  orderId: string;
  orderFolio: string;
  tableNumber: number | null;
  stationName: string;
  orderFullyReady: boolean;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface OutboxEvent {
  id: string;
  organizationId: string;
  branchId: string;
  eventType:
    | 'kds.ticket_created'
    | 'kds.ticket_updated'
    | 'kds.order_ready'
    | 'kds.line_canceled';
  payload: Record<string, unknown>;
  status: 'pending' | 'delivered' | 'failed';
  attempts: number;
  createdAt: string;
  deliveredAt: string | null;
}
