import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import { calculatePersistedOrderTotalCents } from '@mesa-norte/contracts';
import type {
  CfdiCancellationReason,
  CfdiGlobalPeriodicity,
  CreditNoteRecord,
  FiscalCancellationWorkflow,
  FiscalCycleOverviewResponse,
  GlobalEligibleTicket,
  GlobalExcludedTicket,
  GlobalPreviewV3Response,
  GlobalTicketCorrectionRequest,
  PaymentComplementRecord,
  PayrollStampRecord,
  SessionContext,
  StampLedgerEntry,
  StampPoolAccount,
  StampReservationRecord,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';

export interface TopUpStampsInput {
  entityRfc?: string;
  quantity: number;
  providerCostCents?: number;
  salePriceCents?: number;
  lowBalanceThreshold?: number;
  planCode?: string;
  notes?: string;
  idempotencyKey?: string;
}

export interface ReconcileStampsInput {
  entityRfc?: string;
  providerReportedBalance: number;
  notes?: string;
}

export interface ReserveStampInput {
  entityRfc?: string;
  operationKey: string;
  workerId: string;
  notes?: string;
}

export interface CreatePaymentComplementInput {
  branchId: string;
  originRef: string;
  originInvoiceId?: string | null;
  originUuid?: string | null;
  totalOperationCents: number;
  paidAmountCents: number;
  paymentForm?: string;
  paymentDate: string; // YYYY-MM-DD
  fiscalSeries?: string;
  idempotencyKey?: string;
  simulateRejection?: boolean;
}

export interface CreateCreditNoteInput {
  branchId: string;
  originInvoiceId?: string | null;
  originUuid?: string | null;
  recipientRfc: string;
  amountCents: number;
  reason: string;
  fiscalSeries?: string;
  refundMoneyExecuted?: boolean;
  accountingReversalExecuted?: boolean;
  idempotencyKey?: string;
}

export interface RequestCancellationWorkflowInput {
  branchId: string;
  invoiceId: string;
  reason: CfdiCancellationReason;
  requiresReceiverAcceptance?: boolean;
  replacementUuid?: string | null;
  actionCancelCfdi?: boolean;
  actionRefundMoney?: boolean;
  actionReverseAccounting?: boolean;
  notes?: string;
}

export interface RequestGlobalCorrectionInput {
  branchId: string;
  orderId: string;
  recipientRfc: string;
  recipientName: string;
  reason: string;
}

export interface StampPayrollReceiptInput {
  branchId: string;
  payrollPeriodId: string;
  payrollReceiptId: string;
  fiscalSeries?: string;
  simulateRejection?: boolean;
  idempotencyKey?: string;
}

@Injectable()
export class FiscalCycleService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
  ) {}

  private assertRole(session: SessionContext): void {
    const allowed =
      session.role === 'owner' ||
      session.role === 'manager' ||
      session.role === 'accounting';
    if (!allowed) {
      throw new ForbiddenException(
        'Solo Dueño, Gerente o Contador autorizado pueden operar el ciclo fiscal.',
      );
    }
  }

  private assertBranch(session: SessionContext, branchId: string): void {
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('Sin permiso sobre la sucursal solicitada.');
    }
  }

  private ensureCollections(orgId: string) {
    const db = this.store.getRawDatabase();
    db.fiscalStampPoolsByOrg = db.fiscalStampPoolsByOrg ?? {};
    db.fiscalStampLedgerByOrg = db.fiscalStampLedgerByOrg ?? {};
    db.fiscalStampReservationsByOrg = db.fiscalStampReservationsByOrg ?? {};
    db.fiscalPaymentComplementsByOrg = db.fiscalPaymentComplementsByOrg ?? {};
    db.fiscalCreditNotesByOrg = db.fiscalCreditNotesByOrg ?? {};
    db.fiscalCancellationWorkflowsByOrg = db.fiscalCancellationWorkflowsByOrg ?? {};
    db.fiscalGlobalCorrectionsByOrg = db.fiscalGlobalCorrectionsByOrg ?? {};
    db.fiscalPayrollStampsByOrg = db.fiscalPayrollStampsByOrg ?? {};

    db.fiscalStampPoolsByOrg[orgId] = db.fiscalStampPoolsByOrg[orgId] ?? [];
    db.fiscalStampLedgerByOrg[orgId] = db.fiscalStampLedgerByOrg[orgId] ?? [];
    db.fiscalStampReservationsByOrg[orgId] = db.fiscalStampReservationsByOrg[orgId] ?? [];
    db.fiscalPaymentComplementsByOrg[orgId] = db.fiscalPaymentComplementsByOrg[orgId] ?? [];
    db.fiscalCreditNotesByOrg[orgId] = db.fiscalCreditNotesByOrg[orgId] ?? [];
    db.fiscalCancellationWorkflowsByOrg[orgId] = db.fiscalCancellationWorkflowsByOrg[orgId] ?? [];
    db.fiscalGlobalCorrectionsByOrg[orgId] = db.fiscalGlobalCorrectionsByOrg[orgId] ?? [];
    db.fiscalPayrollStampsByOrg[orgId] = db.fiscalPayrollStampsByOrg[orgId] ?? [];

    return {
      db,
      pools: db.fiscalStampPoolsByOrg[orgId]!,
      ledger: db.fiscalStampLedgerByOrg[orgId]!,
      reservations: db.fiscalStampReservationsByOrg[orgId]!,
      complements: db.fiscalPaymentComplementsByOrg[orgId]!,
      creditNotes: db.fiscalCreditNotesByOrg[orgId]!,
      cancellations: db.fiscalCancellationWorkflowsByOrg[orgId]!,
      globalCorrections: db.fiscalGlobalCorrectionsByOrg[orgId]!,
      payrollStamps: db.fiscalPayrollStampsByOrg[orgId]!,
    };
  }

  private resolveEntityRfc(session: SessionContext, branchId: string, overrideRfc?: string): string {
    if (overrideRfc?.trim()) return overrideRfc.trim().toUpperCase();
    const db = this.store.getRawDatabase();
    const entity = db.fiscalEntitiesByOrg?.[session.organization.id]?.[0];
    if (entity?.rfc) return entity.rfc;
    const cfg = db.cfdiTaxpayerConfigByBranch?.[branchId];
    return cfg?.issuerRfc || 'XAXX010101000';
  }

  private ensurePool(orgId: string, entityRfc: string): StampPoolAccount {
    const { pools } = this.ensureCollections(orgId);
    const rfc = entityRfc.trim().toUpperCase();
    let pool = pools.find((p) => p.entityRfc === rfc);
    if (!pool) {
      pool = {
        id: `spool-${rfc}-${crypto.randomBytes(2).toString('hex')}`,
        organizationId: orgId,
        entityRfc: rfc,
        planCode: 'sandbox_default',
        available: 0,
        reserved: 0,
        consumed: 0,
        expired: 0,
        providerCostCents: 65,
        salePriceCents: 150,
        lowBalanceThreshold: 5,
        providerReportedBalance: null,
        lastReconciledAt: null,
        reconciledBy: null,
        updatedAt: new Date().toISOString(),
      };
      pools.push(pool);
    }
    return pool;
  }

  private appendLedger(
    orgId: string,
    pool: StampPoolAccount,
    entry: Omit<StampLedgerEntry, 'id' | 'organizationId' | 'poolId' | 'entityRfc' | 'balanceAvailableAfter' | 'createdAt'>,
  ): StampLedgerEntry {
    const { ledger } = this.ensureCollections(orgId);
    const row: StampLedgerEntry = {
      id: `slg-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      poolId: pool.id,
      entityRfc: pool.entityRfc,
      balanceAvailableAfter: pool.available,
      createdAt: new Date().toISOString(),
      ...entry,
    };
    ledger.unshift(row);
    return row;
  }

  getOverview(
    session: SessionContext,
    branchId: string,
    entityRfcOverride?: string,
    requestId = 'req-fc-ov',
  ): FiscalCycleOverviewResponse {
    this.assertRole(session);
    this.assertBranch(session, branchId);
    const orgId = session.organization.id;
    const entityRfc = this.resolveEntityRfc(session, branchId, entityRfcOverride);
    const pool = this.ensurePool(orgId, entityRfc);
    const { db, ledger, complements, creditNotes, cancellations, globalCorrections, payrollStamps } =
      this.ensureCollections(orgId);

    const hrReceipts = db.hrPayrollReceiptsByOrg?.[orgId] ?? [];
    const availablePayrollReceipts = hrReceipts.map((r) => ({
      periodId: r.periodId,
      receiptId: r.id,
      employeeName: r.employeeName,
      netPayCents: r.netPayCents,
      status: r.activeCfdiUuid ? 'timbrado' : 'pendiente',
    }));

    return {
      requestId,
      organizationId: orgId,
      branchId,
      entityRfc,
      stampPool: pool,
      stampLedger: ledger.filter((l) => l.entityRfc === entityRfc),
      lowBalanceAlert: pool.available <= pool.lowBalanceThreshold,
      paymentComplements: complements.filter((c) => c.branchId === branchId),
      creditNotes: creditNotes.filter((n) => n.branchId === branchId),
      cancellationWorkflows: cancellations.filter((c) => c.branchId === branchId),
      globalCorrections: globalCorrections.filter((g) => g.branchId === branchId),
      payrollStamps: payrollStamps.filter((p) => p.branchId === branchId),
      availablePayrollReceipts,
      sandboxNotice:
        'Modo Sandbox activo: ningún timbrado, cancelación, nota de crédito ni recibo de nómina se envía al SAT real.',
    };
  }

  // ── Libro de timbres (Superadmin / Owner) ────────────────────────────────

  topUpStamps(
    session: SessionContext,
    branchId: string,
    input: TopUpStampsInput,
  ): { pool: StampPoolAccount; ledgerEntry: StampLedgerEntry; deduplicated: boolean } {
    this.assertRole(session);
    const qty = Math.floor(Number(input.quantity || 0));
    if (qty <= 0) {
      throw new BadRequestException('La recarga de timbres debe ser un entero mayor a 0.');
    }
    const orgId = session.organization.id;
    const entityRfc = this.resolveEntityRfc(session, branchId, input.entityRfc);
    const pool = this.ensurePool(orgId, entityRfc);
    const { ledger } = this.ensureCollections(orgId);

    const idemKey = input.idempotencyKey?.trim() || null;
    if (idemKey) {
      const dup = ledger.find((l) => l.idempotencyKey === idemKey);
      if (dup) {
        return { pool, ledgerEntry: dup, deduplicated: true };
      }
    }

    pool.available += qty;
    if (typeof input.providerCostCents === 'number' && input.providerCostCents >= 0) {
      pool.providerCostCents = Math.round(input.providerCostCents);
    }
    if (typeof input.salePriceCents === 'number' && input.salePriceCents >= 0) {
      pool.salePriceCents = Math.round(input.salePriceCents);
    }
    if (typeof input.lowBalanceThreshold === 'number' && input.lowBalanceThreshold >= 0) {
      pool.lowBalanceThreshold = Math.floor(input.lowBalanceThreshold);
    }
    if (input.planCode?.trim()) {
      pool.planCode = input.planCode.trim();
    }
    pool.updatedAt = new Date().toISOString();

    const ledgerEntry = this.appendLedger(orgId, pool, {
      kind: 'recarga',
      quantity: qty,
      deltaAvailable: qty,
      deltaReserved: 0,
      deltaConsumed: 0,
      idempotencyKey: idemKey,
      commercialFolio: null,
      fiscalSeries: null,
      referenceId: null,
      notes: input.notes?.trim() || `Recarga de ${qty} timbres para ${entityRfc}`,
      actorName: session.user.fullName,
    });

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'fiscal.stamps_topped_up',
      targetType: 'fiscal_stamp_pool',
      targetId: pool.id,
      reason: `Recarga de ${qty} timbres para RFC ${entityRfc} (disponibles: ${pool.available})`,
    });

    return { pool, ledgerEntry, deduplicated: false };
  }

  reconcileStamps(
    session: SessionContext,
    branchId: string,
    input: ReconcileStampsInput,
  ): { pool: StampPoolAccount; diff: number } {
    this.assertRole(session);
    const reported = Math.floor(Number(input.providerReportedBalance));
    if (!Number.isFinite(reported) || reported < 0) {
      throw new BadRequestException('El saldo reportado por el proveedor debe ser un entero >= 0.');
    }
    const orgId = session.organization.id;
    const entityRfc = this.resolveEntityRfc(session, branchId, input.entityRfc);
    const pool = this.ensurePool(orgId, entityRfc);
    const diff = reported - pool.available;

    pool.providerReportedBalance = reported;
    pool.lastReconciledAt = new Date().toISOString();
    pool.reconciledBy = session.user.fullName;
    pool.updatedAt = pool.lastReconciledAt;

    if (diff !== 0) {
      this.appendLedger(orgId, pool, {
        kind: 'ajuste_conciliacion',
        quantity: Math.abs(diff),
        deltaAvailable: 0,
        deltaReserved: 0,
        deltaConsumed: 0,
        idempotencyKey: null,
        commercialFolio: null,
        fiscalSeries: null,
        referenceId: null,
        notes:
          input.notes?.trim() ||
          `Diferencia conciliación proveedor: reportado ${reported} vs local ${pool.available}`,
        actorName: session.user.fullName,
      });
    }

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'fiscal.stamps_reconciled',
      targetType: 'fiscal_stamp_pool',
      targetId: pool.id,
      reason: `Conciliación de timbres ${entityRfc}: proveedor=${reported}, local=${pool.available}`,
    });

    return { pool, diff };
  }

  /**
   * Reserva atómica de 1 timbre sin sobregiro.
   * Si dos trabajadores compiten por 1 único timbre disponible, el primero reserva y el segundo recibe 409.
   */
  reserveOneStamp(
    session: SessionContext,
    branchId: string,
    input: ReserveStampInput,
  ): { reservation: StampReservationRecord; pool: StampPoolAccount; deduplicated: boolean } {
    this.assertRole(session);
    const orgId = session.organization.id;
    const entityRfc = this.resolveEntityRfc(session, branchId, input.entityRfc);
    const pool = this.ensurePool(orgId, entityRfc);
    const { reservations } = this.ensureCollections(orgId);

    const opKey = (input.operationKey ?? '').trim();
    if (!opKey) {
      throw new BadRequestException('Se requiere operationKey para reservar un timbre.');
    }

    const existing = reservations.find(
      (r) => r.entityRfc === entityRfc && r.operationKey === opKey && r.status !== 'liberado',
    );
    if (existing) {
      return { reservation: existing, pool, deduplicated: true };
    }

    if (pool.available < 1) {
      throw new ConflictException({
        code: 'INSUFFICIENT_STAMPS',
        message: `Sin timbres disponibles para RFC ${entityRfc}. No se permite sobregiro.`,
      });
    }

    // Mutación síncrona indivisible en el event loop (equivalente a UPDATE ... WHERE available >= 1)
    pool.available -= 1;
    pool.reserved += 1;
    pool.updatedAt = new Date().toISOString();

    const reservation: StampReservationRecord = {
      id: `sres-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      poolId: pool.id,
      entityRfc,
      operationKey: opKey,
      workerId: input.workerId?.trim() || session.user.id,
      status: 'reservado',
      createdAt: pool.updatedAt,
      updatedAt: pool.updatedAt,
    };
    reservations.unshift(reservation);

    this.appendLedger(orgId, pool, {
      kind: 'reserva',
      quantity: 1,
      deltaAvailable: -1,
      deltaReserved: 1,
      deltaConsumed: 0,
      idempotencyKey: `reserve:${opKey}`,
      commercialFolio: null,
      fiscalSeries: null,
      referenceId: reservation.id,
      notes: input.notes?.trim() || `Reserva atómica para ${opKey} (worker ${reservation.workerId})`,
      actorName: session.user.fullName,
    });

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'fiscal.stamp_reserved',
      targetType: 'fiscal_stamp_reservation',
      targetId: reservation.id,
      reason: `Timbre reservado por ${reservation.workerId} para ${opKey}`,
    });

    return { reservation, pool, deduplicated: false };
  }

  private consumeReservation(
    session: SessionContext,
    pool: StampPoolAccount,
    reservation: StampReservationRecord,
    commercialFolio: string,
    fiscalSeries: string,
    notes: string,
  ): StampLedgerEntry {
    if (reservation.status === 'consumido') {
      const { ledger } = this.ensureCollections(session.organization.id);
      const found = ledger.find((l) => l.referenceId === reservation.id && l.kind === 'consumo');
      if (found) return found;
    }
    pool.reserved = Math.max(0, pool.reserved - 1);
    pool.consumed += 1;
    pool.updatedAt = new Date().toISOString();
    reservation.status = 'consumido';
    reservation.updatedAt = pool.updatedAt;

    return this.appendLedger(session.organization.id, pool, {
      kind: 'consumo',
      quantity: 1,
      deltaAvailable: 0,
      deltaReserved: -1,
      deltaConsumed: 1,
      idempotencyKey: `consume:${reservation.operationKey}`,
      commercialFolio,
      fiscalSeries,
      referenceId: reservation.id,
      notes,
      actorName: session.user.fullName,
    });
  }

  releaseReservation(
    session: SessionContext,
    branchId: string,
    reservationId: string,
    notes?: string,
  ): { reservation: StampReservationRecord; pool: StampPoolAccount } {
    this.assertRole(session);
    const orgId = session.organization.id;
    const { pools, reservations } = this.ensureCollections(orgId);
    const reservation = reservations.find((r) => r.id === reservationId);
    if (!reservation) throw new NotFoundException('Reserva de timbre no encontrada.');
    const pool = pools.find((p) => p.id === reservation.poolId);
    if (!pool) throw new NotFoundException('Bolsa de timbres no encontrada.');

    if (reservation.status === 'reservado') {
      pool.reserved = Math.max(0, pool.reserved - 1);
      pool.available += 1;
      pool.updatedAt = new Date().toISOString();
      reservation.status = 'liberado';
      reservation.updatedAt = pool.updatedAt;

      this.appendLedger(orgId, pool, {
        kind: 'liberacion',
        quantity: 1,
        deltaAvailable: 1,
        deltaReserved: -1,
        deltaConsumed: 0,
        idempotencyKey: `release:${reservation.id}`,
        commercialFolio: null,
        fiscalSeries: null,
        referenceId: reservation.id,
        notes: notes?.trim() || `Timbre liberado sin cobro (reintento/rechazo)`,
        actorName: session.user.fullName,
      });

      this.store.persistAndAudit({
        organizationId: orgId,
        branchId,
        actorUserId: session.user.id,
        actorName: session.user.fullName,
        action: 'fiscal.stamp_released',
        targetType: 'fiscal_stamp_reservation',
        targetId: reservation.id,
        reason: `Timbre liberado para ${reservation.operationKey}`,
      });
    }

    return { reservation, pool };
  }

  // ── Previsualización avanzada de Factura Global y corrección fiscal ──────

  previewGlobalV3(
    session: SessionContext,
    branchId: string,
    periodicity: CfdiGlobalPeriodicity,
    periodLabel: string,
    requestId = 'req-fc-gprev',
  ): GlobalPreviewV3Response {
    this.assertRole(session);
    this.assertBranch(session, branchId);
    const db = this.store.getRawDatabase();
    const orders = db.ordersByBranch?.[branchId] ?? [];
    const invoices = db.cfdiInvoicesByOrg?.[session.organization.id] ?? [];

    const eligibleTickets: GlobalEligibleTicket[] = [];
    const excludedTickets: GlobalExcludedTicket[] = [];

    for (const order of orders) {
      const paidCents = (db.paymentsByBranch?.[branchId] ?? [])
        .filter((p) => p.orderId === order.id)
        .reduce((sum, p) => sum + p.amountAppliedCents, 0);
      const refundedCents = (db.refundsByBranch?.[branchId] ?? [])
        .filter((r) => r.orderId === order.id)
        .reduce((sum, r) => sum + r.amountCents, 0);
      // Facturable: lo vendido (sin líneas canceladas) menos lo reembolsado
      const orderTotalCents = Math.max(
        0,
        refundedCents > 0
          ? Math.min(calculatePersistedOrderTotalCents(order), paidCents - refundedCents)
          : calculatePersistedOrderTotalCents(order),
      );

      const activeInvoice = invoices.find(
        (inv) =>
          inv.branchId === branchId &&
          inv.scope === 'restaurant_to_guest' &&
          inv.status === 'timbrado' &&
          inv.orderIds.includes(order.id),
      );
      if (activeInvoice) {
        excludedTickets.push({
          orderId: order.id,
          folio: order.folio,
          totalCents: orderTotalCents,
          reason:
            activeInvoice.invoiceKind === 'global'
              ? 'ya_en_factura_global'
              : 'ya_facturado_individual',
          linkedInvoiceId: activeInvoice.id,
          linkedUuid: activeInvoice.uuid,
        });
        continue;
      }

      if (order.paymentStatus !== 'pagado') {
        excludedTickets.push({
          orderId: order.id,
          folio: order.folio,
          totalCents: orderTotalCents,
          reason: 'no_pagado',
          linkedInvoiceId: null,
          linkedUuid: null,
        });
        continue;
      }

      eligibleTickets.push({
        orderId: order.id,
        folio: order.folio,
        totalCents: orderTotalCents,
        paidAt: order.updatedAt,
      });
    }

    return {
      requestId,
      periodicity,
      periodLabel: periodLabel || new Date().toISOString().slice(0, 7),
      eligibleTickets,
      excludedTickets,
      totalTicketsEvaluated: orders.length,
      eligibleCount: eligibleTickets.length,
      excludedCount: excludedTickets.length,
      totalEligibleCents: eligibleTickets.reduce((s, t) => s + t.totalCents, 0),
    };
  }

  requestGlobalTicketCorrection(
    session: SessionContext,
    input: RequestGlobalCorrectionInput,
  ): { correction: GlobalTicketCorrectionRequest } {
    this.assertRole(session);
    this.assertBranch(session, input.branchId);
    const db = this.store.getRawDatabase();
    const order = (db.ordersByBranch?.[input.branchId] ?? []).find((o) => o.id === input.orderId);
    if (!order) throw new NotFoundException('Ticket no encontrado en esta sucursal.');

    const globalInv = (db.cfdiInvoicesByOrg?.[session.organization.id] ?? []).find(
      (i) =>
        i.branchId === input.branchId &&
        i.invoiceKind === 'global' &&
        i.status === 'timbrado' &&
        i.orderIds.includes(order.id),
    );
    if (!globalInv || !globalInv.uuid) {
      throw new BadRequestException(
        'Este ticket no se encuentra dentro de una factura global vigente.',
      );
    }

    const { globalCorrections } = this.ensureCollections(session.organization.id);
    const correction: GlobalTicketCorrectionRequest = {
      id: `gcor-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      branchId: input.branchId,
      globalInvoiceId: globalInv.id,
      globalUuid: globalInv.uuid,
      orderId: order.id,
      orderFolio: order.folio,
      recipientRfc: input.recipientRfc.trim().toUpperCase(),
      recipientName: input.recipientName.trim().toUpperCase(),
      status: 'revision_fiscal_requerida',
      reason:
        input.reason.trim() ||
        'Ticket incluido en factura global vigente: requiere validación fiscal (cancelación/sustitución global o nota de crédito).',
      createdBy: session.user.fullName,
      createdAt: new Date().toISOString(),
    };
    globalCorrections.unshift(correction);

    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: input.branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'fiscal.global_correction_requested',
      targetType: 'fiscal_global_correction',
      targetId: correction.id,
      reason: `Corrección fiscal solicitada para ticket ${order.folio} dentro de global ${globalInv.uuid}`,
    });

    return { correction };
  }

  // ── Complementos de pago (PPD parcialidades) ─────────────────────────────

  createPaymentComplement(
    session: SessionContext,
    input: CreatePaymentComplementInput,
  ): { complement: PaymentComplementRecord; pool: StampPoolAccount } {
    this.assertRole(session);
    this.assertBranch(session, input.branchId);
    const orgId = session.organization.id;
    const entityRfc = this.resolveEntityRfc(session, input.branchId);
    const pool = this.ensurePool(orgId, entityRfc);
    const { complements } = this.ensureCollections(orgId);

    const totalOp = Math.round(Number(input.totalOperationCents || 0));
    const paidAmount = Math.round(Number(input.paidAmountCents || 0));
    if (totalOp <= 0 || paidAmount <= 0) {
      throw new BadRequestException('El monto total de la operación y del pago deben ser mayores a 0.');
    }

    const prior = complements.filter(
      (c) =>
        c.branchId === input.branchId &&
        c.originRef === input.originRef.trim() &&
        c.status === 'timbrado_sandbox',
    );
    const alreadyPaid = prior.reduce((s, c) => s + c.paidAmountCents, 0);
    const previousBalance = Math.max(0, totalOp - alreadyPaid);
    if (paidAmount > previousBalance) {
      throw new BadRequestException(
        `El pago ($${(paidAmount / 100).toFixed(2)}) excede el saldo insoluto ($${(previousBalance / 100).toFixed(2)}).`,
      );
    }

    const opKey = input.idempotencyKey?.trim() || `cp:${input.originRef.trim()}:${prior.length + 1}`;
    const res = this.reserveOneStamp(session, input.branchId, {
      entityRfc,
      operationKey: opKey,
      workerId: 'fiscal-cycle-complement',
      notes: `Reserva para complemento de pago ${input.originRef}`,
    });

    const commercialFolio = `COM-P-${String(complements.length + 1).padStart(5, '0')}`;
    const fiscalSeries = (input.fiscalSeries ?? 'P').trim().toUpperCase();

    if (input.simulateRejection) {
      this.releaseReservation(session, input.branchId, res.reservation.id, 'Complemento rechazado en sandbox: timbre liberado sin cobro.');
      const rejected: PaymentComplementRecord = {
        id: `pc-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
        organizationId: orgId,
        branchId: input.branchId,
        originRef: input.originRef.trim(),
        originInvoiceId: input.originInvoiceId ?? null,
        originUuid: input.originUuid ?? null,
        installmentNumber: prior.length + 1,
        totalOperationCents: totalOp,
        previousBalanceCents: previousBalance,
        paidAmountCents: paidAmount,
        remainingBalanceCents: previousBalance,
        paymentForm: input.paymentForm ?? '03',
        paymentDate: input.paymentDate,
        status: 'rechazado_sandbox',
        uuid: null,
        commercialFolio,
        fiscalSeries,
        stampConsumedId: null,
        pacMessage: 'Rechazo simulado en PAC Sandbox. Timbre liberado sin cobro.',
        createdBy: session.user.fullName,
        createdAt: new Date().toISOString(),
      };
      complements.unshift(rejected);
      this.store.persistAndAudit();
      return { complement: rejected, pool };
    }

    const consumed = this.consumeReservation(
      session,
      pool,
      res.reservation,
      commercialFolio,
      fiscalSeries,
      `Complemento de pago ${input.originRef} parcialidad #${prior.length + 1}`,
    );

    const record: PaymentComplementRecord = {
      id: `pc-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId: input.branchId,
      originRef: input.originRef.trim(),
      originInvoiceId: input.originInvoiceId ?? null,
      originUuid: input.originUuid ?? null,
      installmentNumber: prior.length + 1,
      totalOperationCents: totalOp,
      previousBalanceCents: previousBalance,
      paidAmountCents: paidAmount,
      remainingBalanceCents: previousBalance - paidAmount,
      paymentForm: input.paymentForm ?? '03',
      paymentDate: input.paymentDate,
      status: 'timbrado_sandbox',
      uuid: crypto.randomUUID().toUpperCase(),
      commercialFolio,
      fiscalSeries,
      stampConsumedId: consumed.id,
      pacMessage: 'Complemento de pago timbrado en Facturama Sandbox.',
      createdBy: session.user.fullName,
      createdAt: new Date().toISOString(),
    };
    complements.unshift(record);

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: input.branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'fiscal.payment_complement_stamped',
      targetType: 'fiscal_payment_complement',
      targetId: record.id,
      reason: `Complemento #${record.installmentNumber} por $${(paidAmount / 100).toFixed(2)} (saldo: $${(record.remainingBalanceCents / 100).toFixed(2)})`,
    });

    return { complement: record, pool };
  }

  // ── Notas de crédito (distinguiendo CFDI vs dinero vs contabilidad) ──────

  createCreditNote(
    session: SessionContext,
    input: CreateCreditNoteInput,
  ): { creditNote: CreditNoteRecord; pool: StampPoolAccount } {
    this.assertRole(session);
    this.assertBranch(session, input.branchId);
    const amountCents = Math.round(Number(input.amountCents || 0));
    if (amountCents <= 0) {
      throw new BadRequestException('El monto de la nota de crédito debe ser mayor a 0.');
    }
    const orgId = session.organization.id;
    const entityRfc = this.resolveEntityRfc(session, input.branchId);
    const pool = this.ensurePool(orgId, entityRfc);
    const { creditNotes } = this.ensureCollections(orgId);

    const commercialFolio = `COM-NC-${String(creditNotes.length + 1).padStart(5, '0')}`;
    const fiscalSeries = (input.fiscalSeries ?? 'NC').trim().toUpperCase();
    const res = this.reserveOneStamp(session, input.branchId, {
      entityRfc,
      operationKey: input.idempotencyKey?.trim() || `nc:${commercialFolio}`,
      workerId: 'fiscal-cycle-credit-note',
      notes: `Nota de crédito ${commercialFolio}`,
    });

    const consumed = this.consumeReservation(
      session,
      pool,
      res.reservation,
      commercialFolio,
      fiscalSeries,
      `Nota de crédito ${commercialFolio} por $${(amountCents / 100).toFixed(2)}`,
    );

    const creditNote: CreditNoteRecord = {
      id: `nc-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId: input.branchId,
      originInvoiceId: input.originInvoiceId ?? null,
      originUuid: input.originUuid ?? null,
      recipientRfc: input.recipientRfc.trim().toUpperCase(),
      amountCents,
      reason: input.reason.trim() || 'Ajuste / bonificación comercial',
      status: 'timbrado_sandbox',
      uuid: crypto.randomUUID().toUpperCase(),
      commercialFolio,
      fiscalSeries,
      refundMoneyExecuted: Boolean(input.refundMoneyExecuted),
      accountingReversalExecuted: Boolean(input.accountingReversalExecuted),
      stampConsumedId: consumed.id,
      createdBy: session.user.fullName,
      createdAt: new Date().toISOString(),
    };
    creditNotes.unshift(creditNote);

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: input.branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'fiscal.credit_note_stamped',
      targetType: 'fiscal_credit_note',
      targetId: creditNote.id,
      reason: `Nota de crédito ${creditNote.uuid} (dinero=${creditNote.refundMoneyExecuted}, contabilidad=${creditNote.accountingReversalExecuted})`,
    });

    return { creditNote, pool };
  }

  // ── Flujo de cancelación, aceptación pendiente y sustitución ─────────────

  requestCancellationWorkflow(
    session: SessionContext,
    input: RequestCancellationWorkflowInput,
  ): { workflow: FiscalCancellationWorkflow } {
    this.assertRole(session);
    this.assertBranch(session, input.branchId);
    const orgId = session.organization.id;
    const { db, cancellations } = this.ensureCollections(orgId);
    const inv = (db.cfdiInvoicesByOrg?.[orgId] ?? []).find(
      (i) => i.id === input.invoiceId && i.branchId === input.branchId,
    );
    if (!inv) throw new NotFoundException('CFDI no encontrado.');

    const now = new Date().toISOString();
    const requiresAcceptance = Boolean(input.requiresReceiverAcceptance);
    const workflow: FiscalCancellationWorkflow = {
      id: `canw-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId: input.branchId,
      invoiceId: inv.id,
      uuid: inv.uuid,
      reason: input.reason,
      requiresReceiverAcceptance: requiresAcceptance,
      status: input.replacementUuid
        ? 'sustituida'
        : requiresAcceptance
          ? 'aceptacion_pendiente'
          : 'cancelada',
      replacementUuid: input.replacementUuid?.trim().toUpperCase() || null,
      actionCancelCfdi: input.actionCancelCfdi ?? true,
      actionRefundMoney: Boolean(input.actionRefundMoney),
      actionReverseAccounting: Boolean(input.actionReverseAccounting),
      notes: input.notes?.trim() || '',
      requestedBy: session.user.fullName,
      updatedAt: now,
      createdAt: now,
    };
    cancellations.unshift(workflow);

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: input.branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'fiscal.cancellation_workflow_created',
      targetType: 'fiscal_cancellation_workflow',
      targetId: workflow.id,
      reason: `Flujo ${workflow.status} (Motivo ${workflow.reason}, CFDI=${workflow.actionCancelCfdi}, dinero=${workflow.actionRefundMoney}, contabilidad=${workflow.actionReverseAccounting})`,
    });

    return { workflow };
  }

  // ── Timbrado de recibo de nómina (reutilizando RH 21A–C sin recalcular) ──

  stampPayrollReceipt(
    session: SessionContext,
    input: StampPayrollReceiptInput,
  ): { payrollStamp: PayrollStampRecord; pool: StampPoolAccount } {
    this.assertRole(session);
    this.assertBranch(session, input.branchId);
    const orgId = session.organization.id;
    const entityRfc = this.resolveEntityRfc(session, input.branchId);
    const pool = this.ensurePool(orgId, entityRfc);
    const { db, payrollStamps } = this.ensureCollections(orgId);

    const receipt = (db.hrPayrollReceiptsByOrg?.[orgId] ?? []).find(
      (r) => r.id === input.payrollReceiptId && r.periodId === input.payrollPeriodId,
    );
    if (!receipt) {
      throw new NotFoundException('Recibo de nómina no encontrado en RH 21A–C.');
    }

    const existing = payrollStamps.find(
      (p) => p.payrollReceiptId === receipt.id && p.status === 'timbrado_sandbox',
    );
    if (existing) {
      return { payrollStamp: existing, pool };
    }

    const commercialFolio = `COM-NOM-${String(payrollStamps.length + 1).padStart(5, '0')}`;
    const fiscalSeries = (input.fiscalSeries ?? 'N').trim().toUpperCase();
    const res = this.reserveOneStamp(session, input.branchId, {
      entityRfc,
      operationKey: input.idempotencyKey?.trim() || `nom:${receipt.id}`,
      workerId: 'fiscal-cycle-payroll',
      notes: `Timbre para recibo de nómina ${receipt.employeeName}`,
    });

    if (input.simulateRejection) {
      this.releaseReservation(
        session,
        input.branchId,
        res.reservation.id,
        'Recibo de nómina rechazado en sandbox: timbre liberado sin cobro.',
      );
      const rejected: PayrollStampRecord = {
        id: `pst-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
        organizationId: orgId,
        branchId: input.branchId,
        payrollPeriodId: receipt.periodId,
        payrollReceiptId: receipt.id,
        employeeName: receipt.employeeName,
        netPayCents: receipt.netPayCents,
        status: 'rechazado_sandbox',
        uuid: null,
        commercialFolio,
        fiscalSeries,
        stampReservationId: res.reservation.id,
        note: 'Rechazo simulado: datos de RH no fueron alterados y el timbre se liberó.',
        createdBy: session.user.fullName,
        createdAt: new Date().toISOString(),
      };
      payrollStamps.unshift(rejected);
      this.store.persistAndAudit();
      return { payrollStamp: rejected, pool };
    }

    this.consumeReservation(
      session,
      pool,
      res.reservation,
      commercialFolio,
      fiscalSeries,
      `Timbrado nómina sandbox ${receipt.employeeName} (sin recalcular ISR/IMSS)`,
    );

    const payrollStamp: PayrollStampRecord = {
      id: `pst-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId: input.branchId,
      payrollPeriodId: receipt.periodId,
      payrollReceiptId: receipt.id,
      employeeName: receipt.employeeName,
      netPayCents: receipt.netPayCents,
      status: 'timbrado_sandbox',
      uuid: crypto.randomUUID().toUpperCase(),
      commercialFolio,
      fiscalSeries,
      stampReservationId: res.reservation.id,
      note: 'Timbrado en Sandbox usando exactamente los importes autorizados de RH 21A–C.',
      createdBy: session.user.fullName,
      createdAt: new Date().toISOString(),
    };
    payrollStamps.unshift(payrollStamp);

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: input.branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'fiscal.payroll_receipt_stamped',
      targetType: 'fiscal_payroll_stamp',
      targetId: payrollStamp.id,
      reason: `Recibo de nómina ${receipt.employeeName} timbrado en Sandbox (${payrollStamp.uuid})`,
    });

    return { payrollStamp, pool };
  }
}
