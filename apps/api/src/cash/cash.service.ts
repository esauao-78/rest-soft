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
  ORDER_CHANNEL_LABELS,
  calculatePersistedOrderDiscountCents,
  calculatePolicyDiscountCents,
  isOrderSettled,
  type OrderPaymentStatus,
  addDays,
  calculateOrderDeliveryFeeCents,
  calculatePersistedOrderSubtotalCents,
  calculatePersistedOrderTotalCents,
  type AppliedBenefit,
  type CouponCheck,
  type CashMovement,
  type CashMovementType,
  type CashPostCloseAdjustment,
  type CashSession,
  type CashSessionTotals,
  type CashSessionView,
  PAYMENT_METHOD_LABELS,
  isCardMethod,
  promoFieldsOf,
  type LoyaltyPointEntry,
  type MembershipRole,
  type OrderPaymentEntry,
  type OrderRefundEntry,
  type PaymentMethod,
  type PersistedOrder,
  type SaleTicketView,
} from '@mesa-norte/contracts';
import { addBankMovement, findActiveAccount, localDate } from '../finance/bank-ledger';
import { expenseCategories } from '../finance/operation-entries';
import { printableInvoiceCode } from '../invoicing/invoicing-state';
import { TenantStoreService } from '../store/tenant-store.service';
import { consumeOrderStock } from '../inventory/order-stock';
import { checkCoupon, claimCoupon, customerCoupons } from './coupons';

export interface OpenCashSessionInput {
  registerId: string;
  openingFloatCents: number;
}

export interface AddCashMovementInput {
  type: CashMovementType;
  amountCents: number;
  reason: string;
  /** Cuenta a la que va un retiro o de la que viene un ingreso */
  bankAccountId?: string | null;
  /** Retiro para repartir propinas */
  forTips?: boolean;
  /** Categoría de un gasto de caja */
  categoryId?: string | null;
}

export interface PaymentLineInput {
  method: PaymentMethod;
  /** Monto aplicado al saldo del pedido (sin propina) en centavos MXN */
  amountAppliedCents: number;
  /** Efectivo recibido del cliente (solo en efectivo; si se omite se asume exacto) */
  tenderedCents?: number;
  /** Propina voluntaria separada de ventas netas */
  tipCents?: number;
  /** Referencia obligatoria cuando method === 'tarjeta_externa' */
  externalReference?: string | null;
}

export interface PayOrderInput {
  cashSessionId: string;
  payments: PaymentLineInput[];
  /** Descuento opcional previo al cobro */
  discountCents?: number;
  /** Motivo elegido al dar el descuento */
  discountReason?: string | null;
  appliedBenefit?: AppliedBenefit | null;
  /** Cupón o premio; su descuento lo calcula el servidor y sustituye al de la cuenta */
  couponCode?: string | null;
  /** Platillo que se regala cuando hay varios posibles */
  couponLineId?: string | null;
  /** Cliente opcional para acumular puntos automáticamente al cobrar */
  customerId?: string | null;
  /** Saldo que el cajero tenía en pantalla; si cambió, no se cobra */
  expectedBalanceCents?: number;
  /** PIN de Gerente/Dueño para descuentos fuera de promociones vigentes */
  managerPin?: string;
}

export interface RefundOrderInput {
  cashSessionId: string;
  method: PaymentMethod;
  amountCents: number;
  reason: string;
  /** Lo valida el controlador contra el PIN real de un Gerente/Dueño */
  managerPin?: string;
}

export interface CloseCashSessionInput {
  declaredCashCents: number;
  closeNote?: string;
}

export interface PostCloseAdjustmentInput {
  deltaCents: number;
  reason: string;
}

const VALID_METHODS = Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[];
/** Plazo de lo que un cliente carga a su cuenta */
const CUSTOMER_CREDIT_DAYS = 30;
const VALID_MOVEMENT_TYPES: CashMovementType[] = ['ingreso', 'retiro', 'gasto_caja'];

@Injectable()
export class CashService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
  ) {}

  private executeIdempotent<T>(
    organizationId: string,
    operation: string,
    idempotencyKey: string | undefined,
    payload: unknown,
    handler: () => T,
  ): T {
    if (!idempotencyKey || !idempotencyKey.trim()) {
      return handler();
    }

    const db = this.store.getRawDatabase();
    const compositeKey = `${organizationId}::${operation}::${idempotencyKey.trim()}`;
    const requestHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(payload ?? {}))
      .digest('hex');

    const existing = db.idempotencyStore[compositeKey];
    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictException(
          'Conflicto de idempotencia: la misma Idempotency-Key fue enviada con datos distintos.',
        );
      }
      return existing.response as T;
    }

    const result = handler();
    db.idempotencyStore[compositeKey] = {
      requestHash,
      response: result,
    };
    this.store.persistAndAudit();
    return result;
  }

  private computeSessionTotals(
    branchId: string,
    session: CashSession,
    revealExpectedCash: boolean,
    revealCashDetail = true,
  ): { totals: CashSessionTotals; actualExpectedCashCents: number } {
    const db = this.store.getRawDatabase();
    const payments = (db.paymentsByBranch[branchId] ?? []).filter(
      (p) => p.cashSessionId === session.id,
    );
    const refunds = (db.refundsByBranch[branchId] ?? []).filter(
      (r) => r.cashSessionId === session.id,
    );

    const cashPaymentsCents = payments
      .filter((p) => p.method === 'efectivo')
      .reduce((sum, p) => sum + p.amountAppliedCents, 0);
    const externalCardPaymentsCents = payments
      .filter((p) => isCardMethod(p.method))
      .reduce((sum, p) => sum + p.amountAppliedCents, 0);
    const transferPaymentsCents = payments
      .filter((p) => p.method === 'transferencia')
      .reduce((sum, p) => sum + p.amountAppliedCents, 0);
    const otherPaymentsCents = payments
      .filter((p) => ['cheque', 'voucher', 'cta_cliente'].includes(p.method))
      .reduce((sum, p) => sum + p.amountAppliedCents, 0);

    const cashRefundsCents = refunds
      .filter((r) => r.method === 'efectivo')
      .reduce((sum, r) => sum + r.amountCents, 0);
    const otherRefundsCents = refunds
      .filter((r) => r.method !== 'efectivo')
      .reduce((sum, r) => sum + r.amountCents, 0);

    // Ventas netas = pagos aplicados menos reembolsos (NUNCA incluye propinas voluntarias)
    const grossAppliedCents =
      cashPaymentsCents +
      externalCardPaymentsCents +
      transferPaymentsCents +
      otherPaymentsCents;
    const netSalesCents = Math.max(
      0,
      grossAppliedCents - cashRefundsCents - otherRefundsCents,
    );
    const tipsCents = payments.reduce((sum, p) => sum + p.tipCents, 0);
    const cashTipsCents = payments
      .filter((p) => p.method === 'efectivo')
      .reduce((sum, p) => sum + p.tipCents, 0);

    const ingresosCents = session.movements
      .filter((m) => m.type === 'ingreso')
      .reduce((sum, m) => sum + m.amountCents, 0);
    const retirosCents = session.movements
      .filter((m) => m.type === 'retiro')
      .reduce((sum, m) => sum + m.amountCents, 0);
    const gastosCajaCents = session.movements
      .filter((m) => m.type === 'gasto_caja')
      .reduce((sum, m) => sum + m.amountCents, 0);

    // La propina en efectivo entra al cajón; al repartirla se registra un retiro
    const actualExpectedCashCents =
      session.openingFloatCents +
      cashPaymentsCents +
      cashTipsCents +
      ingresosCents -
      retirosCents -
      gastosCajaCents -
      cashRefundsCents;

    return {
      actualExpectedCashCents,
      totals: {
        netSalesCents: revealCashDetail ? netSalesCents : null,
        tipsCents: revealCashDetail ? tipsCents : null,
        cashTipsCents: revealCashDetail ? cashTipsCents : null,
        cashPaymentsCents: revealCashDetail ? cashPaymentsCents : null,
        externalCardPaymentsCents,
        transferPaymentsCents,
        otherPaymentsCents,
        ingresosCents,
        retirosCents,
        gastosCajaCents,
        cashRefundsCents,
        otherRefundsCents,
        expectedCashCents: revealExpectedCash ? actualExpectedCashCents : null,
      },
    };
  }

  /** `canSeeLiveCash`: sin él, una caja abierta no muestra cifras que delaten el efectivo esperado. */
  private toSessionView(
    branchId: string,
    session: CashSession,
    canSeeLiveCash = false,
  ): CashSessionView {
    const reveal = session.status === 'cerrada';
    const { totals } = this.computeSessionTotals(
      branchId,
      session,
      reveal,
      reveal || canSeeLiveCash,
    );
    return {
      ...session,
      expectedCashCents: reveal ? session.expectedCashCents : null,
      totals,
    };
  }

  private syncBranchCashRegisterOpenFlag(branchId: string): void {
    const db = this.store.getRawDatabase();
    const sessions = db.cashSessionsByBranch[branchId] ?? [];
    const hasOpen = sessions.some((s) => s.status === 'abierta');
    const floor = db.floorsByBranch[branchId];
    if (floor) {
      floor.branch.cashRegisterOpen = hasOpen;
    }
  }

  listCashState(organizationId: string, branchId: string, canSeeLiveCash: boolean) {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada en tu empresa.');

    const db = this.store.getRawDatabase();
    const config = this.store.getBranchConfig(organizationId, branchId);
    const sessions = (db.cashSessionsByBranch[branchId] ?? [])
      .filter((s) => s.organizationId === organizationId)
      .map((s) => this.toSessionView(branchId, s, canSeeLiveCash));

    const openSessions = sessions.filter((s) => s.status === 'abierta');
    const closedSessions = sessions.filter((s) => s.status === 'cerrada');
    // Para cobrar solo hacen falta los pagos de cuentas pendientes; la lista completa
    // permitiría sumar el efectivo del turno antes del conteo.
    const openSessionIds = new Set(openSessions.map((s) => s.id));
    const pendingOrderIds = new Set(
      (db.ordersByBranch[branchId] ?? []).filter((o) => !isOrderSettled(o)).map((o) => o.id),
    );
    const isVisible = (entry: { organizationId: string; orderId: string; cashSessionId: string }) =>
      entry.organizationId === organizationId &&
      (canSeeLiveCash ||
        !openSessionIds.has(entry.cashSessionId) ||
        pendingOrderIds.has(entry.orderId));
    const payments = (db.paymentsByBranch[branchId] ?? []).filter(isVisible);
    const refunds = (db.refundsByBranch[branchId] ?? []).filter(isVisible);

    return {
      branchId,
      registers: config.registers.filter((r) => r.active),
      openSessions,
      closedSessions,
      payments,
      refunds,
    };
  }

  openSession(
    organizationId: string,
    branchId: string,
    input: OpenCashSessionInput,
    actor: { userId: string; fullName: string },
    idempotencyKey?: string,
  ): { session: CashSessionView } {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada en tu empresa.');

    return this.executeIdempotent(
      organizationId,
      `cash.open.${branchId}`,
      idempotencyKey,
      input,
      () => {
        const config = this.store.getBranchConfig(organizationId, branchId);
        const register = config.registers.find(
          (r) => r.id === input.registerId && r.active,
        );
        if (!register) {
          throw new BadRequestException(
            'Selecciona una caja física activa de esta sucursal.',
          );
        }

        const openingFloatCents = Math.round(Number(input.openingFloatCents));
        if (!Number.isFinite(openingFloatCents) || openingFloatCents < 0) {
          throw new BadRequestException(
            'El fondo inicial de apertura debe ser igual o mayor a $0.00.',
          );
        }

        const db = this.store.getRawDatabase();
        const sessions = db.cashSessionsByBranch[branchId] ?? [];
        const alreadyOpenSameRegister = sessions.find(
          (s) =>
            s.organizationId === organizationId &&
            s.registerId === register.id &&
            s.status === 'abierta',
        );
        if (alreadyOpenSameRegister) {
          throw new ConflictException(
            `La caja «${register.name}» ya tiene un turno abierto.`,
          );
        }

        const now = new Date().toISOString();
        const session: CashSession = {
          id: `cash-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          organizationId,
          branchId,
          registerId: register.id,
          registerName: register.name,
          status: 'abierta',
          openingFloatCents,
          openedBy: actor.fullName,
          openedAt: now,
          closedBy: null,
          closedAt: null,
          expectedCashCents: null,
          declaredCashCents: null,
          differenceCents: null,
          closeNote: null,
          movements: [],
          postCloseAdjustments: [],
        };

        db.cashSessionsByBranch[branchId] = [session, ...sessions];
        this.syncBranchCashRegisterOpenFlag(branchId);
        this.store.persistAndAudit({
          organizationId,
          branchId,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          action: 'cash.session_opened',
          targetType: 'cash_session',
          targetId: session.id,
          reason: `Apertura de ${register.name} con fondo inicial de $${(openingFloatCents / 100).toFixed(2)}`,
        });

        return { session: this.toSessionView(branchId, session) };
      },
    );
  }

  addMovement(
    organizationId: string,
    branchId: string,
    sessionId: string,
    input: AddCashMovementInput,
    actor: { userId: string; fullName: string },
  ): { session: CashSessionView; movement: CashMovement } {
    const db = this.store.getRawDatabase();
    const session = (db.cashSessionsByBranch[branchId] ?? []).find(
      (s) => s.id === sessionId && s.organizationId === organizationId,
    );
    if (!session) throw new NotFoundException('Sesión de caja no encontrada.');
    if (session.status !== 'abierta') {
      throw new ConflictException(
        'No se pueden registrar movimientos en una caja ya cerrada. Usa un ajuste post-cierre auditado.',
      );
    }

    if (!VALID_MOVEMENT_TYPES.includes(input.type)) {
      throw new BadRequestException('Tipo de movimiento de caja no válido.');
    }

    const amountCents = Math.round(Number(input.amountCents));
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      throw new BadRequestException('El monto del movimiento debe ser mayor a $0.00.');
    }

    const reason = (input.reason ?? '').trim();
    if (reason.length < 3) {
      throw new BadRequestException(
        'Indica un motivo claro (mínimo 3 caracteres) para el movimiento de caja.',
      );
    }

    const forTips = input.type === 'retiro' && Boolean(input.forTips);
    const account =
      input.bankAccountId && input.type !== 'gasto_caja' && !forTips
        ? findActiveAccount(db, organizationId, input.bankAccountId)
        : null;
    const categoryId = input.type === 'gasto_caja' ? input.categoryId || null : null;
    if (categoryId && !expenseCategories(db, organizationId).some((c) => c.id === categoryId)) {
      throw new BadRequestException('Elige una categoría de gasto válida.');
    }

    const movement: CashMovement = {
      id: `cmov-${crypto.randomUUID()}`,
      organizationId,
      branchId,
      cashSessionId: session.id,
      type: input.type,
      amountCents,
      reason,
      createdBy: actor.fullName,
      createdAt: new Date().toISOString(),
      ...(account ? { bankAccountId: account.id } : {}),
      ...(input.type === 'retiro' && input.forTips !== undefined ? { forTips } : {}),
      ...(categoryId ? { categoryId } : {}),
    };

    session.movements.push(movement);
    if (account) {
      const { timezone } = db.branches.find((b) => b.id === branchId)!;
      addBankMovement(db, account, {
        branchId,
        type: 'traspaso_interno',
        amountCents: input.type === 'retiro' ? amountCents : -amountCents,
        date: localDate(movement.createdAt, timezone),
        reference: movement.id,
        description: `${reason} · ${session.registerName}`,
        createdBy: actor.fullName,
        sourceType: 'movimiento_caja',
        sourceId: movement.id,
      });
    }
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: `cash.movement_${input.type}`,
      targetType: 'cash_session',
      targetId: session.id,
      reason: `${input.type}: $${(amountCents / 100).toFixed(2)} — ${reason}`,
    });

    return {
      session: this.toSessionView(branchId, session),
      movement,
    };
  }

  payOrder(
    organizationId: string,
    branchId: string,
    orderId: string,
    input: PayOrderInput,
    actor: { userId: string; fullName: string },
    idempotencyKey?: string,
    /** Autoriza un descuento manual y devuelve quién autorizó; sin él se rechaza */
    authorizeDiscount?: () => string,
  ): {
    orderId: string;
    paymentStatus: OrderPaymentStatus;
    balanceDueCents: number;
    changeTotalCents: number;
    createdPayments: OrderPaymentEntry[];
    pointsEarned: number;
    ticket: SaleTicketView;
  } {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada en tu empresa.');

    return this.executeIdempotent(
      organizationId,
      `cash.pay.${branchId}.${orderId}`,
      idempotencyKey,
      input,
      () => {
        const db = this.store.getRawDatabase();
        const order = (db.ordersByBranch[branchId] ?? []).find(
          (o) => o.id === orderId && o.organizationId === organizationId,
        );
        if (!order) throw new NotFoundException('Pedido no encontrado.');
        if (order.elaborationStatus === 'cancelado') {
          throw new ConflictException('No se puede cobrar un pedido cancelado.');
        }

        const session = (db.cashSessionsByBranch[branchId] ?? []).find(
          (s) => s.id === input.cashSessionId && s.organizationId === organizationId,
        );
        if (!session || session.status !== 'abierta') {
          throw new BadRequestException(
            'Debes abrir una caja en esta sucursal antes de registrar cobros.',
          );
        }

        if (isOrderSettled(order)) {
          throw new ConflictException(
            `El pedido ${order.folio} ya fue liquidado. Se bloqueó el doble cobro.`,
          );
        }
        if (!Array.isArray(input.payments)) {
          throw new BadRequestException('Agrega al menos una línea de pago.');
        }

        const netPaidCents = this.netPaidCents(branchId, order.id);
        const balanceBeforeCents = Math.max(
          0,
          calculatePersistedOrderTotalCents(order) - netPaidCents,
        );
        if (
          input.expectedBalanceCents !== undefined &&
          Math.round(Number(input.expectedBalanceCents)) !== balanceBeforeCents
        ) {
          throw new ConflictException(
            `La cuenta ${order.folio} cambió: el saldo actual es $${(balanceBeforeCents / 100).toFixed(2)}. Revísala antes de cobrar.`,
          );
        }

        // El descuento se calcula aparte y solo se guarda si el cobro completo es válido.
        // `input.discountCents` es el descuento total de la cuenta y sustituye al de la mesa.
        const currentDiscountCents = calculatePersistedOrderDiscountCents(order);
        const priced: PersistedOrder = {
          ...order,
          ...(input.discountCents !== undefined
            ? {
                discountCents: Math.max(0, Math.round(Number(input.discountCents) || 0)),
                appliedBenefit: null,
              }
            : {}),
          ...(input.appliedBenefit ? { appliedBenefit: input.appliedBenefit } : {}),
        };
        const coupon = input.couponCode
          ? this.requireCoupon(organizationId, branchId, order, input.couponCode, input)
          : null;
        if (coupon) {
          priced.discountCents = coupon.discountCents;
          priced.appliedBenefit = null;
        }
        const discountCents = calculatePersistedOrderDiscountCents(priced);
        let discountAuthorizedBy: string | null = null;
        if (coupon) {
          if (coupon.requiresManager) {
            if (!authorizeDiscount) {
              throw new ForbiddenException('Este cupón requiere autorización de gerencia.');
            }
            discountAuthorizedBy = authorizeDiscount();
          }
        } else if (
          Boolean(input.appliedBenefit) ||
          (discountCents > currentDiscountCents &&
            discountCents > this.policyDiscountCents(organizationId, branchId, order, input))
        ) {
          if (!authorizeDiscount) {
            throw new ForbiddenException('Este descuento requiere autorización de gerencia.');
          }
          discountAuthorizedBy = authorizeDiscount();
        }

        const totalDueCents = calculatePersistedOrderTotalCents(priced);
        if (discountCents > currentDiscountCents && totalDueCents < netPaidCents) {
          throw new BadRequestException(
            'El descuento es mayor al saldo pendiente. Para devolver dinero usa un reembolso.',
          );
        }
        const currentBalanceCents = Math.max(0, totalDueCents - netPaidCents);
        const hasItems = order.items.some((i) => i.elaborationStatus !== 'cancelado');

        // Cortesía del 100% o saldo ya cubierto: se cierra la cuenta sin línea de pago
        if (input.payments.length === 0 && (currentBalanceCents > 0 || !hasItems)) {
          throw new BadRequestException('Agrega al menos una línea de pago.');
        }
        if (input.payments.length > 0 && currentBalanceCents <= 0) {
          throw new ConflictException(
            `La cuenta ${order.folio} no tiene saldo por cobrar. Ciérrala sin líneas de pago.`,
          );
        }

        const creditCustomer =
          (db.customersByOrg[organizationId] ?? []).find((c) => c.id === input.customerId)?.name ??
          order.customer?.name;
        if (input.payments.some((p) => p?.method === 'cta_cliente') && !creditCustomer) {
          throw new BadRequestException('Elige el cliente al que se le va a cargar la cuenta.');
        }

        let totalAppliedNowCents = 0;
        let changeTotalCents = 0;
        const now = new Date().toISOString();
        const createdPayments: OrderPaymentEntry[] = [];

        for (const line of input.payments) {
          if (!VALID_METHODS.includes(line.method)) {
            throw new BadRequestException(`Método de pago no válido: ${String(line.method)}`);
          }
          const amountAppliedCents = Math.round(Number(line.amountAppliedCents));
          const tipCents = Math.max(0, Math.round(Number(line.tipCents ?? 0)));
          if (!Number.isFinite(amountAppliedCents) || amountAppliedCents <= 0) {
            throw new BadRequestException('Cada pago debe aplicar un monto mayor a $0.00.');
          }

          let externalReference: string | null = null;
          if (line.method === 'tarjeta_externa') {
            externalReference = (line.externalReference ?? '').trim();
            if (externalReference.length < 3) {
              throw new BadRequestException(
                'Para «Tarjeta externa (manual)» es obligatorio capturar el folio o referencia de la terminal (mín. 3 caracteres).',
              );
            }
          } else if (line.method !== 'efectivo') {
            externalReference = (line.externalReference ?? '').trim().slice(0, 80) || null;
          }

          let tenderedCents = amountAppliedCents + tipCents;
          let changeCents = 0;
          if (line.method === 'efectivo') {
            tenderedCents =
              line.tenderedCents !== undefined
                ? Math.round(Number(line.tenderedCents))
                : amountAppliedCents + tipCents;
            if (tenderedCents < amountAppliedCents + tipCents) {
              throw new BadRequestException(
                'El efectivo recibido es menor al monto a cobrar más propina.',
              );
            }
            changeCents = tenderedCents - (amountAppliedCents + tipCents);
          }

          totalAppliedNowCents += amountAppliedCents;
          changeTotalCents += changeCents;

          createdPayments.push({
            id: `pay-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            organizationId,
            branchId,
            orderId: order.id,
            orderFolio: order.folio,
            cashSessionId: session.id,
            method: line.method,
            confirmationSource: 'manual',
            externalReference,
            amountAppliedCents,
            tenderedCents,
            changeCents,
            tipCents,
            createdBy: actor.fullName,
            createdAt: now,
          });
        }

        if (totalAppliedNowCents > currentBalanceCents) {
          throw new ConflictException(
            `El monto aplicado ($${(totalAppliedNowCents / 100).toFixed(2)}) excede el saldo pendiente ($${(currentBalanceCents / 100).toFixed(2)}).`,
          );
        }

        // Al cobrar, el descuento queda fijo en pesos para reportes, ticket y factura
        order.discountCents = discountCents;
        if (coupon) {
          // Aquí el cobro ya es válido: si es un premio sin canjear, se descuentan sus puntos
          coupon.code = claimCoupon(
            { db, organizationId, branchId, order, customerId: input.customerId },
            coupon,
          );
          order.coupon = {
            code: coupon.code,
            label: coupon.label,
            customerId: input.customerId || null,
            redeemedAt: now,
          };
        } else if (discountCents !== currentDiscountCents) order.coupon = null;
        if (coupon) order.discountReason = `${coupon.label} (${coupon.code})`.slice(0, 90);
        else if (discountCents === 0) order.discountReason = null;
        else if (input.discountReason !== undefined) {
          order.discountReason = input.discountReason?.trim().slice(0, 60) || null;
        }
        order.appliedBenefit =
          priced.appliedBenefit && discountCents > 0
            ? {
                type: priced.appliedBenefit.type,
                label: priced.appliedBenefit.label,
                fixedCents: discountCents,
              }
            : null;
        db.paymentsByBranch[branchId] = [
          ...(db.paymentsByBranch[branchId] ?? []),
          ...createdPayments,
        ];
        const { timezone } = branch;
        for (const payment of createdPayments.filter((p) => p.method === 'cta_cliente')) {
          db.arApByBranch[branchId] = [
            {
              id: `arap-${crypto.randomUUID()}`,
              organizationId,
              branchId,
              kind: 'por_cobrar',
              counterparty: creditCustomer!,
              description: `Consumo ${order.folio}`,
              dueDate: addDays(localDate(now, timezone), CUSTOMER_CREDIT_DAYS),
              amountCents: payment.amountAppliedCents + payment.tipCents,
              settledCents: 0,
              status: 'pendiente',
              orderId: order.id,
              createdAt: now,
            },
            ...(db.arApByBranch[branchId] ?? []),
          ];
        }

        const newBalanceCents = currentBalanceCents - totalAppliedNowCents;
        order.paymentStatus = newBalanceCents === 0 ? 'pagado' : 'parcial';
        consumeOrderStock(db, order, actor.fullName);
        order.version += 1;
        order.updatedAt = now;

        // Si quedó pagado y es mesa, liberar mesa en el salón
        if (order.paymentStatus === 'pagado' && order.channel === 'mesa') {
          const floor = db.floorsByBranch[branchId];
          if (floor) {
            const table = floor.tables.find((t) =>
              order.tableId ? t.id === order.tableId : t.number === order.tableNumber,
            );
            // Si ya hay otra cuenta abierta en esa mesa, no se toca a los nuevos clientes
            const paidLineIds = new Set(order.items.map((i) => i.id));
            const hasOtherOpenOrder = (db.ordersByBranch[branchId] ?? []).some(
              (o) =>
                o.id !== order.id &&
                o.channel === 'mesa' &&
                o.tableId === table?.id &&
                o.elaborationStatus !== 'cancelado' &&
                !isOrderSettled(o),
            );
            if (table && hasOtherOpenOrder) {
              table.orderItems = table.orderItems.filter((i) => !paidLineIds.has(i.id));
            } else if (table) {
              table.status = 'libre';
              table.guests = 0;
              table.waiterName = null;
              table.elapsedMinutes = null;
              table.orderItems = [];
              table.discountCents = 0;
              table.appliedBenefit = null;
              table.tipCents = 0;
              table.updatedAt = now;
            }
          }
        }

        // Acumulación automática de puntos si se vinculó un cliente al cobro (o por teléfono del pedido en línea)
        let pointsEarned = 0;
        const orgCustomers = db.customersByOrg[organizationId] ?? [];
        const orderPhoneDigits = (order.customer?.phone ?? '').replace(/\D/g, '');
        const cardCustomerId = input.customerId ?? order.customer?.customerId;
        // Texto vacío: quien cobra quitó al cliente
        const customer = cardCustomerId !== undefined
          ? orgCustomers.find((c) => c.id === cardCustomerId)
          : orderPhoneDigits.length >= 7
            ? orgCustomers.find((c) =>
                c.phone.replace(/\D/g, '').endsWith(orderPhoneDigits.slice(-8)),
              )
            : undefined;
        if (customer) {
          order.paidByCustomerId = customer.id;
          customer.lastPurchaseAt = now;
          // Una visita por cuenta; la tienda en línea ya contó las que pagó ahí
          const countedOnline = (db.loyaltyLedgerByOrg[organizationId] ?? []).some(
            (e) => e.eventKey === `store-pts-${order.id}`,
          );
          if (order.paymentStatus === 'pagado' && !countedOnline) customer.visitsCount += 1;
          const loyaltyCfg = db.loyaltyConfigByOrg[organizationId];
          if (loyaltyCfg?.enabled && loyaltyCfg.pesosPerPoint > 0) {
            const eventKey = `cash-pts-${order.id}-${createdPayments[0]?.id ?? now}`;
            const storeEventKey = `store-pts-${order.id}`;
            const ledger = db.loyaltyLedgerByOrg[organizationId] ?? [];
            if (
              !ledger.some(
                (e) => e.eventKey === eventKey || e.eventKey === storeEventKey,
              )
            ) {
              pointsEarned = Math.floor(
                totalAppliedNowCents / (loyaltyCfg.pesosPerPoint * 100),
              );
              if (pointsEarned > 0) {
                customer.pointsBalance += pointsEarned;
                customer.updatedAt = now;
                db.loyaltyLedgerByOrg[organizationId] = [
                  {
                    id: `loy-${Date.now().toString(36)}`,
                    organizationId,
                    customerId: customer.id,
                    type: 'acumulacion',
                    pointsDelta: pointsEarned,
                    reference: `Cobro ${order.folio} ($${(totalAppliedNowCents / 100).toFixed(2)})`,
                    eventKey,
                    createdAt: now,
                  },
                  ...ledger,
                ];
              }
            }
          }
        }

        const tipsSummary = createdPayments.reduce((s, p) => s + p.tipCents, 0);
        this.store.persistAndAudit({
          organizationId,
          branchId,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          action: 'cash.order_paid',
          targetType: 'order',
          targetId: order.id,
          reason: `Cobro en ${order.folio}: $${(totalAppliedNowCents / 100).toFixed(2)} aplicado${tipsSummary > 0 ? ` + $${(tipsSummary / 100).toFixed(2)} propina` : ''}${pointsEarned > 0 ? ` · +${pointsEarned} pts` : ''}${discountAuthorizedBy ? ` · Descuento $${(discountCents / 100).toFixed(2)} autorizado por ${discountAuthorizedBy}` : ''} (${order.paymentStatus})`,
        });

        return {
          orderId: order.id,
          paymentStatus: order.paymentStatus,
          balanceDueCents: newBalanceCents,
          changeTotalCents,
          createdPayments,
          pointsEarned,
          ticket: this.getOrderTicket(organizationId, branchId, order.id),
        };
      },
    );
  }

  /** Descuento o promoción antes de cobrar, con las mismas reglas que en Caja */
  setOrderDiscount(
    organizationId: string,
    branchId: string,
    orderId: string,
    input: {
      expectedVersion: number;
      discountCents: number;
      discountReason?: string | null;
      customerId?: string | null;
      couponCode?: string | null;
      couponLineId?: string | null;
    },
    actor: { userId: string; fullName: string },
    authorizeDiscount: () => string,
  ): PersistedOrder {
    const order = (this.store.getRawDatabase().ordersByBranch[branchId] ?? []).find(
      (o) => o.id === orderId && o.organizationId === organizationId,
    );
    if (!order) throw new NotFoundException('Pedido no encontrado.');
    if (input.expectedVersion !== order.version) {
      throw new ConflictException('El pedido cambió. Actualiza la pantalla e inténtalo de nuevo.');
    }
    if (order.elaborationStatus === 'cancelado' || isOrderSettled(order)) {
      throw new ConflictException('Esta cuenta ya está cerrada.');
    }
    if (order.channel === 'mesa') {
      throw new BadRequestException('El descuento de una mesa se aplica en Mesas o al cobrar.');
    }
    const coupon = input.couponCode
      ? this.requireCoupon(organizationId, branchId, order, input.couponCode, input)
      : null;
    const requested = coupon ? coupon.discountCents : Number(input.discountCents);
    if (!Number.isInteger(requested) || requested < 0) {
      throw new BadRequestException('El descuento no es válido.');
    }
    const discountCents = Math.min(
      requested,
      calculatePersistedOrderSubtotalCents(order.items),
    );
    const priced: PersistedOrder = { ...order, discountCents, appliedBenefit: null };
    if (calculatePersistedOrderTotalCents(priced) < this.netPaidCents(branchId, order.id)) {
      throw new BadRequestException('El descuento es mayor al saldo pendiente.');
    }
    let authorizedBy = actor.fullName;
    if (coupon) {
      if (coupon.requiresManager) authorizedBy = authorizeDiscount();
    } else if (
      discountCents > calculatePersistedOrderDiscountCents(order) &&
      discountCents >
        this.policyDiscountCents(organizationId, branchId, order, {
          cashSessionId: '',
          payments: [],
          customerId: input.customerId,
        })
    ) {
      authorizedBy = authorizeDiscount();
    }
    if (coupon) {
      coupon.code = claimCoupon(
        {
          db: this.store.getRawDatabase(),
          organizationId,
          branchId,
          order,
          customerId: input.customerId,
        },
        coupon,
      );
    }
    order.discountCents = discountCents;
    order.appliedBenefit = null;
    order.coupon = coupon
      ? {
          code: coupon.code,
          label: coupon.label,
          customerId: input.customerId ?? null,
          redeemedAt: new Date().toISOString(),
        }
      : null;
    order.discountReason = coupon
      ? `${coupon.label} (${coupon.code})`.slice(0, 90)
      : discountCents > 0
        ? input.discountReason?.trim().slice(0, 60) || null
        : null;
    // El total cambió: la forma de pago acordada ya no suma
    order.paymentPlan = undefined;
    order.version += 1;
    order.updatedAt = new Date().toISOString();
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'order.discount_updated',
      targetType: 'order',
      targetId: order.id,
      reason: `Descuento de ${order.folio}: $${(discountCents / 100).toFixed(2)}${order.discountReason ? ` (${order.discountReason})` : ''}${authorizedBy !== actor.fullName ? ` · Autorizó: ${authorizedBy}` : ''}`,
    });
    return order;
  }

  /** Con código revisa ese cupón; sin código, los que le tocan al cliente */
  orderCoupons(
    organizationId: string,
    branchId: string,
    orderId: string,
    query: { customerId?: string | null; code?: string | null; lineId?: string | null },
  ): CouponCheck[] {
    const db = this.store.getRawDatabase();
    const order = (db.ordersByBranch[branchId] ?? []).find(
      (o) => o.id === orderId && o.organizationId === organizationId,
    );
    if (!order) throw new NotFoundException('Pedido no encontrado.');
    const ctx = { db, organizationId, branchId, order, customerId: query.customerId };
    return query.code?.trim()
      ? [checkCoupon(ctx, query.code, query.lineId)]
      : customerCoupons(ctx);
  }

  private requireCoupon(
    organizationId: string,
    branchId: string,
    order: PersistedOrder,
    code: string,
    input: { customerId?: string | null; couponLineId?: string | null },
  ): CouponCheck {
    const coupon = checkCoupon(
      {
        db: this.store.getRawDatabase(),
        organizationId,
        branchId,
        order,
        customerId: input.customerId,
      },
      code,
      input.couponLineId,
    );
    if (coupon.reason) throw new BadRequestException(coupon.reason);
    if (coupon.discountCents <= calculatePersistedOrderDiscountCents(order)) {
      throw new BadRequestException(
        'La cuenta ya tiene un descuento igual o mayor. Los descuentos no se acumulan.',
      );
    }
    return coupon;
  }

  /** Deja constancia de quién abrió el cajón sin un cobro */
  recordDrawerOpen(
    organizationId: string,
    branchId: string,
    actor: { userId: string; fullName: string },
  ): { registerName: string } {
    const session = (this.store.getRawDatabase().cashSessionsByBranch[branchId] ?? []).find(
      (s) => s.organizationId === organizationId && s.status === 'abierta',
    );
    if (!session) throw new BadRequestException('Primero abre un turno de caja.');
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'cash.drawer_opened',
      targetType: 'cash_session',
      targetId: session.id,
      reason: `Cajón de ${session.registerName} abierto sin cobro`,
    });
    return { registerName: session.registerName };
  }

  /** Lo que falta por cobrar de un pedido */
  balanceCents(order: PersistedOrder): number {
    if (order.elaborationStatus === 'cancelado' || isOrderSettled(order)) return 0;
    return Math.max(
      0,
      calculatePersistedOrderTotalCents(order) - this.netPaidCents(order.branchId, order.id),
    );
  }

  private netPaidCents(branchId: string, orderId: string): number {
    const db = this.store.getRawDatabase();
    const paid = (db.paymentsByBranch[branchId] ?? [])
      .filter((p) => p.orderId === orderId)
      .reduce((sum, p) => sum + p.amountAppliedCents, 0);
    const refunded = (db.refundsByBranch[branchId] ?? [])
      .filter((r) => r.orderId === orderId)
      .reduce((sum, r) => sum + r.amountCents, 0);
    return paid - refunded;
  }

  /** Descuento permitido sin PIN: promociones vigentes o descuento automático del cliente. */
  private policyDiscountCents(
    organizationId: string,
    branchId: string,
    order: PersistedOrder,
    input: PayOrderInput,
  ): number {
    const db = this.store.getRawDatabase();
    const products = db.productsByOrg[organizationId] ?? [];
    const customer = input.customerId
      ? (db.customersByOrg[organizationId] ?? []).find((c) => c.id === input.customerId)
      : undefined;
    return calculatePolicyDiscountCents({
      orderItems: order.items
        .filter((item) => item.elaborationStatus !== 'cancelado')
        .map((item) => {
          const product = products.find((p) => p.id === item.productId);
          return {
            id: item.id,
            productId: item.productId,
            name: item.name,
            unitPriceCents: item.unitPriceCents,
            quantity: item.quantity,
            note: item.note,
            isDraft: item.isDraft,
            ...promoFieldsOf(product),
            minPriceCents: item.minPriceCents,
          };
        }),
      promotions: db.floorsByBranch[branchId]?.promotions ?? [],
      customerAutoDiscountPercent: customer?.autoDiscountPercent,
    });
  }

  /** `authorizedBy` lo resuelve el servidor (rol o PIN de gerencia), nunca el cuerpo de la petición. */
  /** Todo lo que debe cumplirse para reembolsar; no cambia nada */
  checkRefund(
    organizationId: string,
    branchId: string,
    orderId: string,
    input: RefundOrderInput,
  ) {
    const db = this.store.getRawDatabase();
    const order = (db.ordersByBranch[branchId] ?? []).find(
      (o) => o.id === orderId && o.organizationId === organizationId,
    );
    if (!order) throw new NotFoundException('Pedido no encontrado.');

    const session = (db.cashSessionsByBranch[branchId] ?? []).find(
      (s) => s.id === input.cashSessionId && s.organizationId === organizationId,
    );
    if (!session || session.status !== 'abierta') {
      throw new BadRequestException('Se requiere una caja abierta para registrar el reembolso.');
    }
    if (!VALID_METHODS.includes(input.method)) {
      throw new BadRequestException('Método de reembolso no válido.');
    }
    const amountCents = Math.round(Number(input.amountCents));
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      throw new BadRequestException('El monto del reembolso debe ser mayor a $0.00.');
    }
    const reason = (input.reason ?? '').trim();
    if (reason.length < 3) {
      throw new BadRequestException('Indica el motivo del reembolso (mín. 3 caracteres).');
    }
    const paidCents = (db.paymentsByBranch[branchId] ?? [])
      .filter((p) => p.orderId === order.id)
      .reduce((sum, p) => sum + p.amountAppliedCents, 0);
    const alreadyRefundedCents = (db.refundsByBranch[branchId] ?? [])
      .filter((r) => r.orderId === order.id)
      .reduce((sum, r) => sum + r.amountCents, 0);
    const refundableCents = Math.max(0, paidCents - alreadyRefundedCents);
    if (amountCents > refundableCents) {
      throw new ConflictException(
        `El reembolso ($${(amountCents / 100).toFixed(2)}) excede el monto cobrado disponible ($${(refundableCents / 100).toFixed(2)}).`,
      );
    }
    const debtCents = this.customerDebts(branchId, order.id).reduce(
      (sum, r) => sum + r.amountCents,
      0,
    );
    if (input.method === 'cta_cliente' && amountCents > debtCents) {
      throw new ConflictException(
        'El cliente ya pagó esa cuenta o no debe tanto. Devuélvele el dinero con otra forma de pago.',
      );
    }
    if (input.method !== 'cta_cliente' && amountCents > refundableCents - debtCents) {
      throw new ConflictException(
        'Parte de esta venta está cargada a la cuenta del cliente y no la ha pagado. Reembólsala con «Cta. cliente».',
      );
    }
    return { order, session, amountCents, reason, paidCents, alreadyRefundedCents };
  }

  /** Lo que el cliente todavía debe de esta venta */
  private customerDebts(branchId: string, orderId: string) {
    return (this.store.getRawDatabase().arApByBranch[branchId] ?? []).filter(
      (r) => r.orderId === orderId && r.kind === 'por_cobrar' && r.status === 'pendiente',
    );
  }

  /** Caja donde se anota lo que llega en línea; abre una si el restaurante no tiene */
  sessionForOnlinePayments(
    organizationId: string,
    branchId: string,
    actor: { userId: string; fullName: string },
  ): string {
    const db = this.store.getRawDatabase();
    const open = (db.cashSessionsByBranch[branchId] ?? []).find((s) => s.status === 'abierta');
    if (open) return open.id;
    const registerId =
      db.configByBranch[branchId]?.registers.find((r) => r.active)?.id ?? 'reg-principal';
    return this.openSession(
      organizationId,
      branchId,
      { registerId, openingFloatCents: 0 },
      actor,
      `auto-open-mp-${branchId}-${Date.now()}`,
    ).session.id;
  }

  refundOrder(
    organizationId: string,
    branchId: string,
    orderId: string,
    input: RefundOrderInput,
    actor: { userId: string; fullName: string; authorizedBy: string },
    idempotencyKey?: string,
  ): { refund: OrderRefundEntry; pointsReversed: number; ticket: SaleTicketView } {
    return this.executeIdempotent(
      organizationId,
      `cash.refund.${branchId}.${orderId}`,
      idempotencyKey,
      input,
      () => {
        const db = this.store.getRawDatabase();
        const { order, session, amountCents, reason, paidCents, alreadyRefundedCents } =
          this.checkRefund(organizationId, branchId, orderId, input);

        const refund: OrderRefundEntry = {
          id: `ref-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          organizationId,
          branchId,
          orderId: order.id,
          orderFolio: order.folio,
          cashSessionId: session.id,
          method: input.method,
          amountCents,
          reason,
          authorizedBy: actor.authorizedBy,
          createdAt: new Date().toISOString(),
        };

        db.refundsByBranch[branchId] = [
          ...(db.refundsByBranch[branchId] ?? []),
          refund,
        ];
        if (input.method === 'cta_cliente') {
          let left = amountCents;
          for (const record of this.customerDebts(branchId, order.id)) {
            const part = Math.min(left, record.amountCents);
            record.amountCents -= part;
            left -= part;
          }
          db.arApByBranch[branchId] = db.arApByBranch[branchId]!.filter(
            (r) => r.orderId !== order.id || r.amountCents > 0,
          );
        }

        const netPaidAfter = paidCents - (alreadyRefundedCents + amountCents);
        // Reembolsar una cuenta liquidada no la vuelve a poner por cobrar
        if (isOrderSettled(order)) {
          order.paymentStatus = netPaidAfter <= 0 ? 'reembolsado' : 'pagado';
        } else {
          order.paymentStatus = netPaidAfter <= 0 ? 'pendiente' : 'parcial';
        }
        order.version += 1;
        order.updatedAt = refund.createdAt;
        const pointsReversed = this.reverseLoyaltyPoints(
          order,
          refund,
          alreadyRefundedCents + amountCents,
          paidCents,
        );

        this.store.persistAndAudit({
          organizationId,
          branchId,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          action: 'cash.order_refunded',
          targetType: 'order',
          targetId: order.id,
          reason: `Reembolso ${input.method} de $${(amountCents / 100).toFixed(2)} en ${order.folio}: ${reason}${pointsReversed > 0 ? ` · -${pointsReversed} pts` : ''}${actor.authorizedBy !== actor.fullName ? ` · Autorizó: ${actor.authorizedBy}` : ''}`,
        });

        return {
          refund,
          pointsReversed,
          ticket: this.getOrderTicket(organizationId, branchId, order.id),
        };
      },
    );
  }

  /**
   * Quita los puntos que dio la venta en proporción a lo reembolsado (todos si fue total).
   * El saldo del cliente nunca baja de cero aunque ya los haya canjeado.
   */
  private reverseLoyaltyPoints(
    order: PersistedOrder,
    refund: OrderRefundEntry,
    refundedCents: number,
    paidCents: number,
  ): number {
    const db = this.store.getRawDatabase();
    const { organizationId } = order;
    const ledger = db.loyaltyLedgerByOrg[organizationId] ?? [];
    const reversalPrefix = `refund-pts-${order.id}-`;
    const earned = new Map<string, number>();
    const reversed = new Map<string, number>();
    for (const entry of ledger) {
      if (
        entry.eventKey === `store-pts-${order.id}` ||
        entry.eventKey.startsWith(`cash-pts-${order.id}-`)
      ) {
        earned.set(entry.customerId, (earned.get(entry.customerId) ?? 0) + entry.pointsDelta);
      } else if (entry.eventKey.startsWith(reversalPrefix)) {
        reversed.set(entry.customerId, (reversed.get(entry.customerId) ?? 0) - entry.pointsDelta);
      }
    }

    let total = 0;
    const entries: LoyaltyPointEntry[] = [];
    for (const [customerId, points] of earned) {
      const customer = (db.customersByOrg[organizationId] ?? []).find((c) => c.id === customerId);
      if (!customer) continue;
      const target = Math.ceil((points * Math.min(refundedCents, paidCents)) / paidCents);
      const delta = Math.min(customer.pointsBalance, target - (reversed.get(customerId) ?? 0));
      if (delta <= 0) continue;
      customer.pointsBalance -= delta;
      customer.updatedAt = refund.createdAt;
      total += delta;
      entries.push({
        id: `loy-${crypto.randomUUID()}`,
        organizationId,
        customerId,
        type: 'reversion_reembolso',
        pointsDelta: -delta,
        reference: `Reembolso ${order.folio} ($${(refund.amountCents / 100).toFixed(2)})`,
        eventKey: `${reversalPrefix}${refund.id}-${customerId}`,
        createdAt: refund.createdAt,
      });
    }
    if (entries.length > 0) db.loyaltyLedgerByOrg[organizationId] = [...entries, ...ledger];
    return total;
  }

  closeSessionBlind(
    organizationId: string,
    branchId: string,
    sessionId: string,
    input: CloseCashSessionInput,
    actor: { userId: string; fullName: string },
    idempotencyKey?: string,
  ): { session: CashSessionView } {
    return this.executeIdempotent(
      organizationId,
      `cash.close.${branchId}.${sessionId}`,
      idempotencyKey,
      input,
      () => {
        const db = this.store.getRawDatabase();
        const session = (db.cashSessionsByBranch[branchId] ?? []).find(
          (s) => s.id === sessionId && s.organizationId === organizationId,
        );
        if (!session) throw new NotFoundException('Sesión de caja no encontrada.');
        if (session.status === 'cerrada') {
          throw new ConflictException(
            'Esta sesión de caja ya fue cerrada. Se bloqueó el cierre duplicado.',
          );
        }

        const declaredCashCents = Math.round(Number(input.declaredCashCents));
        if (!Number.isFinite(declaredCashCents) || declaredCashCents < 0) {
          throw new BadRequestException(
            'El efectivo contado declarado debe ser igual o mayor a $0.00.',
          );
        }

        const { actualExpectedCashCents } = this.computeSessionTotals(
          branchId,
          session,
          true,
        );
        const differenceCents = declaredCashCents - actualExpectedCashCents;
        const now = new Date().toISOString();

        session.status = 'cerrada';
        session.closedBy = actor.fullName;
        session.closedAt = now;
        session.expectedCashCents = actualExpectedCashCents;
        session.declaredCashCents = declaredCashCents;
        session.differenceCents = differenceCents;
        session.closeNote = (input.closeNote ?? '').trim() || null;

        this.syncBranchCashRegisterOpenFlag(branchId);
        this.store.persistAndAudit({
          organizationId,
          branchId,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          action: 'cash.session_closed',
          targetType: 'cash_session',
          targetId: session.id,
          reason: `Arqueo ciego ${session.registerName}: esperado $${(actualExpectedCashCents / 100).toFixed(2)}, declarado $${(declaredCashCents / 100).toFixed(2)}, diferencia $${(differenceCents / 100).toFixed(2)}`,
        });

        return { session: this.toSessionView(branchId, session) };
      },
    );
  }

  addPostCloseAdjustment(
    organizationId: string,
    branchId: string,
    sessionId: string,
    input: PostCloseAdjustmentInput,
    actor: { userId: string; fullName: string; role: MembershipRole },
  ): { session: CashSessionView; adjustment: CashPostCloseAdjustment } {
    if (actor.role !== 'owner' && actor.role !== 'manager') {
      throw new ForbiddenException(
        'Solo Dueño o Gerente pueden registrar ajustes auditados sobre un cierre confirmado.',
      );
    }

    const db = this.store.getRawDatabase();
    const session = (db.cashSessionsByBranch[branchId] ?? []).find(
      (s) => s.id === sessionId && s.organizationId === organizationId,
    );
    if (!session) throw new NotFoundException('Sesión de caja no encontrada.');
    if (session.status !== 'cerrada') {
      throw new BadRequestException(
        'Los ajustes post-cierre solo aplican a cierres ya confirmados.',
      );
    }

    const deltaCents = Math.round(Number(input.deltaCents));
    if (!Number.isFinite(deltaCents) || deltaCents === 0) {
      throw new BadRequestException('El monto de ajuste debe ser distinto de $0.00.');
    }
    const reason = (input.reason ?? '').trim();
    if (reason.length < 3) {
      throw new BadRequestException(
        'Indica un motivo obligatorio (mín. 3 caracteres) para el ajuste post-cierre.',
      );
    }

    const adjustment: CashPostCloseAdjustment = {
      id: `cadj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      organizationId,
      branchId,
      cashSessionId: session.id,
      deltaCents,
      reason,
      authorizedBy: actor.fullName,
      createdAt: new Date().toISOString(),
    };

    session.postCloseAdjustments.push(adjustment);
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'cash.post_close_adjustment',
      targetType: 'cash_session',
      targetId: session.id,
      reason: `Ajuste post-cierre ${deltaCents > 0 ? '+' : ''}$${(deltaCents / 100).toFixed(2)}: ${reason}`,
    });

    return {
      session: this.toSessionView(branchId, session),
      adjustment,
    };
  }

  getOrderTicket(
    organizationId: string,
    branchId: string,
    orderId: string,
  ): SaleTicketView {
    const db = this.store.getRawDatabase();
    const order = (db.ordersByBranch[branchId] ?? []).find(
      (o) => o.id === orderId && o.organizationId === organizationId,
    );
    if (!order) throw new NotFoundException('Pedido no encontrado.');

    const org = this.store.findOrganizationById(organizationId);
    const branch = this.store.findBranchScoped(organizationId, branchId);
    const payments = (db.paymentsByBranch[branchId] ?? []).filter(
      (p) => p.orderId === order.id,
    );
    const refunds = (db.refundsByBranch[branchId] ?? []).filter(
      (r) => r.orderId === order.id,
    );

    const activeItems = order.items.filter((i) => i.elaborationStatus !== 'cancelado');
    const subtotalCents = calculatePersistedOrderSubtotalCents(activeItems);
    const netSalesTotalCents = calculatePersistedOrderTotalCents(order);
    const deliveryFeeCents = calculateOrderDeliveryFeeCents(order);
    const discountCents = Math.max(0, subtotalCents + deliveryFeeCents - netSalesTotalCents);
    const paidAppliedCents = payments.reduce((sum, p) => sum + p.amountAppliedCents, 0);
    const refundedCents = refunds.reduce((sum, r) => sum + r.amountCents, 0);
    const tipsTotalCents = payments.reduce((sum, p) => sum + p.tipCents, 0);
    const changeTotalCents = payments.reduce((sum, p) => sum + p.changeCents, 0);
    const balanceDueCents = isOrderSettled(order)
      ? 0
      : Math.max(0, netSalesTotalCents - (paidAppliedCents - refundedCents));

    return {
      orderId: order.id,
      folio: order.folio,
      organizationName: org?.name ?? 'Restia',
      branchName: branch?.name ?? branchId,
      channelLabel: ORDER_CHANNEL_LABELS[order.channel],
      tableNumber: order.tableNumber,
      waiterName: order.waiterName,
      subtotalCents,
      discountCents,
      deliveryFeeCents,
      netSalesTotalCents,
      tipsTotalCents,
      grandTotalWithTipsCents: netSalesTotalCents + tipsTotalCents,
      paidAppliedCents,
      refundedCents,
      balanceDueCents,
      changeTotalCents,
      paymentStatus: order.paymentStatus,
      items: activeItems.map((i) => ({
        name: i.name,
        quantity: i.quantity,
        unitPriceCents: i.unitPriceCents,
        lineTotalCents: i.unitPriceCents * i.quantity,
        note: i.note,
      })),
      payments,
      refunds,
      invoiceCode: printableInvoiceCode(db, order),
      generatedAt: new Date().toISOString(),
    };
  }
}
