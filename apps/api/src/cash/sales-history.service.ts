import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  DEFAULT_DISCOUNT_REASONS,
  calculateOrderDeliveryFeeCents,
  calculatePersistedOrderDiscountCents,
  calculatePersistedOrderSubtotalCents,
  calculatePersistedOrderTotalCents,
  isIsoDate,
  isOrderSettled,
  type CashMovementRow,
  type CashSession,
  type DiscountReasonRecord,
  type OrderPaymentEntry,
  type ReconcileSessionInput,
  type SaleRow,
  type SaleStatus,
  type SalesHistoryResponse,
  type TipRow,
} from '@mesa-norte/contracts';
import {
  addBankMovement,
  findActiveAccount,
  localDate,
  localHour,
  removeBankMovements,
} from '../finance/bank-ledger';
import type { Actor } from '../finance/expenses.service';
import { expenseCategories } from '../finance/operation-entries';
import { invoicedOrders } from '../invoicing/invoicing-state';
import { TenantStoreService } from '../store/tenant-store.service';

const RECONCILED_LOCK =
  'Este corte ya está conciliado. Deshaz la conciliación en Arqueos de caja para eliminar sus movimientos.';
const DEPOSIT_LOCK =
  'Este depósito viene de la conciliación del corte. Para quitarlo, deshaz la conciliación en Arqueos de caja.';
const EXPENSE_LOCK = 'Este movimiento viene de un gasto. Elimina el gasto en la sección Gastos.';

@Injectable()
export class SalesHistoryService {
  constructor(@Inject(TenantStoreService) private readonly store: TenantStoreService) {}

  private branch(organizationId: string, branchId: string) {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada en tu empresa.');
    return branch;
  }

  history(
    organizationId: string,
    branchId: string,
    range: { from: string; to: string },
    canSeeLiveCash: boolean,
  ): SalesHistoryResponse {
    const { timezone } = this.branch(organizationId, branchId);
    if (!isIsoDate(range.from) || !isIsoDate(range.to) || range.from > range.to) {
      throw new BadRequestException('El rango de fechas no es válido.');
    }
    const db = this.store.getRawDatabase();
    const inRange = (day: string | null) => day !== null && day >= range.from && day <= range.to;
    const sessions = db.cashSessionsByBranch[branchId] ?? [];
    const registerOf = new Map(sessions.map((s) => [s.id, s.registerName]));
    const openSessions = new Set(sessions.filter((s) => s.status === 'abierta').map((s) => s.id));

    const paymentsOf = new Map<string, OrderPaymentEntry[]>();
    for (const p of db.paymentsByBranch[branchId] ?? []) {
      const list = paymentsOf.get(p.orderId);
      if (list) list.push(p);
      else paymentsOf.set(p.orderId, [p]);
    }
    const refundedOf = new Map<string, number>();
    for (const r of db.refundsByBranch[branchId] ?? []) {
      refundedOf.set(r.orderId, (refundedOf.get(r.orderId) ?? 0) + r.amountCents);
    }
    const driverOf = new Map(
      (db.deliveryAssignmentsByBranch[branchId] ?? []).map((d) => [d.orderId, d.driverName]),
    );
    const invoiced = new Set([
      ...(db.cfdiInvoicesByOrg[organizationId] ?? [])
        .filter((i) => i.status === 'timbrado')
        .flatMap((i) => i.orderIds),
      ...invoicedOrders(db, organizationId, 'live').keys(),
    ]);

    let hidesOpenShift = false;
    const sales: SaleRow[] = [];
    const tips: TipRow[] = [];
    for (const order of db.ordersByBranch[branchId] ?? []) {
      if (order.removedAt) continue;
      const payments = paymentsOf.get(order.id) ?? [];
      const settled = isOrderSettled(order);
      // Sumar lo cobrado del turno abierto revelaría el efectivo antes del conteo
      const isHidden =
        !canSeeLiveCash && settled && payments.some((p) => openSessions.has(p.cashSessionId));
      const cancelled = order.elaborationStatus === 'cancelado';
      const closedAt =
        settled || cancelled
          ? payments.reduce((max, p) => (p.createdAt > max ? p.createdAt : max), '') ||
            order.updatedAt
          : null;
      const openedOn = localDate(order.createdAt, timezone);
      const closedOn = closedAt ? localDate(closedAt, timezone) : null;
      const attendedBy = driverOf.get(order.id) || order.waiterName;
      const customerName = order.customer?.name?.trim() || null;
      const totalCents = calculatePersistedOrderTotalCents(order);

      for (const p of payments) {
        const on = localDate(p.createdAt, timezone);
        if (p.tipCents <= 0 || !inRange(on)) continue;
        if (!canSeeLiveCash && openSessions.has(p.cashSessionId)) {
          hidesOpenShift = true;
          continue;
        }
        tips.push({
          id: p.id,
          orderId: order.id,
          at: p.createdAt,
          on,
          hour: localHour(p.createdAt, timezone),
          channel: order.channel,
          tableNumber: order.tableNumber,
          attendedBy,
          customerName,
          method: p.method,
          saleTotalCents: totalCents,
          tipCents: p.tipCents,
        });
      }

      if (!inRange(openedOn) && !inRange(closedOn)) continue;
      if (isHidden) {
        hidesOpenShift = true;
        continue;
      }
      const status: SaleStatus = cancelled
        ? 'cancelada'
        : order.paymentStatus === 'reembolsado'
          ? 'reembolsada'
          : settled
            ? 'cerrada'
            : 'abierta';
      const discountCents = calculatePersistedOrderDiscountCents(order);
      sales.push({
        orderId: order.id,
        folio: order.folio,
        channel: order.channel,
        tableNumber: order.tableNumber,
        guests: order.guests,
        attendedBy,
        customerName,
        openedAt: order.createdAt,
        closedAt,
        openedOn,
        closedOn,
        openedHour: localHour(order.createdAt, timezone),
        closedHour: closedAt ? localHour(closedAt, timezone) : null,
        status,
        subtotalCents: calculatePersistedOrderSubtotalCents(order.items),
        discountCents,
        discountName:
          discountCents > 0 ? order.discountReason || order.appliedBenefit?.label || null : null,
        deliveryFeeCents: calculateOrderDeliveryFeeCents(order),
        totalCents,
        paidCents: payments.reduce((sum, p) => sum + p.amountAppliedCents, 0),
        refundedCents: refundedOf.get(order.id) ?? 0,
        tipCents: payments.reduce((sum, p) => sum + p.tipCents, 0),
        methods: [...new Set(payments.map((p) => p.method))],
        registerNames: [
          ...new Set(payments.map((p) => registerOf.get(p.cashSessionId) ?? 'Caja')),
        ],
        invoiced: invoiced.has(order.id),
        items: order.items
          .filter((i) => i.elaborationStatus !== 'cancelado')
          .map((i) => ({
            name: i.name,
            quantity: i.quantity,
            totalCents: i.unitPriceCents * i.quantity,
          })),
      });
    }

    const accounts = db.bankAccountsByOrg[organizationId] ?? [];
    return {
      today: localDate(new Date().toISOString(), timezone),
      sales: sales.sort((a, b) =>
        (b.closedAt ?? b.openedAt).localeCompare(a.closedAt ?? a.openedAt),
      ),
      tips: tips.sort((a, b) => b.at.localeCompare(a.at)),
      movements: this.movementRows(sessions, timezone, new Map(accounts.map((a) => [a.id, a.name])))
        .filter((m) => inRange(m.on))
        .sort((a, b) => b.at.localeCompare(a.at)),
      discountReasons: this.discountReasons(organizationId),
      accounts: accounts
        .filter((a) => a.active !== false)
        .map(({ id, name, kind }) => ({ id, name, kind })),
      expenseCategories: expenseCategories(db, organizationId),
      hidesOpenShift,
    };
  }

  private movementRows(
    sessions: readonly CashSession[],
    timezone: string,
    accountName: Map<string, string>,
  ): CashMovementRow[] {
    return sessions.flatMap((session) => {
      const base = (at: string) => ({
        sessionId: session.id,
        at,
        on: localDate(at, timezone),
        hour: localHour(at, timezone),
        registerName: session.registerName,
      });
      const deposit = session.reconciliation?.depositCents ?? 0;
      const locked = session.reconciliation ? { lockedReason: RECONCILED_LOCK } : {};
      return [
        ...session.movements.map((m) => ({
          ...base(m.createdAt),
          id: m.id,
          type: m.type,
          amountCents: m.type === 'ingreso' ? m.amountCents : -m.amountCents,
          comment: m.reason,
          accountName: accountName.get(m.bankAccountId ?? '') ?? null,
          createdBy: m.createdBy,
          ...(m.expenseId ? { lockedReason: EXPENSE_LOCK } : locked),
        })),
        ...session.postCloseAdjustments.map((a) => ({
          ...base(a.createdAt),
          id: a.id,
          type: 'ajuste' as const,
          amountCents: a.deltaCents,
          comment: a.reason,
          accountName: null,
          createdBy: a.authorizedBy,
          ...locked,
        })),
        ...(session.reconciliation && deposit > 0
          ? [
              {
                ...base(session.reconciliation.reconciledAt),
                id: `deposito-${session.id}`,
                type: 'retiro' as const,
                amountCents: -deposit,
                comment: 'Depósito al conciliar el corte',
                accountName: accountName.get(session.reconciliation.depositAccountId ?? '') ?? null,
                createdBy: session.reconciliation.reconciledBy,
                lockedReason: DEPOSIT_LOCK,
              },
            ]
          : []),
      ];
    });
  }

  // ---------- Motivos de descuento ----------

  discountReasons(organizationId: string): DiscountReasonRecord[] {
    const db = this.store.getRawDatabase();
    db.discountReasonsByOrg ??= {};
    return (db.discountReasonsByOrg[organizationId] ??= DEFAULT_DISCOUNT_REASONS.map((r) => ({
      ...r,
      organizationId,
      active: true,
    })));
  }

  saveDiscountReason(
    organizationId: string,
    reasonId: string | null,
    input: Partial<Pick<DiscountReasonRecord, 'name' | 'type' | 'value' | 'active'>>,
    actor: Actor,
  ): { discountReason: DiscountReasonRecord } {
    const all = this.discountReasons(organizationId);
    const existing = reasonId ? all.find((r) => r.id === reasonId) : undefined;
    if (reasonId && !existing) throw new NotFoundException('Descuento no encontrado.');
    const name = (input.name ?? existing?.name ?? '').trim();
    if (name.length < 2 || name.length > 60) {
      throw new BadRequestException('El nombre debe tener de 2 a 60 letras.');
    }
    if (all.some((r) => r !== existing && r.name.toLowerCase() === name.toLowerCase())) {
      throw new ConflictException(`Ya existe el descuento «${name}».`);
    }
    const type = input.type ?? existing?.type ?? 'libre';
    const value = type === 'libre' ? 0 : Math.round(Number(input.value ?? existing?.value ?? 0));
    if (type !== 'libre' && type !== 'porcentaje' && type !== 'monto') {
      throw new BadRequestException('Tipo de descuento no válido.');
    }
    if (type === 'porcentaje' && !(value >= 1 && value <= 100)) {
      throw new BadRequestException('El porcentaje debe estar entre 1 y 100.');
    }
    if (type === 'monto' && !(value > 0)) {
      throw new BadRequestException('El importe del descuento debe ser mayor a $0.00.');
    }
    const data = { name, type, value, active: input.active ?? existing?.active ?? true };
    let discountReason: DiscountReasonRecord;
    if (existing) discountReason = Object.assign(existing, data);
    else {
      discountReason = { id: `disc-${crypto.randomUUID()}`, organizationId, ...data };
      all.push(discountReason);
    }
    this.store.persistAndAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'cash.discount_reason_saved',
      targetType: 'discount_reason',
      targetId: discountReason.id,
      reason: `Descuento ${name}${discountReason.active ? '' : ' (inactivo)'}`,
    });
    return { discountReason };
  }

  // ---------- Conciliación de cortes ----------

  private closedSession(organizationId: string, branchId: string, sessionId: string) {
    const session = (this.store.getRawDatabase().cashSessionsByBranch[branchId] ?? []).find(
      (s) => s.id === sessionId && s.organizationId === organizationId,
    );
    if (!session) throw new NotFoundException('Corte de caja no encontrado.');
    if (session.status !== 'cerrada') {
      throw new ConflictException('Primero cierra la caja; después se concilia.');
    }
    return session;
  }

  reconcile(
    organizationId: string,
    branchId: string,
    sessionId: string,
    input: ReconcileSessionInput,
    actor: Actor,
  ): { session: CashSession } {
    const { timezone } = this.branch(organizationId, branchId);
    const db = this.store.getRawDatabase();
    const session = this.closedSession(organizationId, branchId, sessionId);
    if (session.reconciliation) {
      throw new ConflictException('Este corte ya está conciliado. Deshaz la conciliación para repetirla.');
    }
    const cashCents = Math.round(Number(input.cashCents));
    const depositCents = Math.round(Number(input.depositCents ?? 0));
    if (!Number.isSafeInteger(cashCents) || cashCents < 0) {
      throw new BadRequestException('Escribe el efectivo que contaste.');
    }
    if (!Number.isSafeInteger(depositCents) || depositCents < 0 || depositCents > cashCents) {
      throw new BadRequestException('El depósito no puede ser mayor al efectivo contado.');
    }
    const account =
      depositCents > 0 ? findActiveAccount(db, organizationId, input.depositAccountId) : null;
    const now = new Date().toISOString();
    session.reconciliation = {
      cashCents,
      depositCents,
      depositAccountId: account?.id ?? null,
      note: input.note?.trim() || null,
      reconciledBy: actor.fullName,
      reconciledAt: now,
    };
    if (account) {
      addBankMovement(db, account, {
        branchId,
        type: 'traspaso_interno',
        amountCents: depositCents,
        date: localDate(now, timezone),
        reference: session.id,
        description: `Depósito del corte · ${session.registerName}`,
        createdBy: actor.fullName,
        sourceType: 'corte_caja',
        sourceId: session.id,
      });
    }
    this.auditSession(session, actor, 'session_reconciled', `Corte conciliado: contado $${(cashCents / 100).toFixed(2)}, depositado $${(depositCents / 100).toFixed(2)}`);
    return { session };
  }

  undoReconcile(organizationId: string, branchId: string, sessionId: string, actor: Actor) {
    const session = this.closedSession(organizationId, branchId, sessionId);
    if (!session.reconciliation) throw new ConflictException('Este corte no está conciliado.');
    removeBankMovements(
      this.store.getRawDatabase(),
      organizationId,
      (m) => m.sourceType === 'corte_caja' && m.sourceId === session.id,
    );
    session.reconciliation = null;
    this.auditSession(session, actor, 'session_unreconciled', 'Conciliación del corte deshecha');
    return { session };
  }

  /**
   * Quita un movimiento o un ajuste de corte. Si la caja ya cerró, el efectivo esperado y la
   * diferencia se recalculan; lo contado no cambia. El rastro queda en la auditoría.
   */
  removeMovement(
    organizationId: string,
    branchId: string,
    sessionId: string,
    movementId: string,
    input: { reason?: string },
    actor: Actor,
  ): { removed: true } {
    const db = this.store.getRawDatabase();
    const session = (db.cashSessionsByBranch[branchId] ?? []).find(
      (s) => s.id === sessionId && s.organizationId === organizationId,
    );
    if (!session) throw new NotFoundException('Corte de caja no encontrado.');
    const reason = String(input?.reason ?? '').trim();
    if (reason.length < 3) {
      throw new BadRequestException('Escribe el motivo para eliminarlo (mínimo 3 letras).');
    }
    const movement = session.movements.find((m) => m.id === movementId);
    const adjustment = session.postCloseAdjustments.find((a) => a.id === movementId);
    if (!movement && !adjustment) {
      throw new NotFoundException('Este movimiento ya no existe. Actualiza la página.');
    }
    if (movement?.expenseId) throw new ConflictException(EXPENSE_LOCK);
    if (session.reconciliation) throw new ConflictException(RECONCILED_LOCK);

    let signedCents: number;
    if (movement) {
      signedCents = movement.type === 'ingreso' ? movement.amountCents : -movement.amountCents;
      // Primero la cuenta: si su conciliación bancaria ya terminó, falla sin cambiar nada
      removeBankMovements(
        db,
        organizationId,
        (m) => m.sourceType === 'movimiento_caja' && m.sourceId === movement.id,
      );
      session.movements = session.movements.filter((m) => m.id !== movement.id);
      if (session.status === 'cerrada') {
        session.expectedCashCents = (session.expectedCashCents ?? 0) - signedCents;
        session.differenceCents = (session.declaredCashCents ?? 0) - session.expectedCashCents;
      }
    } else {
      signedCents = adjustment!.deltaCents;
      session.postCloseAdjustments = session.postCloseAdjustments.filter(
        (a) => a.id !== movementId,
      );
    }
    const removed = movement
      ? `${movement.type} «${movement.reason}» de ${movement.createdBy}`
      : `ajuste de corte «${adjustment!.reason}» de ${adjustment!.authorizedBy}`;
    this.auditSession(
      session,
      actor,
      'movement_removed',
      `Eliminado en ${session.registerName}: ${removed}, $${(signedCents / 100).toFixed(2)}. Motivo: ${reason}`,
    );
    return { removed: true };
  }

  private auditSession(session: CashSession, actor: Actor, action: string, reason: string) {
    this.store.persistAndAudit({
      organizationId: session.organizationId,
      branchId: session.branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: `cash.${action}`,
      targetType: 'cash_session',
      targetId: session.id,
      reason,
    });
  }
}
