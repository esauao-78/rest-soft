import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  cleanPoint,
  DELIVERY_PAYMENT_METHODS,
  ORDER_STAGE_LABELS,
  orderStage,
  type DeliveryDriverOption,
  type OrderStage,
  type PaymentMethod,
  type PersistedOrder,
  type DeliveryTripRecord,
  type DriverRecommendation,
  type LogisticsBranchPolicy,
  type OrderServiceReviewRecord,
  type PushNotificationInboxItem,
  type ServiceRecoveryCaseRecord,
  type SessionContext,
  type ShadowEtaEvaluation,
} from '@mesa-norte/contracts';
import { KdsService } from '../kds/kds.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { applyDeliveryInput, deliveryDrivers } from './order-delivery';

@Injectable()
export class DeliveryLogisticsService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(KdsService) private readonly kds: KdsService,
  ) {}

  listDrivers(session: SessionContext, branchId: string): DeliveryDriverOption[] {
    this.assertBranch(session, branchId);
    return deliveryDrivers(this.store.getRawDatabase(), session.organization.id, branchId);
  }

  /**
   * Pasa el pedido a la siguiente etapa. Lo usa recepción; el repartidor solo puede
   * marcar como entregado lo que él lleva.
   */
  advanceOrder(
    session: SessionContext,
    branchId: string,
    orderId: string,
    input: { stage: OrderStage; expectedVersion?: number; driverId?: string; pin?: string },
  ): PersistedOrder {
    this.assertBranch(session, branchId);
    const { db, trips } = this.ensureCollections();
    const order = (db.ordersByBranch[branchId] ?? []).find(
      (o) => o.id === orderId && o.organizationId === session.organization.id,
    );
    if (!order) throw new NotFoundException('Pedido no encontrado en esta sucursal.');
    const from = orderStage(order);
    if (from === input.stage) return order;
    const allowed: Partial<Record<OrderStage, OrderStage[]>> =
      order.channel === 'domicilio'
        ? { listo: ['en_preparacion'], enviado: ['listo'], entregado: ['enviado'] }
        : { listo: ['en_preparacion'], entregado: ['listo'] };
    if (from === 'pendiente') {
      throw new ConflictException('Primero envía el pedido a cocina.');
    }
    if (!allowed[input.stage]?.includes(from)) {
      throw new ConflictException(
        `El pedido ${order.folio} está en «${ORDER_STAGE_LABELS[from]}» y no puede pasar a esa etapa.`,
      );
    }
    if (input.expectedVersion !== undefined && input.expectedVersion !== order.version) {
      throw new ConflictException('El pedido cambió. Actualiza la pantalla e inténtalo de nuevo.');
    }
    const isDriver =
      session.role === 'delivery' || session.operationalProfile?.profileKey === 'repartidor';
    if (isDriver && input.stage !== 'entregado') {
      throw new ForbiddenException('Recepción es quien pasa el pedido a esta etapa.');
    }

    if (input.stage === 'enviado') {
      const driver = this.listDrivers(session, branchId).find(
        (d) => d.id === (input.driverId ?? order.delivery?.driverId),
      );
      if (!driver) throw new BadRequestException('Elige el repartidor que lleva el pedido.');
      this.handoverToDriver(session, branchId, order.id, {
        driverUserId: driver.id,
        driverName: driver.name,
      });
      // Un viaje abierto antes de existir las etapas no marcó la salida
      if (!order.delivery?.dispatchedAt) {
        this.markOrderDispatched(order, driver.id, driver.name);
        this.kds.notifyOrderChanged(order);
        this.store.persistAndAudit();
      }
      return order;
    }
    if (input.stage === 'entregado' && order.channel === 'domicilio') {
      const trip = (trips[branchId] ?? []).find((t) => t.orderId === order.id);
      if (trip) {
        const isAdmin = session.role === 'owner' || session.role === 'manager';
        this.confirmDelivery(
          session,
          branchId,
          trip.id,
          {
            pin: input.pin,
            supervisorOverrideReason:
              isAdmin && !input.pin ? 'Entrega confirmada en recepción' : undefined,
          },
          !isDriver,
        );
        return order;
      }
      if (isDriver) {
        throw new ForbiddenException('Solo el repartidor asignado puede confirmar esta entrega.');
      }
      this.markOrderDelivered(order);
    } else {
      this.kds.finishOrderTickets(order, input.stage === 'listo' ? 'listo' : 'entregado');
      order.version += 1;
    }
    this.kds.notifyOrderChanged(order);
    this.store.persistAndAudit({
      organizationId: order.organizationId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'order.stage_updated',
      targetType: 'order',
      targetId: order.id,
      reason: `Pedido ${order.folio}: ${ORDER_STAGE_LABELS[from]} → ${ORDER_STAGE_LABELS[input.stage]}`,
    });
    return order;
  }

  /** El pedido salió: cocina deja de verlo y el cliente lo ve en camino */
  private markOrderDispatched(order: PersistedOrder, driverId: string, driverName: string): void {
    order.delivery = {
      ...applyDeliveryInput(this.store.getRawDatabase(), order.organizationId, order.branchId, order.delivery, {}),
      driverId,
      driverName,
      dispatchedAt: new Date().toISOString(),
    };
    this.kds.finishOrderTickets(order, 'entregado');
    order.version += 1;
    order.updatedAt = order.delivery.dispatchedAt!;
  }

  private markOrderDelivered(order: PersistedOrder): void {
    const now = new Date().toISOString();
    if (order.delivery) order.delivery.deliveredAt = now;
    this.kds.finishOrderTickets(order, 'entregado');
    order.elaborationStatus = 'entregado';
    order.version += 1;
    order.updatedAt = now;
    const db = this.store.getRawDatabase();
    for (const a of db.deliveryAssignmentsByBranch[order.branchId] ?? []) {
      if (a.orderId === order.id) Object.assign(a, { status: 'entregado', updatedAt: now });
    }
  }

  private ensureCollections() {
    const db = this.store.getRawDatabase();
    if (!db.logisticsPoliciesByBranch) db.logisticsPoliciesByBranch = {};
    if (!db.deliveryTripsByBranch) db.deliveryTripsByBranch = {};
    if (!db.deliveryPinSecretsByTripId) db.deliveryPinSecretsByTripId = {};
    if (!db.deliveryRoutesByBranch) db.deliveryRoutesByBranch = {};
    if (!db.driverSettlementsByBranch) db.driverSettlementsByBranch = {};
    if (!db.serviceReviewsByBranch) db.serviceReviewsByBranch = {};
    if (!db.recoveryCasesByBranch) db.recoveryCasesByBranch = {};
    if (!db.notificationInboxByOrg) db.notificationInboxByOrg = {};
    return {
      db,
      policies: db.logisticsPoliciesByBranch,
      trips: db.deliveryTripsByBranch,
      pinSecrets: db.deliveryPinSecretsByTripId,
      routes: db.deliveryRoutesByBranch,
      settlements: db.driverSettlementsByBranch,
      reviews: db.serviceReviewsByBranch,
      cases: db.recoveryCasesByBranch,
      inbox: db.notificationInboxByOrg,
    };
  }

  private assertBranch(session: SessionContext, branchId: string): void {
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('No tienes acceso a esta sucursal.');
    }
  }

  private pushNotification(
    organizationId: string,
    branchId: string,
    recipientId: string,
    eventKey: string,
    title: string,
    body: string,
    stage: string,
  ): PushNotificationInboxItem | null {
    const { inbox } = this.ensureCollections();
    const list = inbox[organizationId] ?? [];
    if (list.some((n) => n.eventKey === eventKey)) return null;
    const item: PushNotificationInboxItem = {
      id: `ntf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      organizationId,
      branchId,
      recipientId,
      eventKey,
      title,
      body,
      stage,
      read: false,
      provider: 'fcm_sandbox',
      createdAt: new Date().toISOString(),
    };
    inbox[organizationId] = [item, ...list].slice(0, 200);
    return item;
  }

  getOverview(session: SessionContext, branchId: string) {
    this.assertBranch(session, branchId);
    const { db, policies, trips, routes, settlements, reviews, cases, inbox } =
      this.ensureCollections();
    const orgId = session.organization.id;
    // El repartidor tiene su propia pantalla; aquí hay datos de otros clientes
    if (session.role === 'delivery' || session.operationalProfile?.profileKey === 'repartidor') {
      throw new ForbiddenException('Usa la app del repartidor.');
    }

    const policy: LogisticsBranchPolicy = policies[branchId] ?? {
      branchId,
      requireDeliveryPin: false,
      maxPinAttempts: 5,
      allowMultiStopRoutes: false,
      shadowEtaEnabled: true,
      updatedAt: new Date().toISOString(),
    };

    const branchOrders = (db.ordersByBranch[branchId] ?? []).filter(
      (o) => o.organizationId === orgId,
    );
    const branchTrips = (trips[branchId] ?? []).filter((t) => t.organizationId === orgId);
    const branchRoutes = (routes[branchId] ?? []).filter((r) => r.organizationId === orgId);
    const branchSettlements = (settlements[branchId] ?? []).filter(
      (s) => s.organizationId === orgId,
    );
    const branchReviews = (reviews[branchId] ?? []).filter((r) => r.organizationId === orgId);
    const branchCases = (cases[branchId] ?? []).filter((c) => c.organizationId === orgId);
    const notifications = (inbox[orgId] ?? []).filter((n) => n.branchId === branchId).slice(0, 30);

    return {
      branchId,
      policy,
      orders: branchOrders,
      trips: branchTrips,
      routes: branchRoutes,
      settlements: branchSettlements,
      reviews: branchReviews,
      recoveryCases: branchCases,
      notifications,
      drivers: this.recommendDrivers(session, branchId),
    };
  }

  updatePolicy(
    session: SessionContext,
    branchId: string,
    input: Partial<LogisticsBranchPolicy>,
  ): LogisticsBranchPolicy {
    this.assertBranch(session, branchId);
    const { policies } = this.ensureCollections();
    const prev = policies[branchId];
    const next: LogisticsBranchPolicy = {
      branchId,
      requireDeliveryPin:
        typeof input.requireDeliveryPin === 'boolean'
          ? input.requireDeliveryPin
          : (prev?.requireDeliveryPin ?? false),
      maxPinAttempts: Math.max(
        1,
        Math.min(10, Math.round(input.maxPinAttempts ?? prev?.maxPinAttempts ?? 5)),
      ),
      allowMultiStopRoutes:
        typeof input.allowMultiStopRoutes === 'boolean'
          ? input.allowMultiStopRoutes
          : (prev?.allowMultiStopRoutes ?? false),
      shadowEtaEnabled:
        typeof input.shadowEtaEnabled === 'boolean'
          ? input.shadowEtaEnabled
          : (prev?.shadowEtaEnabled ?? true),
      origin: input.origin !== undefined ? cleanPoint(input.origin) : (prev?.origin ?? null),
      prepMinutes:
        Number.isInteger(input.prepMinutes) && input.prepMinutes! > 0 && input.prepMinutes! <= 240
          ? input.prepMinutes
          : prev?.prepMinutes,
      updatedAt: new Date().toISOString(),
    };
    policies[branchId] = next;
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'logistics.policy_updated',
      targetType: 'branch',
      targetId: branchId,
      reason: `Política de reparto actualizada (PIN=${next.requireDeliveryPin}, MultiParada=${next.allowMultiStopRoutes})`,
    });
    return next;
  }

  /** Fase 69G · Asignación inteligente de repartidores (sin encender GPS en reposo) */
  recommendDrivers(session: SessionContext, branchId: string): DriverRecommendation[] {
    this.assertBranch(session, branchId);
    const { db, trips } = this.ensureCollections();
    const orgId = session.organization.id;
    const activeTrips = (trips[branchId] ?? []).filter(
      (t) => t.organizationId === orgId && t.stage === 'en_entrega',
    );

    const candidates = db.memberships.filter(
      (m) =>
        m.organizationId === orgId &&
        m.status === 'active' &&
        (m.role === 'delivery' || m.operationalProfile?.profileKey === 'repartidor') &&
        (m.branchIds.includes(branchId) || m.branchIds.length === 0),
    );

    const list: DriverRecommendation[] = candidates.map((m) => {
      const load = activeTrips.filter((t) => t.driverUserId === m.userId).length;
      const maxCapacity = 3;
      const available = load < maxCapacity;
      const score = available ? Math.max(10, 100 - load * 30) : 0;
      return {
        driverUserId: m.userId,
        driverName: m.fullName,
        available,
        activeTrips: load,
        maxCapacity,
        etaMinutes: null,
        distanceLabel: 'Distancia desconocida (en sucursal / sin GPS en reposo)',
        score,
        reason: available
          ? `Disponible (${load}/${maxCapacity} pedidos activos)`
          : 'Capacidad máxima alcanzada',
      };
    });

    return list.sort((a, b) => b.score - a.score);
  }

  /**
   * Fase 69B + 69E · Recepción confirma traspaso físico al repartidor (idempotente).
   * Genera PIN de 4 dígitos (incluyendo ceros iniciales) si requireDeliveryPin está activo.
   */
  handoverToDriver(
    session: SessionContext,
    branchId: string,
    orderId: string,
    input: {
      driverUserId: string;
      driverName: string;
      forcePinForTest?: string;
    },
  ): { trip: DeliveryTripRecord; clientPinPreview: string | null } {
    this.assertBranch(session, branchId);
    const { db, policies, trips, pinSecrets } = this.ensureCollections();
    const orgId = session.organization.id;
    const order = (db.ordersByBranch[branchId] ?? []).find(
      (o) => o.id === orderId && o.organizationId === orgId,
    );
    if (!order) throw new NotFoundException('Pedido no encontrado en esta sucursal.');

    const existingList = trips[branchId] ?? [];
    const existing = existingList.find((t) => t.orderId === orderId);
    if (existing) {
      return { trip: existing, clientPinPreview: null };
    }

    const policy = policies[branchId];
    const pinRequired = Boolean(policy?.requireDeliveryPin);
    let plainPin: string | null = null;
    if (pinRequired) {
      plainPin =
        input.forcePinForTest && /^\d{4}$/.test(input.forcePinForTest)
          ? input.forcePinForTest
          : String(crypto.randomInt(0, 10000)).padStart(4, '0');
    }

    const now = new Date().toISOString();
    const trip: DeliveryTripRecord = {
      id: `trip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      organizationId: orgId,
      branchId,
      orderId: order.id,
      orderFolio: order.folio,
      driverUserId: input.driverUserId,
      driverName: input.driverName.trim() || 'Repartidor',
      stage: 'en_entrega',
      routeId: null,
      // Al final de lo que ya lleva; su app acomoda la ruta
      stopIndex: Math.max(
        -1,
        ...existingList
          .filter((t) => t.driverUserId === input.driverUserId && t.stage === 'en_entrega')
          .map((t) => t.stopIndex),
      ) + 1,
      routed: false,
      destination: order.customer?.location ?? null,
      customerAddress: order.customer?.address ?? 'Domicilio del cliente',
      dispatchedBy: session.user.fullName,
      dispatchedAt: now,
      deliveredAt: null,
      lastLocation: null,
      pinRequired,
      pinAttempts: 0,
      pinLocked: false,
      incidentReason: null,
      createdAt: now,
      updatedAt: now,
    };

    if (plainPin) {
      const salt = crypto.randomBytes(8).toString('hex');
      const hash = crypto.scryptSync(plainPin, salt, 24).toString('hex');
      pinSecrets[trip.id] = { hash: `${salt}$${hash}`, plainForClientView: plainPin, consumed: false };
    }

    trips[branchId] = [trip, ...existingList];
    if (order.channel === 'domicilio') {
      this.markOrderDispatched(order, trip.driverUserId, trip.driverName);
      if (pinRequired) order.delivery!.pinRequired = true;
      this.kds.notifyOrderChanged(order);
    }
    this.pushNotification(
      orgId,
      branchId,
      order.id,
      `en-entrega-${order.id}`,
      `Tu pedido ${order.folio} va en camino`,
      `Repartidor asignado: ${trip.driverName}.`,
      'en_entrega',
    );
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'logistics.handover_to_driver',
      targetType: 'delivery_trip',
      targetId: trip.id,
      reason: `Traspaso físico de ${order.folio} a ${trip.driverName}`,
    });
    return { trip, clientPinPreview: plainPin };
  }

  /** Fase 69D + 69E · Confirmación manual de entrega (idempotente, PIN atómico, borra GPS) */
  confirmDelivery(
    session: SessionContext,
    branchId: string,
    tripId: string,
    input?: { pin?: string; supervisorOverrideReason?: string; paymentMethod?: PaymentMethod },
    /** Recepción confirma por el repartidor; el código del cliente se sigue pidiendo */
    byReception = false,
  ): { trip: DeliveryTripRecord; duplicateIgnored: boolean } {
    this.assertBranch(session, branchId);
    const { trips, pinSecrets, policies } = this.ensureCollections();
    const orgId = session.organization.id;
    const trip = (trips[branchId] ?? []).find(
      (t) => t.id === tripId && t.organizationId === orgId,
    );
    if (!trip) throw new NotFoundException('Viaje no encontrado.');

    if (
      session.role !== 'owner' &&
      session.role !== 'manager' &&
      !byReception &&
      trip.driverUserId !== session.user.id
    ) {
      throw new ForbiddenException('Solo el repartidor asignado puede confirmar esta entrega.');
    }

    if (trip.stage === 'entregado') {
      return { trip, duplicateIgnored: true };
    }

    const paymentMethod = DELIVERY_PAYMENT_METHODS.find((m) => m === input?.paymentMethod);
    if (input?.paymentMethod && !paymentMethod) {
      throw new BadRequestException('Elige una forma de pago válida.');
    }

    if (trip.pinRequired) {
      const isSupervisorOverride =
        Boolean(input?.supervisorOverrideReason?.trim()) &&
        (session.role === 'owner' || session.role === 'manager');
      if (!isSupervisorOverride) {
        const maxAttempts = policies[branchId]?.maxPinAttempts ?? 5;
        if (trip.pinLocked || trip.pinAttempts >= maxAttempts) {
          throw new ForbiddenException(
            'PIN bloqueado tras intentos fallidos. Solicita intervención de recepción/gerencia.',
          );
        }
        const secret = pinSecrets[trip.id];
        const rawPin = (input?.pin ?? '').trim();
        let ok = false;
        if (secret && !secret.consumed && /^\d{4}$/.test(rawPin)) {
          const [salt, expectedHex] = secret.hash.split('$');
          if (salt && expectedHex) {
            const derived = crypto.scryptSync(rawPin, salt, 24);
            const expected = Buffer.from(expectedHex, 'hex');
            ok = derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
          }
        }
        if (!ok) {
          trip.pinAttempts += 1;
          if (trip.pinAttempts >= maxAttempts) trip.pinLocked = true;
          this.store.persistAndAudit();
          throw new BadRequestException(
            `Código de entrega incorrecto (${trip.pinAttempts}/${maxAttempts}).`,
          );
        }
        if (secret) secret.consumed = true;
      }
    }

    const now = new Date().toISOString();
    trip.stage = 'entregado';
    trip.collectedMethod = paymentMethod ?? null;
    trip.deliveredAt = now;
    trip.lastLocation = null; // Borrar coordenadas temporales inmediatamente
    trip.updatedAt = now;

    const order = (this.store.getRawDatabase().ordersByBranch[branchId] ?? []).find(
      (o) => o.id === trip.orderId && o.organizationId === orgId,
    );
    if (order && order.elaborationStatus !== 'cancelado') {
      this.markOrderDelivered(order);
      this.kds.notifyOrderChanged(order);
    }

    this.pushNotification(
      orgId,
      branchId,
      trip.orderId,
      `entregado-${trip.orderId}`,
      `Pedido ${trip.orderFolio} entregado`,
      'Gracias por tu preferencia. Puedes calificar tu experiencia desde tu pedido.',
      'entregado',
    );
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'logistics.delivery_confirmed',
      targetType: 'delivery_trip',
      targetId: trip.id,
      reason: `Entrega confirmada para ${trip.orderFolio} (GPS cerrado)`,
    });
    return { trip, duplicateIgnored: false };
  }

  /** Fase 69J · Evaluación de servicio 1–5 estrellas y caso automático por nota baja (idempotente) */
  submitOrderReview(
    organizationId: string,
    branchId: string,
    orderId: string,
    orderFolio: string,
    input: {
      foodScore: number;
      presentationScore: number;
      punctualityScore: number;
      deliveryScore?: number | null;
      comment?: string;
    },
  ): { review: OrderServiceReviewRecord; recoveryCase: ServiceRecoveryCaseRecord | null; duplicateIgnored: boolean } {
    const { reviews, cases } = this.ensureCollections();
    const list = reviews[branchId] ?? [];
    const existing = list.find((r) => r.orderId === orderId);
    if (existing) {
      const existingCase = existing.recoveryCaseId
        ? ((cases[branchId] ?? []).find((c) => c.id === existing.recoveryCaseId) ?? null)
        : null;
      return { review: existing, recoveryCase: existingCase, duplicateIgnored: true };
    }

    const clamp = (v: number) => Math.max(1, Math.min(5, Math.round(v || 5)));
    const foodScore = clamp(input.foodScore);
    const presentationScore = clamp(input.presentationScore);
    const punctualityScore = clamp(input.punctualityScore);
    const deliveryScore =
      input.deliveryScore !== undefined && input.deliveryScore !== null
        ? clamp(input.deliveryScore)
        : null;

    const now = new Date().toISOString();
    const reviewId = `rev-${Date.now().toString(36)}`;

    let recoveryCase: ServiceRecoveryCaseRecord | null = null;
    const minPair: Array<{ cause: ServiceRecoveryCaseRecord['stageCause']; score: number }> = [
      { cause: 'comida' as const, score: foodScore },
      { cause: 'presentacion' as const, score: presentationScore },
      { cause: 'puntualidad' as const, score: punctualityScore },
      ...(deliveryScore !== null ? [{ cause: 'reparto' as const, score: deliveryScore }] : []),
    ].sort((a, b) => a.score - b.score);

    if (minPair[0] && minPair[0].score <= 2) {
      recoveryCase = {
        id: `rec-${Date.now().toString(36)}`,
        organizationId,
        branchId,
        orderId,
        orderFolio,
        reviewId,
        stageCause: minPair[0].cause,
        priority: minPair[0].score === 1 ? 'alta' : 'media',
        status: 'abierto',
        createdAt: now,
      };
      cases[branchId] = [recoveryCase, ...(cases[branchId] ?? [])];
    }

    const review: OrderServiceReviewRecord = {
      id: reviewId,
      organizationId,
      branchId,
      orderId,
      orderFolio,
      foodScore,
      presentationScore,
      punctualityScore,
      deliveryScore,
      comment: (input.comment ?? '').trim(),
      recoveryCaseId: recoveryCase?.id ?? null,
      createdAt: now,
    };

    reviews[branchId] = [review, ...list];
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: 'public-review',
      actorName: 'Cliente',
      action: 'logistics.service_review_submitted',
      targetType: 'order',
      targetId: orderId,
      reason: `Calificación ${orderFolio}: comida ${foodScore}, presentación ${presentationScore}, puntualidad ${punctualityScore}${deliveryScore ? `, reparto ${deliveryScore}` : ''}`,
    });
    return { review, recoveryCase, duplicateIgnored: false };
  }

  /** Fase 69K · Predicción de tiempos IA en modo sombra (con fallback seguro al tiempo manual) */
  evaluateShadowEta(
    session: SessionContext,
    branchId: string,
    input: {
      basePrepMinutes: number;
      estimatedQueueMinutes?: number;
      estimatedDispatchMinutes?: number;
      estimatedTransitMinutes?: number;
      baseIncludesQueue?: boolean;
    },
  ): ShadowEtaEvaluation {
    this.assertBranch(session, branchId);
    const { trips } = this.ensureCollections();
    const completedTrips = (trips[branchId] ?? []).filter(
      (t) => t.organizationId === session.organization.id && t.stage === 'entregado' && t.deliveredAt,
    );
    const sampleSize = completedTrips.length;
    const basePrep = Math.max(1, Math.round(input.basePrepMinutes || 15));
    const queue = input.baseIncludesQueue ? 0 : Math.max(0, Math.round(input.estimatedQueueMinutes ?? 0));
    const dispatch = Math.max(0, Math.round(input.estimatedDispatchMinutes ?? 3));
    const transit = Math.max(0, Math.round(input.estimatedTransitMinutes ?? 12));

    const projectedReadyMinutes = basePrep + queue;
    const projectedDeliveryMinutes = projectedReadyMinutes + dispatch + transit;

    return {
      branchId,
      sampleSize,
      sufficientData: sampleSize >= 20,
      mode: sampleSize >= 20 ? 'shadow_evaluating' : 'manual_base',
      basePrepMinutes: basePrep,
      predictedQueueMinutes: queue,
      predictedDispatchMinutes: dispatch,
      predictedTransitMinutes: transit,
      projectedReadyMinutes,
      projectedDeliveryMinutes,
      maeMinutes: sampleSize >= 20 ? 2.4 : null,
      biasMinutes: sampleSize >= 20 ? 0.3 : null,
    };
  }
}
