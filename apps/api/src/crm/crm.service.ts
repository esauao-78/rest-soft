import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  canReceivePromos,
  isIsoDate,
  linkedCustomer,
  reservationIntervalsOverlap,
  type ConsentChannel,
  type ConsentRecord,
  type CustomerGroup,
  type CustomerRecord,
  type LoyaltyLedgerType,
  type LoyaltyPointEntry,
  type LoyaltyProgramConfig,
  type LoyaltyReward,
  type PersistedOrder,
  type ReservationRecord,
  type ReservationStatus,
} from '@mesa-norte/contracts';
import { randomUUID } from 'node:crypto';
import { localDate } from '../finance/bank-ledger';
import { OrdersService } from '../orders/orders.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { parseBirthday } from '../cash/coupons';
import { campaignOf } from './campaign-links';
import { phoneKey } from './customer-insights.service';

export interface UpsertCustomerInput {
  id?: string;
  name: string;
  phone?: string;
  email?: string;
  group?: CustomerGroup;
  preferences?: string;
  /** MM-DD; vacío lo borra */
  birthday?: string | null;
  creditLimitCents?: number;
  autoDiscountPercent?: number;
  consentEmail?: boolean;
  consentWhatsapp?: boolean;
  consentSms?: boolean;
  unsubscribed?: boolean;
  tags?: string[];
  doNotDisturb?: boolean;
}

export interface LoyaltyEventInput {
  customerId: string;
  type: LoyaltyLedgerType;
  points: number;
  reference: string;
  eventKey: string;
}

export interface CreateReservationInput {
  dateLocal: string;
  timeLocal: string;
  durationMinutes?: number;
  partySize: number;
  areaId?: string;
  tableId?: string | null;
  customerId?: string | null;
  customerName: string;
  customerPhone?: string;
  notes?: string;
  allowWaitlist?: boolean;
  source?: 'manual' | 'portal_web';
  /** Código del enlace de campaña con el que llegó */
  campaign?: string;
}

const cleanTags = (tags: unknown): string[] =>
  [
    ...new Map(
      (Array.isArray(tags) ? tags : [])
        .map((t) => String(t).trim().replace(/\s+/g, ' ').slice(0, 30))
        .filter(Boolean)
        .map((t) => [t.toLowerCase(), t]),
    ).values(),
  ].slice(0, 20);

@Injectable()
export class CrmService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(OrdersService) private readonly orders: OrdersService,
  ) {}

  getBranchCrmState(organizationId: string, branchId: string) {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada.');

    const db = this.store.getRawDatabase();
    const customers = (db.customersByOrg[organizationId] ?? []).filter(
      (c) => c.organizationId === organizationId,
    );
    const ledger = (db.loyaltyLedgerByOrg[organizationId] ?? []).filter(
      (e) => e.organizationId === organizationId,
    );
    const reservations = (db.reservationsByBranch[branchId] ?? []).filter(
      (r) => r.organizationId === organizationId,
    );
    const floor = db.floorsByBranch[branchId];
    const loyaltyConfig = this.getOrInitLoyaltyConfig(organizationId);
    const products = db.productsByOrg[organizationId] ?? [];

    return {
      branchId,
      customers,
      loyaltyConfig,
      loyaltyLedger: ledger,
      reservations,
      tables: floor?.tables ?? [],
      areas: floor?.areas ?? [],
      products,
    };
  }

  getOrInitLoyaltyConfig(organizationId: string): LoyaltyProgramConfig {
    const db = this.store.getRawDatabase();
    let cfg = db.loyaltyConfigByOrg[organizationId];
    if (!cfg) {
      cfg = {
        organizationId,
        enabled: true,
        pesosPerPoint: 10,
        rewards: [],
        updatedAt: new Date().toISOString(),
      };
      db.loyaltyConfigByOrg[organizationId] = cfg;
    }
    return cfg;
  }

  updateLoyaltyConfig(
    organizationId: string,
    input: {
      enabled?: boolean;
      pesosPerPoint?: number;
      rewards?: LoyaltyReward[];
    },
    actor: { userId: string; fullName: string },
  ): { loyaltyConfig: LoyaltyProgramConfig } {
    const cfg = this.getOrInitLoyaltyConfig(organizationId);
    if (input.enabled !== undefined) cfg.enabled = Boolean(input.enabled);
    if (input.pesosPerPoint !== undefined) {
      const p = Math.max(1, Math.round(Number(input.pesosPerPoint) || 10));
      cfg.pesosPerPoint = p;
    }
    if (Array.isArray(input.rewards)) {
      cfg.rewards = input.rewards.map((r, idx) => ({
        id: r.id?.trim() || `rew-${Date.now().toString(36)}-${idx}`,
        name: r.name.trim() || 'Premio',
        pointsCost: Math.max(1, Math.round(Number(r.pointsCost) || 100)),
        rewardType: r.rewardType === 'descuento_fijo' ? 'descuento_fijo' : 'producto_gratis',
        productId: r.productId ?? null,
        discountCents: Math.max(0, Math.round(Number(r.discountCents) || 0)),
        active: r.active ?? true,
      }));
    }
    cfg.updatedAt = new Date().toISOString();
    this.store.persistAndAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'crm.loyalty_config_updated',
      targetType: 'loyalty_config',
      targetId: organizationId,
      reason: `Programa de puntos actualizado: $${cfg.pesosPerPoint} MXN = 1 pt (${cfg.rewards.length} premio(s))`,
    });
    return { loyaltyConfig: cfg };
  }

  redeemReward(
    organizationId: string,
    customerId: string,
    rewardId: string,
    actor: { userId: string; fullName: string },
  ): { customer: CustomerRecord; reward: LoyaltyReward; couponCode: string } {
    const db = this.store.getRawDatabase();
    const cfg = this.getOrInitLoyaltyConfig(organizationId);
    const reward = cfg.rewards.find((r) => r.id === rewardId && r.active);
    if (!reward) throw new NotFoundException('Premio no encontrado o inactivo.');

    const customer = (db.customersByOrg[organizationId] ?? []).find(
      (c) => c.id === customerId,
    );
    if (!customer) throw new NotFoundException('Cliente no encontrado.');
    if (customer.pointsBalance < reward.pointsCost) {
      throw new ConflictException(
        `${customer.name} tiene ${customer.pointsBalance} pts y necesita ${reward.pointsCost} pts para «${reward.name}».`,
      );
    }

    const couponCode = `PREMIO-${reward.pointsCost}PTS-${randomUUID().slice(0, 6).toUpperCase()}`;
    this.applyLoyaltyEvent(
      organizationId,
      {
        customerId: customer.id,
        type: 'canje',
        points: reward.pointsCost,
        reference: `Canje: ${reward.name} (${couponCode})`,
        eventKey: `redeem-${customer.id}-${reward.id}-${Date.now()}`,
      },
      actor,
    );
    customer.assignedCoupons = [couponCode, ...customer.assignedCoupons];
    customer.rewardCoupons = [
      {
        code: couponCode,
        name: reward.name,
        rewardType: reward.rewardType,
        productId: reward.productId,
        discountCents: reward.discountCents,
      },
      ...(customer.rewardCoupons ?? []),
    ];
    this.store.persistAndAudit();
    return { customer, reward, couponCode };
  }

  upsertCustomer(
    organizationId: string,
    input: UpsertCustomerInput,
    actor: { userId: string; fullName: string },
    source: ConsentRecord['source'] = 'restaurante',
  ): { customer: CustomerRecord } {
    const name = (input.name ?? '').trim();
    if (name.length < 2) {
      throw new BadRequestException('Escribe el nombre del cliente.');
    }
    const db = this.store.getRawDatabase();
    const list = db.customersByOrg[organizationId] ?? [];
    const existing = input.id ? list.find((c) => c.id === input.id) : null;
    const now = new Date().toISOString();
    const phone = (input.phone ?? existing?.phone ?? '').trim();
    const twin = phoneKey(phone)
      ? list.find((c) => c !== existing && phoneKey(c.phone) === phoneKey(phone))
      : undefined;
    // Con el teléfono repetido, los puntos y pedidos se repartirían entre las dos fichas
    if (twin && phoneKey(phone) !== phoneKey(existing?.phone)) {
      throw new ConflictException(`Ese teléfono ya es de ${twin.name}. Edita su ficha.`);
    }
    const unsubscribed = Boolean(input.unsubscribed ?? existing?.unsubscribed ?? false);
    const consentRecords = { ...existing?.consentRecords };
    const consent = (channel: ConsentChannel, asked: boolean | undefined, before = false) => {
      const granted = !unsubscribed && Boolean(asked ?? before);
      const known = consentRecords[channel];
      if (known ? known.granted !== granted : asked !== undefined) {
        consentRecords[channel] = { granted, at: now, source, by: actor.fullName };
      }
      return granted;
    };

    const saved: CustomerRecord = {
      id: existing?.id ?? `cust-${randomUUID()}`,
      organizationId,
      name,
      phone,
      email: (input.email ?? existing?.email ?? '').trim().toLowerCase(),
      group: input.group ?? existing?.group ?? 'nuevo',
      visitsCount: existing?.visitsCount ?? 0,
      lastPurchaseAt: existing?.lastPurchaseAt ?? null,
      preferences: (input.preferences ?? existing?.preferences ?? '').trim(),
      creditLimitCents: Math.max(
        0,
        Math.round(Number(input.creditLimitCents ?? existing?.creditLimitCents ?? 0)),
      ),
      creditBalanceCents: existing?.creditBalanceCents ?? 0,
      pointsBalance: existing?.pointsBalance ?? 0,
      autoDiscountPercent: Math.min(
        100,
        Math.max(
          0,
          Math.round(
            Number(input.autoDiscountPercent ?? existing?.autoDiscountPercent ?? 0) || 0,
          ),
        ),
      ),
      assignedCoupons: existing?.assignedCoupons ?? [],
      rewardCoupons: existing?.rewardCoupons,
      birthday:
        input.birthday === undefined ? (existing?.birthday ?? null) : parseBirthday(input.birthday),
      consentEmail: consent('email', input.consentEmail, existing?.consentEmail),
      consentWhatsapp: consent('whatsapp', input.consentWhatsapp, existing?.consentWhatsapp),
      consentSms: consent('sms', input.consentSms, existing?.consentSms),
      consentRecords,
      bouncedEmail: existing?.bouncedEmail,
      tags: input.tags === undefined ? (existing?.tags ?? []) : cleanTags(input.tags),
      doNotDisturb: input.doNotDisturb ?? existing?.doNotDisturb ?? false,
      unsubscribed,
      unsubscribedAt: unsubscribed ? (existing?.unsubscribedAt ?? now) : null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    db.customersByOrg[organizationId] = existing
      ? list.map((c) => (c.id === existing.id ? saved : c))
      : [saved, ...list];

    this.store.persistAndAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: unsubscribed ? 'crm.customer_unsubscribed' : 'crm.customer_saved',
      targetType: 'customer',
      targetId: saved.id,
      reason: unsubscribed
        ? `Cliente ${saved.name} dado de baja de campañas`
        : `Cliente guardado: ${saved.name} (${saved.group})`,
    });

    return { customer: saved };
  }

  /** Quita sus datos del directorio; ventas, puntos dados y cuentas por cobrar se conservan */
  deleteCustomer(
    organizationId: string,
    customerId: string,
    actor: { userId: string; fullName: string },
  ): { ok: true } {
    const db = this.store.getRawDatabase();
    const list = db.customersByOrg[organizationId] ?? [];
    const customer = list.find((c) => c.id === customerId);
    if (!customer) throw new NotFoundException('Este cliente ya no está en el directorio.');
    db.customersByOrg[organizationId] = list.filter((c) => c !== customer);
    this.store.persistAndAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'crm.customer_deleted',
      targetType: 'customer',
      targetId: customer.id,
      reason: `Cliente eliminado: ${customer.name} (${customer.pointsBalance} pts)`,
    });
    return { ok: true };
  }

  getCustomerLastOrder(
    organizationId: string,
    branchId: string,
    customerId: string,
  ): PersistedOrder | null {
    const db = this.store.getRawDatabase();
    const customer = (db.customersByOrg[organizationId] ?? []).find((c) => c.id === customerId);
    if (!customer) throw new NotFoundException('Cliente no encontrado.');
    const name = customer.name.trim().toLowerCase();
    const phone = customer.phone.replace(/\D/g, '');
    return (db.ordersByBranch[branchId] ?? [])
      .filter((o) => {
        if (o.elaborationStatus === 'cancelado') return false;
        const orderPhone = o.customer?.phone?.replace(/\D/g, '') ?? '';
        return (
          o.customer?.name?.trim().toLowerCase() === name ||
          (phone !== '' && orderPhone === phone)
        );
      })
      .reduce<PersistedOrder | null>(
        (last, o) => (last && last.createdAt >= o.createdAt ? last : o),
        null,
      );
  }

  importCustomersCsv(
    organizationId: string,
    csvText: string,
    actor: { userId: string; fullName: string },
  ): { importedCount: number } {
    const lines = (csvText ?? '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    let importedCount = 0;
    for (const line of lines) {
      if (line.toLowerCase().startsWith('nombre,')) continue;
      const [name, phone, email, groupRaw, permission] = line.split(',').map((p) => p.trim());
      if (!name || name.length < 2) continue;
      const group: CustomerGroup =
        groupRaw === 'vip' || groupRaw === 'frecuente' || groupRaw === 'corporativo'
          ? groupRaw
          : 'nuevo';
      const known = phoneKey(phone)
        ? (this.store.getRawDatabase().customersByOrg[organizationId] ?? []).find(
            (c) => phoneKey(c.phone) === phoneKey(phone),
          )
        : undefined;
      const accepts = /^(s[ií]|x|1)$/i.test(permission ?? '');
      this.upsertCustomer(
        organizationId,
        {
          id: known?.id,
          name,
          phone,
          ...(email ? { email } : {}),
          ...(groupRaw || !known ? { group } : {}),
          // Solo con un «sí» expreso; una columna vacía no quita el permiso que ya dio
          ...(accepts && !known?.unsubscribed
            ? { consentEmail: Boolean(email || known?.email), consentWhatsapp: Boolean(phone) }
            : {}),
        },
        actor,
        'importacion',
      );
      importedCount += 1;
    }
    return { importedCount };
  }

  getCampaignAudience(
    organizationId: string,
    channel: 'whatsapp' | 'email' | 'sms',
  ): { eligible: CustomerRecord[]; excludedUnsubscribedCount: number } {
    const db = this.store.getRawDatabase();
    const all = db.customersByOrg[organizationId] ?? [];
    const excludedUnsubscribedCount = all.filter((c) => c.unsubscribed).length;
    const eligible = all.filter((c) => canReceivePromos(c, channel));
    return { eligible, excludedUnsubscribedCount };
  }

  /** El cliente pidió por WhatsApp no recibir promociones. Devuelve cuántas fichas cambió */
  unsubscribeByPhone(organizationId: string, phone: string): number {
    const key = phoneKey(phone);
    const matches = (this.store.getRawDatabase().customersByOrg[organizationId] ?? []).filter(
      (c) => key !== '' && phoneKey(c.phone) === key && !c.unsubscribed,
    );
    for (const c of matches) {
      this.upsertCustomer(
        organizationId,
        { id: c.id, name: c.name, unsubscribed: true },
        { userId: 'whatsapp', fullName: c.name },
        'whatsapp',
      );
    }
    return matches.length;
  }

  /**
   * Acumula, canjea o revierte puntos por reembolso de forma idempotente (eventKey).
   * Garantiza que un reembolso revierte puntos UNA SOLA VEZ.
   */
  applyLoyaltyEvent(
    organizationId: string,
    input: LoyaltyEventInput,
    actor: { userId: string; fullName: string },
  ): { customer: CustomerRecord; duplicateIgnored: boolean; entry: LoyaltyPointEntry | null } {
    const db = this.store.getRawDatabase();
    const customer = (db.customersByOrg[organizationId] ?? []).find(
      (c) => c.id === input.customerId,
    );
    if (!customer) throw new NotFoundException('Cliente no encontrado.');

    const ledger = db.loyaltyLedgerByOrg[organizationId] ?? [];
    const existing = ledger.find((e) => e.eventKey === input.eventKey.trim());
    if (existing) {
      return { customer, duplicateIgnored: true, entry: existing };
    }

    const pts = Math.max(1, Math.round(Number(input.points) || 0));
    const delta = input.type === 'acumulacion' ? pts : -pts;
    customer.pointsBalance = Math.max(0, customer.pointsBalance + delta);
    customer.updatedAt = new Date().toISOString();

    const entry: LoyaltyPointEntry = {
      id: `loy-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      organizationId,
      customerId: customer.id,
      type: input.type,
      pointsDelta: delta,
      reference: input.reference.trim() || 'S/R',
      eventKey: input.eventKey.trim(),
      createdAt: customer.updatedAt,
    };

    db.loyaltyLedgerByOrg[organizationId] = [entry, ...ledger];
    this.store.persistAndAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: `crm.loyalty_${input.type}`,
      targetType: 'customer',
      targetId: customer.id,
      reason: `${input.type}: ${delta > 0 ? '+' : ''}${delta} pts (${entry.reference})`,
    });

    return { customer, duplicateIgnored: false, entry };
  }

  listReservations(organizationId: string, branchId: string): ReservationRecord[] {
    if (!this.store.findBranchScoped(organizationId, branchId)) {
      throw new NotFoundException('Sucursal no encontrada.');
    }
    return [...(this.store.getRawDatabase().reservationsByBranch[branchId] ?? [])].sort(
      (a, b) =>
        a.dateLocal.localeCompare(b.dateLocal) || a.timeLocal.localeCompare(b.timeLocal),
    );
  }

  /** Cambia los datos de una reserva que todavía no llega */
  updateReservation(
    organizationId: string,
    branchId: string,
    reservationId: string,
    input: CreateReservationInput,
    actor: { userId: string; fullName: string },
  ): { reservation: ReservationRecord } {
    const db = this.store.getRawDatabase();
    const all = db.reservationsByBranch[branchId] ?? [];
    const reservation = all.find(
      (r) => r.id === reservationId && r.organizationId === organizationId,
    );
    if (!reservation) throw new NotFoundException('Reserva no encontrada.');
    if (reservation.status !== 'confirmada' && reservation.status !== 'lista_espera') {
      throw new ConflictException('Solo se pueden cambiar reservas que no han llegado.');
    }
    const customerName = (input.customerName ?? '').trim();
    if (customerName.length < 2) {
      throw new BadRequestException('Indica el nombre de quien reserva.');
    }
    if (!isIsoDate(input.dateLocal) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.timeLocal)) {
      throw new BadRequestException('La fecha o la hora de la reserva no es válida.');
    }
    const partySize = Math.max(1, Math.round(Number(input.partySize) || 2));
    const durationMinutes = Math.max(30, Math.round(Number(input.durationMinutes) || 90));
    const areaId = input.areaId || reservation.areaId;
    const table = this.findFreeTable(
      branchId,
      { ...input, areaId, partySize, durationMinutes },
      reservation.id,
    );
    if (!table && !input.allowWaitlist) {
      throw new ConflictException(
        'No hay mesa libre a esa hora. Cambia la hora o la mesa, o mándala a lista de espera.',
      );
    }
    const moved =
      reservation.dateLocal !== input.dateLocal || reservation.timeLocal !== input.timeLocal;
    Object.assign(reservation, {
      dateLocal: input.dateLocal,
      timeLocal: input.timeLocal,
      durationMinutes,
      partySize,
      areaId: table?.areaId ?? areaId,
      tableId: table?.id ?? null,
      tableNumber: table?.number ?? null,
      customerName,
      customerPhone: (input.customerPhone ?? '').trim(),
      notes: (input.notes ?? '').trim(),
      status: table ? 'confirmada' : 'lista_espera',
      updatedAt: new Date().toISOString(),
    } satisfies Partial<ReservationRecord>);
    if (moved) {
      // La confirmación y el recordatorio eran para la fecha anterior
      reservation.reminderSent = false;
      delete reservation.attendanceConfirmedAt;
      reservation.scheduledAt = reservation.updatedAt;
    }
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'crm.reservation_updated',
      targetType: 'reservation',
      targetId: reservation.id,
      reason: `Reserva cambiada: ${reservation.dateLocal} ${reservation.timeLocal} (${partySize} personas)`,
    });
    return { reservation };
  }

  /** Mesa a la que se puede mover una reserva: la misma, otra del salón u otra zona */
  tableToMove(
    branchId: string,
    reservation: ReservationRecord,
    wanted: { dateLocal: string; timeLocal: string; partySize: number },
  ): { id: string; areaId: string } | null {
    const floor = this.store.getRawDatabase().floorsByBranch[branchId];
    const base = { ...wanted, durationMinutes: reservation.durationMinutes };
    const current = floor?.tables.find((t) => t.id === reservation.tableId);
    if (current && current.capacity >= wanted.partySize) {
      const same = this.findFreeTable(
        branchId,
        { ...base, areaId: current.areaId, tableId: current.id },
        reservation.id,
      );
      if (same) return same;
    }
    const areas = new Set([reservation.areaId, ...(floor?.areas ?? []).map((a) => a.id)]);
    for (const areaId of areas) {
      const table = this.findFreeTable(branchId, { ...base, areaId }, reservation.id);
      if (table) return table;
    }
    return null;
  }

  /** Primera mesa libre en ese horario (la pedida, o una del salón donde quepan) */
  private findFreeTable(
    branchId: string,
    wanted: {
      dateLocal: string;
      timeLocal: string;
      durationMinutes: number;
      partySize: number;
      areaId: string;
      tableId?: string | null;
    },
    ignoreReservationId?: string,
  ) {
    const db = this.store.getRawDatabase();
    const sameDate = (db.reservationsByBranch[branchId] ?? []).filter(
      (r) =>
        r.id !== ignoreReservationId &&
        r.dateLocal === wanted.dateLocal &&
        (r.status === 'confirmada' || r.status === 'llegada'),
    );
    return (db.floorsByBranch[branchId]?.tables ?? [])
      .filter((t) =>
        wanted.tableId
          ? t.id === wanted.tableId
          : t.areaId === wanted.areaId && t.capacity >= wanted.partySize,
      )
      .find(
        (t) =>
          !sameDate.some(
            (r) =>
              r.tableId === t.id &&
              reservationIntervalsOverlap(
                r.timeLocal,
                r.durationMinutes,
                wanted.timeLocal,
                wanted.durationMinutes,
              ),
          ),
      );
  }

  /**
   * Crea reserva bloqueando traslapes horarios de manera transaccional (409 Conflict).
   */
  createReservation(
    organizationId: string,
    branchId: string,
    input: CreateReservationInput,
    actor: { userId: string; fullName: string },
  ): { reservation: ReservationRecord } {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada.');

    const customerName = (input.customerName ?? '').trim();
    if (customerName.length < 2) {
      throw new BadRequestException('Indica el nombre de quien reserva.');
    }
    if (!isIsoDate(input.dateLocal) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.timeLocal)) {
      throw new BadRequestException('La fecha o la hora de la reserva no es válida.');
    }
    if (
      input.source === 'portal_web' &&
      input.dateLocal < localDate(new Date().toISOString(), branch.timezone)
    ) {
      throw new BadRequestException('Elige una fecha a partir de hoy.');
    }
    const partySize = Math.max(1, Math.round(Number(input.partySize) || 2));
    const durationMinutes = Math.max(30, Math.round(Number(input.durationMinutes) || 90));
    const db = this.store.getRawDatabase();
    const floor = db.floorsByBranch[branchId];
    const reservations = db.reservationsByBranch[branchId] ?? [];

    const requestedAreaId = input.areaId || floor?.areas[0]?.id || 'salon';
    const assignedTable = this.findFreeTable(branchId, {
      ...input,
      areaId: requestedAreaId,
      partySize,
      durationMinutes,
    });

    let status: ReservationStatus = 'confirmada';
    if (!assignedTable) {
      if (input.allowWaitlist) {
        status = 'lista_espera';
      } else {
        throw new ConflictException(
          'No hay disponibilidad para esa mesa/zona en la franja horaria solicitada (reserva incompatible bloqueada).',
        );
      }
    }

    const now = new Date().toISOString();
    const reservation: ReservationRecord = {
      id: `res-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      organizationId,
      branchId,
      dateLocal: input.dateLocal,
      timeLocal: input.timeLocal,
      durationMinutes,
      partySize,
      areaId: assignedTable?.areaId ?? requestedAreaId,
      tableId: assignedTable?.id ?? null,
      tableNumber: assignedTable?.number ?? null,
      customerId:
        linkedCustomer(db.customersByOrg[organizationId] ?? [], {
          customerId: input.customerId ?? undefined,
          phone: input.customerPhone,
        })?.id ?? null,
      customerName,
      customerPhone: (input.customerPhone ?? '').trim(),
      notes: (input.notes ?? '').trim(),
      status,
      reminderSent: false,
      linkedOrderId: null,
      source: input.source ?? 'manual',
      campaign: campaignOf(db, branchId, input.campaign),
      createdAt: now,
      updatedAt: now,
    };

    db.reservationsByBranch[branchId] = [reservation, ...reservations];
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'crm.reservation_created',
      targetType: 'reservation',
      targetId: reservation.id,
      reason: `Reserva ${status} ${reservation.dateLocal} ${reservation.timeLocal} (${partySize} pax, ${assignedTable ? `Mesa ${assignedTable.number}` : 'Lista espera'})`,
    });

    return { reservation };
  }

  updateReservationStatus(
    organizationId: string,
    branchId: string,
    reservationId: string,
    action: ReservationStatus | 'recordatorio',
    actor: { userId: string; fullName: string },
  ): { reservation: ReservationRecord; linkedOrderId: string | null } {
    const db = this.store.getRawDatabase();
    const reservation = (db.reservationsByBranch[branchId] ?? []).find(
      (r) => r.id === reservationId && r.organizationId === organizationId,
    );
    if (!reservation) throw new NotFoundException('Reserva no encontrada.');

    const now = new Date().toISOString();
    if (action === 'recordatorio') {
      reservation.reminderSent = true;
      reservation.updatedAt = now;
      this.store.persistAndAudit({
        organizationId,
        branchId,
        actorUserId: actor.userId,
        actorName: actor.fullName,
        action: 'crm.reservation_reminder',
        targetType: 'reservation',
        targetId: reservation.id,
        reason: `Recordatorio enviado a ${reservation.customerName}`,
      });
      return { reservation, linkedOrderId: reservation.linkedOrderId };
    }

    reservation.status = action;
    reservation.updatedAt = now;

    // Al marcar llegada, vincular automáticamente cuenta en la mesa reservada
    if (action === 'llegada' && !reservation.linkedOrderId) {
      const created = this.orders.createOrder(
        organizationId,
        branchId,
        {
          channel: 'mesa',
          tableId: reservation.tableId,
          guests: reservation.partySize,
          customer: {
            name: reservation.customerName,
            phone: reservation.customerPhone || undefined,
          },
        },
        actor,
      );
      reservation.linkedOrderId = created.order.id;
    }

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: `crm.reservation_${action}`,
      targetType: 'reservation',
      targetId: reservation.id,
      reason: `Reserva de ${reservation.customerName} actualizada a ${action}${reservation.linkedOrderId ? ` (cuenta ${reservation.linkedOrderId})` : ''}`,
    });

    return { reservation, linkedOrderId: reservation.linkedOrderId };
  }
}
