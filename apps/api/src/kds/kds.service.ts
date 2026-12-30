import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Subject, type Observable } from 'rxjs';
import {
  KDS_ALLOWED_TRANSITIONS,
  type KdsStationKind,
  type KdsTicket,
  type KdsTicketStatus,
  type KitchenTicket,
  type OrderChannel,
  type OutboxEvent,
  type PersistedOrder,
  type WaiterNotification,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';

export interface KdsStreamMessage {
  type: 'snapshot_refresh' | 'ticket_created' | 'ticket_updated' | 'notification';
  serverTime: string;
  ticketId?: string;
}

@Injectable()
export class KdsService {
  private readonly streams = new Map<string, Subject<KdsStreamMessage>>();

  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
  ) {}

  private getStreamKey(organizationId: string, branchId: string): string {
    return `${organizationId}::${branchId}`;
  }

  getBranchStream(
    organizationId: string,
    branchId: string,
  ): Observable<KdsStreamMessage> {
    const key = this.getStreamKey(organizationId, branchId);
    let subject = this.streams.get(key);
    if (!subject) {
      subject = new Subject<KdsStreamMessage>();
      this.streams.set(key, subject);
    }
    return subject.asObservable();
  }

  private broadcast(
    organizationId: string,
    branchId: string,
    type: KdsStreamMessage['type'],
    ticketId?: string,
  ): void {
    const subject = this.streams.get(this.getStreamKey(organizationId, branchId));
    if (subject) {
      subject.next({
        type,
        serverTime: new Date().toISOString(),
        ticketId,
      });
    }
  }

  private resolveStationKind(
    organizationId: string,
    branchId: string,
    stationName: string,
  ): KdsStationKind {
    const config = this.store.getBranchConfig(organizationId, branchId);
    const match = config.prepAreas.find(
      (p) => p.name.toLowerCase() === stationName.toLowerCase(),
    );
    if (match) return match.kind;
    if (stationName.toLowerCase().includes('bebida') || stationName.toLowerCase().includes('bar')) {
      return 'barra';
    }
    return 'cocina';
  }

  private recordOutbox(
    organizationId: string,
    branchId: string,
    eventType: OutboxEvent['eventType'],
    payload: Record<string, unknown>,
  ): void {
    const db = this.store.getRawDatabase();
    db.outboxEvents.unshift({
      id: `outbox-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      organizationId,
      branchId,
      eventType,
      payload,
      status: 'delivered',
      attempts: 1,
      createdAt: new Date().toISOString(),
      deliveredAt: new Date().toISOString(),
    });
    if (db.outboxEvents.length > 200) {
      db.outboxEvents = db.outboxEvents.slice(0, 200);
    }
  }

  registerTicketsFromRound(
    order: PersistedOrder,
    tickets: readonly KitchenTicket[],
  ): KdsTicket[] {
    if (tickets.length === 0) return [];
    const db = this.store.getRawDatabase();
    const existing = db.kdsTicketsByBranch[order.branchId] ?? [];
    const now = new Date().toISOString();

    const created: KdsTicket[] = tickets.map((tkt) => ({
      id: tkt.id,
      organizationId: order.organizationId,
      branchId: order.branchId,
      orderId: order.id,
      orderFolio: order.folio,
      channel: order.channel,
      tableNumber: order.tableNumber,
      roundNumber: tkt.roundNumber,
      stationName: tkt.stationName,
      stationKind: this.resolveStationKind(
        order.organizationId,
        order.branchId,
        tkt.stationName,
      ),
      status: 'pendiente',
      version: 1,
      items: tkt.items.map((item) => ({
        ...item,
        canceled: false,
        cancelReason: null,
      })),
      createdBy: tkt.createdBy,
      createdAt: tkt.createdAt,
      startedAt: null,
      readyAt: null,
      deliveredAt: null,
      updatedAt: now,
    }));

    db.kdsTicketsByBranch[order.branchId] = [...created, ...existing];
    for (const kdsTicket of created) {
      this.recordOutbox(order.organizationId, order.branchId, 'kds.ticket_created', {
        ticketId: kdsTicket.id,
        orderId: order.id,
        stationKind: kdsTicket.stationKind,
      });
      this.broadcast(
        order.organizationId,
        order.branchId,
        'ticket_created',
        kdsTicket.id,
      );
    }
    this.store.persistAndAudit();
    return created;
  }

  syncCanceledLine(
    order: PersistedOrder,
    lineItemId: string,
    reason: string,
  ): void {
    const db = this.store.getRawDatabase();
    const list = db.kdsTicketsByBranch[order.branchId] ?? [];
    const now = new Date().toISOString();
    let changed = false;

    for (const ticket of list) {
      if (ticket.orderId !== order.id) continue;
      // Un combo puede tener varias piezas de la misma línea en una barra
      const lines = ticket.items.filter((i) => i.lineItemId === lineItemId);
      if (lines.length === 0) continue;

      for (const line of lines) {
        line.canceled = true;
        line.cancelReason = reason;
      }
      ticket.version += 1;
      ticket.updatedAt = now;

      const allCanceled = ticket.items.every((i) => i.canceled);
      if (allCanceled && ticket.status !== 'entregado') {
        ticket.status = 'cancelado';
      }

      changed = true;
      this.recordOutbox(order.organizationId, order.branchId, 'kds.line_canceled', {
        ticketId: ticket.id,
        lineItemId,
        reason,
      });
      this.broadcast(
        order.organizationId,
        order.branchId,
        'ticket_updated',
        ticket.id,
      );
    }

    if (changed) {
      this.recomputeOrderStatus(order.organizationId, order.branchId, order.id);
      this.store.persistAndAudit();
    }
  }

  listTickets(
    organizationId: string,
    branchId: string,
    filters?: {
      stationKind?: KdsStationKind | 'todas';
      channel?: OrderChannel | 'todos';
      includeHistory?: boolean;
    },
  ): {
    serverTime: string;
    tickets: KdsTicket[];
    notifications: WaiterNotification[];
  } {
    const db = this.store.getRawDatabase();
    let tickets = (db.kdsTicketsByBranch[branchId] ?? []).filter(
      (t) => t.organizationId === organizationId,
    );

    if (filters?.stationKind && filters.stationKind !== 'todas') {
      tickets = tickets.filter((t) => t.stationKind === filters.stationKind);
    }
    if (filters?.channel && filters.channel !== 'todos') {
      tickets = tickets.filter((t) => t.channel === filters.channel);
    }
    if (!filters?.includeHistory) {
      tickets = tickets.filter(
        (t) => t.status !== 'entregado' && t.status !== 'cancelado',
      );
    }

    const notifications = (db.notificationsByBranch[branchId] ?? []).filter(
      (n) => n.organizationId === organizationId,
    );

    return {
      serverTime: new Date().toISOString(),
      tickets,
      notifications: notifications.slice(0, 30),
    };
  }

  updateTicketStatus(
    organizationId: string,
    branchId: string,
    ticketId: string,
    input: {
      status: KdsTicketStatus;
      expectedVersion: number;
      expectedStationKind?: KdsStationKind;
    },
    actor: { userId: string; fullName: string },
  ): { ticket: KdsTicket; orderElaborationStatus: string | null } {
    const db = this.store.getRawDatabase();
    const list = db.kdsTicketsByBranch[branchId] ?? [];
    const ticket = list.find(
      (t) => t.id === ticketId && t.organizationId === organizationId,
    );
    if (!ticket) {
      throw new NotFoundException('Comanda de cocina no encontrada en esta sucursal.');
    }

    if (
      input.expectedStationKind &&
      ticket.stationKind !== input.expectedStationKind
    ) {
      throw new ForbiddenException(
        `Esta comanda pertenece a la estación ${ticket.stationKind}, no a ${input.expectedStationKind}.`,
      );
    }

    if (input.expectedVersion !== ticket.version) {
      throw new ConflictException(
        `Conflicto de versión en comanda: esperada ${input.expectedVersion}, actual ${ticket.version}.`,
      );
    }

    const allowed = KDS_ALLOWED_TRANSITIONS[ticket.status];
    if (!allowed.includes(input.status)) {
      throw new BadRequestException(
        `Transición no permitida de «${ticket.status}» a «${input.status}».`,
      );
    }

    const now = new Date().toISOString();
    ticket.status = input.status;
    ticket.version += 1;
    ticket.updatedAt = now;
    if (input.status === 'en_preparacion' && !ticket.startedAt) {
      ticket.startedAt = now;
    }
    if (input.status === 'listo') {
      ticket.readyAt = now;
    }
    if (input.status === 'entregado') {
      ticket.deliveredAt = now;
    }

    const orderStatus = this.recomputeOrderStatus(
      organizationId,
      branchId,
      ticket.orderId,
    );

    // Emitir aviso al mesero al marcar listo
    if (input.status === 'listo') {
      const fullyReady = orderStatus === 'listo' || orderStatus === 'entregado';
      const mesaLabel = ticket.tableNumber ? `Mesa ${ticket.tableNumber}` : ticket.channel;
      const notif: WaiterNotification = {
        id: `notif-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        organizationId,
        branchId,
        orderId: ticket.orderId,
        orderFolio: ticket.orderFolio,
        tableNumber: ticket.tableNumber,
        stationName: ticket.stationName,
        orderFullyReady: fullyReady,
        message: [
          fullyReady
            ? `Pedido ${ticket.orderFolio} (${mesaLabel}) COMPLETAMENTE LISTO para entregar.`
            : `${ticket.stationName} terminó Ronda #${ticket.roundNumber} de ${ticket.orderFolio} (${mesaLabel}).`,
          ...this.comboPickup(list, ticket),
        ].join(' '),
        read: false,
        createdAt: now,
      };
      const prevNotifs = db.notificationsByBranch[branchId] ?? [];
      db.notificationsByBranch[branchId] = [notif, ...prevNotifs].slice(0, 50);

      this.recordOutbox(organizationId, branchId, 'kds.order_ready', {
        orderId: ticket.orderId,
        ticketId: ticket.id,
        fullyReady,
      });
    } else {
      this.recordOutbox(organizationId, branchId, 'kds.ticket_updated', {
        ticketId: ticket.id,
        status: ticket.status,
      });
    }

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'kds.ticket_status_updated',
      targetType: 'kds_ticket',
      targetId: ticket.id,
      reason: `Comanda ${ticket.stationName} Ronda #${ticket.roundNumber} -> ${ticket.status}`,
    });

    this.broadcast(organizationId, branchId, 'ticket_updated', ticket.id);
    return { ticket, orderElaborationStatus: orderStatus };
  }

  /** Dónde recoger cada combo de la comanda y qué barras faltan por terminar */
  private comboPickup(tickets: readonly KdsTicket[], ready: KdsTicket): string[] {
    const combosOf = (t: KdsTicket) => t.items.flatMap((i) => (i.combo && !i.canceled ? [i.combo] : []));
    const round = tickets.filter(
      (t) =>
        t.orderId === ready.orderId &&
        t.roundNumber === ready.roundNumber &&
        t.status !== 'cancelado',
    );
    return [...new Set(combosOf(ready))].flatMap((combo) => {
      const stations = round.filter((t) => combosOf(t).includes(combo));
      if (stations.length < 2) return [];
      const missing = stations.filter((t) => t.status !== 'listo' && t.status !== 'entregado');
      const names = (missing.length > 0 ? missing : stations).map((t) => t.stationName).join(', ');
      return [missing.length > 0 ? `${combo}: falta ${names}.` : `${combo} completo: recoge en ${names}.`];
    });
  }

  /** Cierra de una vez las comandas del pedido cuando recepción lo adelanta */
  finishOrderTickets(order: PersistedOrder, status: 'listo' | 'entregado'): void {
    const now = new Date().toISOString();
    const tickets = (this.store.getRawDatabase().kdsTicketsByBranch[order.branchId] ?? []).filter(
      (t) =>
        t.orderId === order.id &&
        t.organizationId === order.organizationId &&
        t.status !== 'cancelado',
    );
    // Sin comandas no hay de dónde deducir el estado
    if (tickets.length === 0) {
      order.elaborationStatus = status;
      return;
    }
    for (const ticket of tickets) {
      if (ticket.status === 'entregado' || ticket.status === status) continue;
      ticket.status = status;
      ticket.version += 1;
      ticket.updatedAt = now;
      ticket.readyAt ??= now;
      if (status === 'entregado') ticket.deliveredAt = now;
    }
    this.recomputeOrderStatus(order.organizationId, order.branchId, order.id);
  }

  /** Avisa a las pantallas abiertas que un pedido cambió */
  notifyOrderChanged(order: PersistedOrder): void {
    this.broadcast(order.organizationId, order.branchId, 'ticket_updated');
  }

  markNotificationRead(
    organizationId: string,
    branchId: string,
    notificationId: string,
  ): void {
    const db = this.store.getRawDatabase();
    const list = db.notificationsByBranch[branchId] ?? [];
    const target = list.find(
      (n) => n.id === notificationId && n.organizationId === organizationId,
    );
    if (target) {
      target.read = true;
      this.store.persistAndAudit();
    }
  }

  private recomputeOrderStatus(
    organizationId: string,
    branchId: string,
    orderId: string,
  ): string | null {
    const db = this.store.getRawDatabase();
    const order = (db.ordersByBranch[branchId] ?? []).find(
      (o) => o.id === orderId && o.organizationId === organizationId,
    );
    if (!order) return null;

    const orderTickets = (db.kdsTicketsByBranch[branchId] ?? []).filter(
      (t) => t.orderId === orderId && t.organizationId === organizationId,
    );
    const activeTickets = orderTickets.filter((t) => t.status !== 'cancelado');

    if (activeTickets.length === 0) {
      order.elaborationStatus = 'cancelado';
    } else if (activeTickets.every((t) => t.status === 'entregado')) {
      order.elaborationStatus = 'entregado';
    } else if (
      activeTickets.every((t) => t.status === 'listo' || t.status === 'entregado')
    ) {
      order.elaborationStatus = 'listo';
    } else if (activeTickets.some((t) => t.status === 'en_preparacion' || t.status === 'listo')) {
      order.elaborationStatus = 'en_preparacion';
    } else {
      order.elaborationStatus = 'enviado';
    }

    // A domicilio, cocina termina su parte; lo entregado lo marca el repartidor o recepción
    if (order.channel === 'domicilio' && order.delivery && order.elaborationStatus === 'entregado') {
      if (!order.delivery.deliveredAt) order.elaborationStatus = 'listo';
    }

    order.updatedAt = new Date().toISOString();
    return order.elaborationStatus;
  }
}
