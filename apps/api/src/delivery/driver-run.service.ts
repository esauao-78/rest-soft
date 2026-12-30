import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  cleanPoint,
  DELIVERY_PAYMENT_METHODS,
  orderStage,
  type DeliveryTripRecord,
  type DriverCashSummary,
  type DriverRun,
  type DriverSettlementRecord,
  type GeoPoint,
  type LiveDelivery,
  type PaymentMethod,
  type PersistedOrder,
  type SessionContext,
} from '@mesa-norte/contracts';
import { CashService } from '../cash/cash.service';
import { localClock } from '../common/local-clock';
import { TenantStoreService } from '../store/tenant-store.service';
import { bestOrder, travelMinutes, travelPath } from './route-planner';

/** Una ubicación más vieja ya no sirve como punto de salida de la ruta */
const FRESH_LOCATION_MS = 10 * 60_000;

export interface DriverCutInput {
  driverUserId: string;
  cashSessionId: string;
  /** Cambio que se le dio al salir */
  openingFundCents?: number;
  declaredCashCents: number;
  orders: Array<{ orderId: string; method: PaymentMethod; amountCents: number }>;
}

const deliveryMethod = (method: unknown): PaymentMethod | undefined =>
  DELIVERY_PAYMENT_METHODS.find((m) => m === method);

const wholeCents = (value: unknown, label: string): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new BadRequestException(`Captura ${label}.`);
  }
  return value;
};

/** Lo que el repartidor lleva, su ruta, y el dinero que entrega en caja */
@Injectable()
export class DriverRunService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(CashService) private readonly cash: CashService,
  ) {}

  async getRun(session: SessionContext, branchId: string): Promise<DriverRun> {
    this.assertBranch(session, branchId);
    const pending = this.activeTrips(session.organization.id, branchId, session.user.id);
    if (pending.some((t) => !t.routed)) await this.planStops(branchId, pending);
    return this.buildRun(session, branchId);
  }

  /** Acomoda las paradas; `firstTripId` deja una al principio */
  async arrange(
    session: SessionContext,
    branchId: string,
    firstTripId?: string,
  ): Promise<DriverRun> {
    this.assertBranch(session, branchId);
    const trips = this.activeTrips(session.organization.id, branchId, session.user.id);
    if (firstTripId && !trips.some((t) => t.id === firstTripId)) {
      throw new NotFoundException('Esa entrega ya no está en tu ruta.');
    }
    await this.planStops(branchId, trips, firstTripId);
    return this.buildRun(session, branchId);
  }

  /** La ubicación vive en memoria mientras dura el viaje; no se guarda un historial */
  recordLocation(
    session: SessionContext,
    branchId: string,
    input: { lat: number; lng: number; accuracyMeters?: number },
  ): { active: number } {
    this.assertBranch(session, branchId);
    const point = cleanPoint(input);
    if (!point) throw new BadRequestException('La ubicación no es válida.');
    const trips = this.activeTrips(session.organization.id, branchId, session.user.id);
    const now = new Date();
    for (const trip of trips) {
      trip.lastLocation = {
        ...point,
        accuracyMeters: Math.max(0, Math.round(Number(input.accuracyMeters) || 0)),
        measuredAt: now.toISOString(),
        seq: now.getTime(),
      };
    }
    return { active: trips.length };
  }

  /** Punto que la app dedujo de la dirección cuando el cliente no lo marcó */
  setDestination(
    session: SessionContext,
    branchId: string,
    tripId: string,
    input: { lat: number; lng: number },
  ): { saved: boolean } {
    this.assertBranch(session, branchId);
    const trip = this.activeTrips(session.organization.id, branchId, session.user.id).find(
      (t) => t.id === tripId,
    );
    if (!trip) throw new NotFoundException('Esa entrega ya no está en tu ruta.');
    const point = cleanPoint(input);
    if (!point) throw new BadRequestException('La ubicación no es válida.');
    if (trip.destination && !trip.destination.approximate) return { saved: false };
    trip.destination = { ...point, approximate: true };
    trip.routed = false;
    this.store.persistAndAudit();
    return { saved: true };
  }

  /** Dinero de entregas terminadas que todavía no entra a caja, por repartidor */
  listCash(organizationId: string, branchId: string): DriverCashSummary[] {
    const db = this.store.getRawDatabase();
    const orders = new Map((db.ordersByBranch[branchId] ?? []).map((o) => [o.id, o]));
    const byDriver = new Map<string, DriverCashSummary>();
    for (const trip of db.deliveryTripsByBranch?.[branchId] ?? []) {
      if (trip.organizationId !== organizationId || trip.stage !== 'entregado') continue;
      const order = orders.get(trip.orderId);
      const amountCents = order ? this.cash.balanceCents(order) : 0;
      if (!order || amountCents === 0) continue;
      const driver = byDriver.get(trip.driverUserId) ?? {
        driverUserId: trip.driverUserId,
        driverName: trip.driverName,
        collections: [],
        cashCents: 0,
      };
      const method = trip.collectedMethod ?? this.plannedMethod(order);
      driver.collections.push({
        orderId: order.id,
        folio: order.folio,
        customerName: order.customer?.name ?? 'Cliente',
        deliveredAt: trip.deliveredAt,
        amountCents,
        method,
      });
      if (method === 'efectivo') driver.cashCents += amountCents;
      byDriver.set(trip.driverUserId, driver);
    }
    return [...byDriver.values()].sort((a, b) => a.driverName.localeCompare(b.driverName));
  }

  /** Recibe el dinero del repartidor y cobra sus pedidos en la caja abierta */
  closeCut(
    organizationId: string,
    branchId: string,
    input: DriverCutInput,
    actor: { userId: string; fullName: string },
    idempotencyKey?: string,
  ): { settlement: DriverSettlementRecord } {
    const db = this.store.getRawDatabase();
    const settlements = ((db.driverSettlementsByBranch ??= {})[branchId] ??= []);
    const key = idempotencyKey?.trim() || randomUUID();
    const repeated = settlements.find(
      (s) => s.organizationId === organizationId && s.idempotencyKey === key,
    );
    if (repeated) return { settlement: repeated };

    const openingFundCents = wholeCents(input?.openingFundCents ?? 0, 'el cambio que llevaba');
    const declaredCashCents = wholeCents(input?.declaredCashCents, 'el efectivo que entrega');
    const session = (db.cashSessionsByBranch[branchId] ?? []).find(
      (s) =>
        s.id === input.cashSessionId &&
        s.organizationId === organizationId &&
        s.status === 'abierta',
    );
    if (!session) throw new BadRequestException('Abre una caja antes de hacer el corte.');

    const driver = this.listCash(organizationId, branchId).find(
      (d) => d.driverUserId === input.driverUserId,
    );
    const requested = new Map(
      (Array.isArray(input.orders) ? input.orders : []).map((o) => [o.orderId, o]),
    );
    // Todo se revisa antes de cobrar el primero, para no dejar un corte a medias
    const orders = (driver?.collections ?? []).map((pending) => {
      const line = requested.get(pending.orderId);
      const method = deliveryMethod(line?.method);
      if (line && !method) throw new BadRequestException('Elige una forma de pago válida.');
      return { ...pending, method, matches: line?.amountCents === pending.amountCents };
    });
    if (
      !driver ||
      orders.length !== requested.size ||
      orders.some((order) => !order.method || !order.matches)
    ) {
      throw new ConflictException('Los pedidos del repartidor cambiaron. Actualiza y revisa.');
    }

    const totals = { efectivo: 0, tarjeta: 0, transferencia: 0 };
    const paid = orders.map((order) => {
      const method = order.method!;
      this.cash.payOrder(
        organizationId,
        branchId,
        order.orderId,
        {
          cashSessionId: session.id,
          payments: [{ method, amountAppliedCents: order.amountCents }],
          expectedBalanceCents: order.amountCents,
        },
        actor,
        `${key}:${order.orderId}`,
      );
      if (method === 'efectivo' || method === 'transferencia') totals[method] += order.amountCents;
      else totals.tarjeta += order.amountCents;
      return {
        orderId: order.orderId,
        folio: order.folio,
        method,
        amountCents: order.amountCents,
      };
    });

    const now = new Date();
    const timezone =
      this.store.findBranchScoped(organizationId, branchId)?.timezone ?? 'America/Mexico_City';
    const expectedCashCents = openingFundCents + totals.efectivo;
    const settlement: DriverSettlementRecord = {
      id: `stl-${randomUUID()}`,
      organizationId,
      branchId,
      driverUserId: driver.driverUserId,
      driverName: driver.driverName,
      shiftDate: localClock(now, timezone).date,
      openingFundCents,
      cashCollectedCents: totals.efectivo,
      cardCollectedCents: totals.tarjeta,
      transferCollectedCents: totals.transferencia,
      prepaidOrdersCents: 0,
      cashRefundsCents: 0,
      authorizedExpensesCents: 0,
      priorRemittancesCents: 0,
      tipsCents: 0,
      commissionCents: 0,
      expectedCashCents,
      declaredCashCents,
      differenceCents: declaredCashCents - expectedCashCents,
      status: 'cerrado',
      closedBy: actor.fullName,
      closedAt: now.toISOString(),
      idempotencyKey: key,
      cashSessionId: session.id,
      orders: paid,
    };
    settlements.unshift(settlement);
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'logistics.driver_settlement_closed',
      targetType: 'driver_settlement',
      targetId: settlement.id,
      reason: `Corte de ${driver.driverName}: ${paid.length} pedido(s), diferencia $${(settlement.differenceCents / 100).toFixed(2)}`,
    });
    return { settlement };
  }

  /** El cliente solo ve al repartidor cuando su pedido es la siguiente parada */
  async liveDelivery(trackingToken: string): Promise<LiveDelivery | null> {
    const db = this.store.getRawDatabase();
    const mapping = db.orderTrackingByToken[trackingToken.trim()];
    if (!mapping) return null;
    const { branchId, orderId, organizationId } = mapping;
    const trip = (db.deliveryTripsByBranch?.[branchId] ?? []).find(
      (t) => t.orderId === orderId && t.stage === 'en_entrega',
    );
    if (!trip) return null;
    const stopsAhead = this.activeTrips(organizationId, branchId, trip.driverUserId).indexOf(trip);
    const destination = trip.destination ?? null;
    const last = trip.lastLocation;
    if (stopsAhead > 0 || !last) return { stopsAhead, destination, driver: null, path: null };
    const driver = { lat: last.lat, lng: last.lng, measuredAt: last.measuredAt };
    return {
      stopsAhead,
      destination,
      driver,
      path: destination ? await travelPath([driver, destination]) : null,
    };
  }

  private async buildRun(session: SessionContext, branchId: string): Promise<DriverRun> {
    const db = this.store.getRawDatabase();
    const organizationId = session.organization.id;
    const userId = session.user.id;
    const orders = (db.ordersByBranch[branchId] ?? []).filter(
      (o) => o.organizationId === organizationId,
    );
    const trips = this.activeTrips(organizationId, branchId, userId);
    const stops = trips.flatMap((trip) => {
      const order = orders.find((o) => o.id === trip.orderId);
      if (!order) return [];
      return [
        {
          tripId: trip.id,
          orderId: order.id,
          folio: order.folio,
          customerName: order.customer?.name ?? 'Cliente',
          phone: order.customer?.phone ?? null,
          address: order.customer?.address ?? trip.customerAddress,
          comment: order.delivery?.comment ?? '',
          destination: trip.destination ?? null,
          items: order.items
            .filter((i) => i.elaborationStatus !== 'cancelado')
            .map((i) => ({ name: i.name, quantity: i.quantity })),
          dueCents: this.cash.balanceCents(order),
          suggestedMethod: this.plannedMethod(order),
          pinRequired: trip.pinRequired,
        },
      ];
    });
    const start = this.startPoint(branchId, trips);
    const points = trips.flatMap((t) => (t.destination ? [t.destination] : []));
    const timezone =
      this.store.findBranchScoped(organizationId, branchId)?.timezone ?? 'America/Mexico_City';
    const today = localClock(new Date(), timezone).date;
    const zone = db.storefrontByBranch[branchId]?.deliveryZones.find((z) => z.city);
    return {
      isDriver:
        session.role === 'delivery' || session.operationalProfile?.profileKey === 'repartidor',
      driverName: session.user.fullName,
      origin: db.logisticsPoliciesByBranch?.[branchId]?.origin ?? null,
      place: zone?.city ? { city: zone.city, state: zone.state ?? '' } : null,
      stops,
      path: await travelPath(start ? [start, ...points] : points),
      upcoming: orders
        .filter(
          (o) =>
            o.channel === 'domicilio' &&
            o.delivery?.driverId === userId &&
            ['en_preparacion', 'listo'].includes(orderStage(o)),
        )
        .map((o) => ({
          orderId: o.id,
          folio: o.folio,
          address: o.customer?.address ?? '',
          ready: orderStage(o) === 'listo',
        })),
      deliveredToday: (db.deliveryTripsByBranch?.[branchId] ?? []).filter(
        (t) =>
          t.driverUserId === userId &&
          t.stage === 'entregado' &&
          t.deliveredAt &&
          localClock(new Date(t.deliveredAt), timezone).date === today,
      ).length,
      cash: this.listCash(organizationId, branchId).find((d) => d.driverUserId === userId) ?? {
        driverUserId: userId,
        driverName: session.user.fullName,
        collections: [],
        cashCents: 0,
      },
    };
  }

  /** Las paradas sin punto en el mapa quedan al final, en el orden en que salieron */
  private async planStops(
    branchId: string,
    trips: DeliveryTripRecord[],
    firstTripId?: string,
  ): Promise<void> {
    const first = trips.find((t) => t.id === firstTripId);
    const located = trips.filter((t) => t !== first && t.destination);
    const start = first?.destination ?? this.startPoint(branchId, trips) ?? located[0]?.destination;
    const sorted = start
      ? bestOrder(await travelMinutes([start, ...located.map((t) => t.destination!)])).map(
          (i) => located[i - 1]!,
        )
      : located;
    const rest = trips.filter((t) => t !== first && !located.includes(t));
    [...(first ? [first] : []), ...sorted, ...rest].forEach((trip, index) => {
      trip.stopIndex = index;
      trip.routed = true;
    });
    this.store.persistAndAudit();
  }

  private startPoint(branchId: string, trips: DeliveryTripRecord[]): GeoPoint | null {
    const last = trips.find((t) => t.lastLocation)?.lastLocation;
    if (last && Date.now() - Date.parse(last.measuredAt) < FRESH_LOCATION_MS) {
      return { lat: last.lat, lng: last.lng };
    }
    const db = this.store.getRawDatabase();
    return db.logisticsPoliciesByBranch?.[branchId]?.origin ?? null;
  }

  private activeTrips(
    organizationId: string,
    branchId: string,
    driverUserId: string,
  ): DeliveryTripRecord[] {
    return (this.store.getRawDatabase().deliveryTripsByBranch?.[branchId] ?? [])
      .filter(
        (t) =>
          t.organizationId === organizationId &&
          t.driverUserId === driverUserId &&
          t.stage === 'en_entrega',
      )
      .sort((a, b) => a.stopIndex - b.stopIndex || a.dispatchedAt.localeCompare(b.dispatchedAt));
  }

  private plannedMethod(order: PersistedOrder): PaymentMethod {
    return deliveryMethod(order.paymentPlan?.[0]?.method) ?? 'efectivo';
  }

  private assertBranch(session: SessionContext, branchId: string): void {
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('No tienes acceso a esta sucursal.');
    }
  }
}
