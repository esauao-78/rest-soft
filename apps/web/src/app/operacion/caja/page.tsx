'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowDownCircle,
  ArrowLeft,
  ArrowUpCircle,
  CheckCircle2,
  CreditCard,
  EyeOff,
  History,
  Lock,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  RotateCcw,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  CASH_MOVEMENT_LABELS,
  ORDER_CHANNEL_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  buildLoyaltyCardCode,
  calculateDiscountCents,
  calculatePersistedOrderDiscountCents,
  calculatePersistedOrderTotalCents,
  calculatePolicyDiscountCents,
  formatMxn,
  isOrderSettled,
  isPromotionActiveOnDate,
  sessionHasAction,
  type CashMovementType,
  type CashRegisterConfig,
  type CashSessionView,
  type CatalogProduct,
  type CustomerRecord,
  type DemoPromotion,
  type LoyaltyProgramConfig,
  type OrderPaymentEntry,
  type OrderRefundEntry,
  type PaymentMethod,
  type PersistedOrder,
  type SaleTicketView,
  type SessionContext,
} from '@mesa-norte/contracts';
import { apiClient, ApiClientError, getStoredBranchId } from '@/lib/api-client';

type CashTab = 'cobros' | 'sesiones' | 'historial';

interface PaymentDraftLine {
  id: string;
  method: PaymentMethod;
  amountMxn: string;
  tenderedMxn: string;
  tipMxn: string;
  externalReference: string;
}

function pesosToCents(raw: string): number {
  const n = Number.parseFloat(raw.replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100);
}

function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

/** En efectivo el cliente entrega al menos la cuenta más la propina */
function tenderedFor(amountMxn: string, tipMxn: string): string {
  return centsToInput(pesosToCents(amountMxn) + pesosToCents(tipMxn));
}

export default function CajaVentasPage() {
  const [session, setSession] = useState<SessionContext | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchLabel, setBranchLabel] = useState('');
  const [activeTab, setActiveTab] = useState<CashTab>('cobros');

  const [registers, setRegisters] = useState<CashRegisterConfig[]>([]);
  const [openSessions, setOpenSessions] = useState<CashSessionView[]>([]);
  const [closedSessions, setClosedSessions] = useState<CashSessionView[]>([]);
  const [payments, setPayments] = useState<OrderPaymentEntry[]>([]);
  const [refunds, setRefunds] = useState<OrderRefundEntry[]>([]);
  const [orders, setOrders] = useState<PersistedOrder[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [loyaltyConfig, setLoyaltyConfig] = useState<LoyaltyProgramConfig | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [qrScanInput, setQrScanInput] = useState('');

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Apertura de caja
  const [openRegisterId, setOpenRegisterId] = useState('');
  const [openingFloatMxn, setOpeningFloatMxn] = useState('1000.00');

  // Caja seleccionada para cobrar
  const [activeCashSessionId, setActiveCashSessionId] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [paymentLines, setPaymentLines] = useState<PaymentDraftLine[]>([]);
  const [extraDiscountMxn, setExtraDiscountMxn] = useState('');
  const [branchPromotions, setBranchPromotions] = useState<DemoPromotion[]>([]);
  const [branchProducts, setBranchProducts] = useState<CatalogProduct[]>([]);
  const [appliedPromoId, setAppliedPromoId] = useState<string | null>(null);
  const [selectedPartialItemIds, setSelectedPartialItemIds] = useState<string[]>([]);

  // Ticket y reembolso
  const [activeTicket, setActiveTicket] = useState<SaleTicketView | null>(null);
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('efectivo');
  const [refundAmountMxn, setRefundAmountMxn] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundPin, setRefundPin] = useState('');
  const [discountPin, setDiscountPin] = useState('');

  // Movimientos de caja (por sesión abierta)
  const [movSessionId, setMovSessionId] = useState('');
  const [movType, setMovType] = useState<CashMovementType>('retiro');
  const [movAmountMxn, setMovAmountMxn] = useState('');
  const [movReason, setMovReason] = useState('');

  // Arqueo ciego (por sesión abierta)
  const [closingSessionId, setClosingSessionId] = useState<string | null>(null);
  const [declaredCashMxn, setDeclaredCashMxn] = useState('');
  const [closeNote, setCloseNote] = useState('');

  // Ajuste post-cierre (historial)
  const [adjSessionId, setAdjSessionId] = useState<string | null>(null);
  const [adjDeltaMxn, setAdjDeltaMxn] = useState('');
  const [adjReason, setAdjReason] = useState('');

  const loadAll = useCallback(async (targetBranchId: string) => {
    const [cashRes, ordersRes, crmRes, floorRes, catalogRes] = await Promise.all([
      apiClient.getCashState(targetBranchId),
      apiClient.listOrders(targetBranchId),
      apiClient.getBranchCrm(targetBranchId).catch(() => null),
      apiClient.getBranchFloor(targetBranchId).catch(() => null),
      apiClient.getBranchCatalog(targetBranchId).catch(() => null),
    ]);
    if (floorRes?.floor?.promotions) {
      setBranchPromotions(floorRes.floor.promotions);
    }
    if (catalogRes?.products) {
      setBranchProducts(catalogRes.products);
    }
    setRegisters(cashRes.registers);
    setOpenSessions(cashRes.openSessions);
    setClosedSessions(cashRes.closedSessions);
    setPayments(cashRes.payments);
    setRefunds(cashRes.refunds);
    setOrders(ordersRes.orders);
    if (crmRes) {
      setCustomers(crmRes.customers);
      setLoyaltyConfig(crmRes.loyaltyConfig);
    }

    setOpenRegisterId((prev) => {
      const stillFree = cashRes.registers.find(
        (r) => r.id === prev && !cashRes.openSessions.some((s) => s.registerId === r.id),
      );
      if (stillFree) return stillFree.id;
      const firstFree = cashRes.registers.find(
        (r) => !cashRes.openSessions.some((s) => s.registerId === r.id),
      );
      return firstFree?.id ?? cashRes.registers[0]?.id ?? '';
    });

    setActiveCashSessionId((prev) =>
      prev && cashRes.openSessions.some((s) => s.id === prev)
        ? prev
        : (cashRes.openSessions[0]?.id ?? ''),
    );
    setMovSessionId((prev) =>
      prev && cashRes.openSessions.some((s) => s.id === prev)
        ? prev
        : (cashRes.openSessions[0]?.id ?? ''),
    );
    setSelectedOrderId((prev) =>
      prev && ordersRes.orders.some((o) => o.id === prev)
        ? prev
        : (ordersRes.orders.find((o) => !isOrderSettled(o))?.id ??
          ordersRes.orders[0]?.id ??
          null),
    );
  }, []);

  useEffect(() => {
    let active = true;
    apiClient
      .getMe()
      .then(async (me) => {
        if (!active) return;
        setSession(me.session);
        const stored = getStoredBranchId();
        const branch =
          me.session.allowedBranches.find((b) => b.id === stored) ??
          me.session.allowedBranches[0];
        if (!branch) {
          setError('No tienes sucursales asignadas.');
          setLoading(false);
          return;
        }
        setBranchLabel(`${me.session.organization.name} · ${branch.name}`);
        if (
          !sessionHasAction(me.session, 'caja.cobrar') &&
          !sessionHasAction(me.session, 'finanzas.ver')
        ) {
          setLoading(false);
          return;
        }
        setBranchId(branch.id);
        await loadAll(branch.id);
        if (active) setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Inicia sesión para operar caja y ventas.',
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? null,
    [orders, selectedOrderId],
  );

  const getOrderBalanceCents = useCallback(
    (order: PersistedOrder) => {
      if (isOrderSettled(order)) return 0;
      const total = calculatePersistedOrderTotalCents(order);
      const paid = payments
        .filter((p) => p.orderId === order.id)
        .reduce((s, p) => s + p.amountAppliedCents, 0);
      const ref = refunds
        .filter((r) => r.orderId === order.id)
        .reduce((s, r) => s + r.amountCents, 0);
      return Math.max(0, total - (paid - ref));
    },
    [payments, refunds],
  );

  const selectedOrderBalanceCents = useMemo(() => {
    if (!selectedOrder) return 0;
    const baseBalance = getOrderBalanceCents(selectedOrder);
    const extraDisc = pesosToCents(extraDiscountMxn);
    return Math.max(0, baseBalance - extraDisc);
  }, [selectedOrder, getOrderBalanceCents, extraDiscountMxn]);

  // Cortesía del 100% o saldo ya cubierto: se cierra la cuenta sin línea de pago
  const closesWithoutPayment =
    !!selectedOrder &&
    !isOrderSettled(selectedOrder) &&
    selectedOrderBalanceCents === 0 &&
    selectedOrder.items.some((i) => i.elaborationStatus !== 'cancelado');

  /** Deja un solo pago por el saldo, conservando método y propina capturados */
  const resetToSinglePayment = (netCents: number, keepReference = true) => {
    const first = paymentLines[0];
    const amountMxn = centsToInput(netCents);
    const tipMxn = first?.tipMxn ?? '0.00';
    setPaymentLines(
      netCents > 0
        ? [
            {
              id: `line-${Date.now()}`,
              method: first?.method ?? 'efectivo',
              amountMxn,
              tenderedMxn: tenderedFor(amountMxn, tipMxn),
              tipMxn,
              externalReference: keepReference ? (first?.externalReference ?? '') : '',
            },
          ]
        : [],
    );
  };

  const activeTodayPromotions = useMemo(
    () => branchPromotions.filter((p) => isPromotionActiveOnDate(p)),
    [branchPromotions],
  );

  const toPromoItems = useCallback(
    (order: PersistedOrder) =>
      order.items
        .filter((it) => !it.canceledAt)
        .map((it) => {
          const catalogProd = branchProducts.find((p) => p.id === it.productId);
          return {
            id: it.id,
            productId: it.productId,
            name: it.name,
            unitPriceCents: it.unitPriceCents,
            quantity: it.quantity,
            note: it.note,
            isDraft: it.isDraft,
            subcategory: catalogProd?.subcategory ?? null,
            eligibleForPromos: catalogProd?.eligibleForPromos !== false,
          };
        }),
    [branchProducts],
  );

  const computePromoDiscountForOrder = useCallback(
    (order: PersistedOrder, promo: DemoPromotion) =>
      calculateDiscountCents({
        orderItems: toPromoItems(order),
        discountCents: 0,
        appliedBenefit: {
          type: 'promocion',
          label: promo.label,
          percent: promo.percent,
          fixedCents: promo.fixedCents,
          buyQty: promo.buyQty,
          payQty: promo.payQty,
          applicableSubcategories: promo.applicableSubcategories,
        },
      }),
    [toPromoItems],
  );

  const canOperateCash = sessionHasAction(session, 'caja.cobrar');
  const canViewCash = canOperateCash || sessionHasAction(session, 'finanzas.ver');

  // Mismo criterio que el servidor: promociones y descuento del cliente no piden PIN
  const discountNeedsPin = useMemo(() => {
    const extra = pesosToCents(extraDiscountMxn);
    if (!selectedOrder || extra <= 0 || sessionHasAction(session, 'descuentos.aplicar')) {
      return false;
    }
    return (
      calculatePersistedOrderDiscountCents(selectedOrder) + extra >
      calculatePolicyDiscountCents({
        orderItems: toPromoItems(selectedOrder),
        promotions: branchPromotions,
        customerAutoDiscountPercent: customers.find((c) => c.id === selectedCustomerId)
          ?.autoDiscountPercent,
      })
    );
  }, [
    selectedOrder,
    extraDiscountMxn,
    session,
    toPromoItems,
    branchPromotions,
    customers,
    selectedCustomerId,
  ]);

  // Inicializar línea de pago al cambiar de pedido (y auto-aplicar promo vigente si aplica)
  useEffect(() => {
    if (!selectedOrder) {
      setPaymentLines([]);
      setSelectedPartialItemIds([]);
      setAppliedPromoId(null);
      return;
    }
    const bal = getOrderBalanceCents(selectedOrder);
    let autoDiscCents = 0;
    let chosenPromoId: string | null = null;
    if (
      selectedOrder.paymentStatus === 'pendiente' &&
      calculatePersistedOrderDiscountCents(selectedOrder) === 0 &&
      bal > 0
    ) {
      for (const promo of activeTodayPromotions) {
        if (!promo.autoApply) continue;
        const d = computePromoDiscountForOrder(selectedOrder, promo);
        if (d > autoDiscCents) {
          autoDiscCents = d;
          chosenPromoId = promo.id;
        }
      }
    }
    const netBal = Math.max(0, bal - autoDiscCents);
    setAppliedPromoId(chosenPromoId);
    setExtraDiscountMxn(autoDiscCents > 0 ? centsToInput(autoDiscCents) : '');
    setSelectedPartialItemIds([]);
    setSelectedCustomerId('');
    setDiscountPin('');
    setPaymentLines(
      netBal > 0
        ? [
            {
              id: 'line-1',
              method: 'efectivo',
              amountMxn: centsToInput(netBal),
              tenderedMxn: centsToInput(netBal),
              tipMxn: '0.00',
              externalReference: '',
            },
          ]
        : [],
    );
  }, [selectedOrder, getOrderBalanceCents, activeTodayPromotions, computePromoDiscountForOrder]);

  const totalDraftAppliedCents = useMemo(
    () => paymentLines.reduce((s, l) => s + pesosToCents(l.amountMxn), 0),
    [paymentLines],
  );
  const totalDraftTipsCents = useMemo(
    () => paymentLines.reduce((s, l) => s + pesosToCents(l.tipMxn), 0),
    [paymentLines],
  );
  const totalDraftChangeCents = useMemo(
    () =>
      paymentLines.reduce((s, l) => {
        if (l.method !== 'efectivo') return s;
        const applied = pesosToCents(l.amountMxn);
        const tip = pesosToCents(l.tipMxn);
        const tendered = pesosToCents(l.tenderedMxn);
        return s + Math.max(0, tendered - (applied + tip));
      }, 0),
    [paymentLines],
  );

  const handleOpenSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId || !openRegisterId) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await apiClient.openCashSession(
        branchId,
        {
          registerId: openRegisterId,
          openingFloatCents: pesosToCents(openingFloatMxn),
        },
        `open-${openRegisterId}-${Date.now()}`,
      );
      await loadAll(branchId);
      setActiveCashSessionId(res.session.id);
      setNotice(
        `Caja «${res.session.registerName}» abierta con fondo inicial de ${formatMxn(res.session.openingFloatCents)}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo abrir la caja.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId || !movSessionId) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      await apiClient.addCashMovement(branchId, movSessionId, {
        type: movType,
        amountCents: pesosToCents(movAmountMxn),
        reason: movReason.trim(),
      });
      setMovAmountMxn('');
      setMovReason('');
      await loadAll(branchId);
      setNotice(`${CASH_MOVEMENT_LABELS[movType]} registrado correctamente.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el movimiento.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePayOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId || !selectedOrder || !activeCashSessionId) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      // Misma clave mientras la cuenta no cambie: reintentar no cobra dos veces
      const idemKey = `pay-${selectedOrder.id}-v${selectedOrder.version}`;
      const extraDiscCents = pesosToCents(extraDiscountMxn);
      const res = await apiClient.payOrder(
        branchId,
        selectedOrder.id,
        {
          cashSessionId: activeCashSessionId,
          expectedBalanceCents: getOrderBalanceCents(selectedOrder),
          customerId: selectedCustomerId || null,
          discountCents:
            extraDiscCents > 0
              ? calculatePersistedOrderDiscountCents(selectedOrder) + extraDiscCents
              : undefined,
          managerPin: discountNeedsPin ? discountPin.trim() || undefined : undefined,
          payments: (closesWithoutPayment ? [] : paymentLines).map((l) => ({
            method: l.method,
            amountAppliedCents: pesosToCents(l.amountMxn),
            tenderedCents:
              l.method === 'efectivo' ? pesosToCents(l.tenderedMxn) : undefined,
            tipCents: pesosToCents(l.tipMxn),
            externalReference: l.externalReference.trim() || null,
          })),
        },
        idemKey,
      );
      setDiscountPin('');
      setActiveTicket(res.ticket);
      await loadAll(branchId);
      setNotice(
        `Cobro registrado en ${selectedOrder.folio} (${PAYMENT_STATUS_LABELS[res.paymentStatus]}).${res.changeTotalCents > 0 ? ` Cambio: ${formatMxn(res.changeTotalCents)}.` : ''}${res.pointsEarned && res.pointsEarned > 0 ? ` +${res.pointsEarned} puntos acreditados al cliente.` : ''}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el cobro.');
      if (err instanceof ApiClientError && err.status === 409) {
        await loadAll(branchId).catch(() => undefined);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenTicket = async (orderId: string) => {
    if (!branchId) return;
    setError(null);
    try {
      const res = await apiClient.getOrderTicket(branchId, orderId);
      setActiveTicket(res.ticket);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el ticket.');
    }
  };

  const handleRefundOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId || !activeTicket || !activeCashSessionId) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    const refundVersion = orders.find((o) => o.id === activeTicket.orderId)?.version ?? 0;
    try {
      const res = await apiClient.refundOrder(
        branchId,
        activeTicket.orderId,
        {
          cashSessionId: activeCashSessionId,
          method: refundMethod,
          amountCents: pesosToCents(refundAmountMxn),
          reason: refundReason.trim(),
          managerPin: refundPin.trim() || undefined,
        },
        `ref-${activeTicket.orderId}-v${refundVersion}`,
      );
      setActiveTicket(res.ticket);
      setRefundAmountMxn('');
      setRefundReason('');
      setRefundPin('');
      await loadAll(branchId);
      setNotice(
        `Reembolso de ${formatMxn(res.refund.amountCents)} registrado en ${activeTicket.folio}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el reembolso.');
      if (err instanceof ApiClientError && err.status === 409) {
        await loadAll(branchId).catch(() => undefined);
        await apiClient
          .getOrderTicket(branchId, activeTicket.orderId)
          .then((fresh) => setActiveTicket(fresh.ticket))
          .catch(() => undefined);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseBlind = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId || !closingSessionId) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await apiClient.closeCashSession(
        branchId,
        closingSessionId,
        {
          declaredCashCents: pesosToCents(declaredCashMxn),
          closeNote: closeNote.trim() || undefined,
        },
        `close-${closingSessionId}-${Date.now()}`,
      );
      setClosingSessionId(null);
      setDeclaredCashMxn('');
      setCloseNote('');
      await loadAll(branchId);
      setActiveTab('historial');
      const diff = res.session.differenceCents ?? 0;
      setNotice(
        `Cierre confirmado en ${res.session.registerName}. Esperado: ${formatMxn(res.session.expectedCashCents ?? 0)} · Declarado: ${formatMxn(res.session.declaredCashCents ?? 0)} · Diferencia: ${diff >= 0 ? '+' : '-'}${formatMxn(Math.abs(diff))}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cerrar la caja.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePostCloseAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId || !adjSessionId) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const parsed = Number.parseFloat(adjDeltaMxn.replace(',', '.'));
      const deltaCents = Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
      await apiClient.addCashPostCloseAdjustment(branchId, adjSessionId, {
        deltaCents,
        reason: adjReason.trim(),
      });
      setAdjSessionId(null);
      setAdjDeltaMxn('');
      setAdjReason('');
      await loadAll(branchId);
      setNotice('Ajuste auditado post-cierre registrado correctamente.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el ajuste.');
    } finally {
      setSubmitting(false);
    }
  };

  const isAdmin = session?.role === 'owner' || session?.role === 'manager';

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-[#103D40] px-4 py-3 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/operacion/mesas"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Mesas</span>
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold">
              Caja y Control de Ventas · Fase 06
            </h1>
            {branchLabel && (
              <p className="truncate text-xs text-white/80">{branchLabel}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            hidden={!canViewCash}
            className={`rounded-full px-3 py-1 text-xs font-bold ${
              openSessions.length > 0
                ? 'bg-[#16A34A]/25 text-[#BBF7D0]'
                : 'bg-[#BD400D]/40 text-white'
            }`}
          >
            {openSessions.length > 0
              ? `${openSessions.length} caja(s) abierta(s)`
              : 'Sin caja abierta'}
          </span>
          <Link
            href="/operacion/pedidos"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
          >
            <Receipt className="h-4 w-4" aria-hidden="true" />
            <span>Pedidos</span>
          </Link>
          {branchId && (
            <button
              type="button"
              onClick={() => void loadAll(branchId)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3.5 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3.5 text-sm font-semibold text-[#0B6640]"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        {session && !canOperateCash && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-[#F5C26B] bg-[#FFFBEB] p-3.5 text-sm font-semibold text-[#8C4300]"
          >
            <Lock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>
              {canViewCash
                ? 'Solo consulta: tu perfil no puede abrir, cerrar ni cobrar en caja.'
                : 'Tu perfil no tiene acceso a caja. Pide al Dueño o Gerente que active «Cobrar y cerrar cuentas» en Configuración → Equipo.'}
            </span>
          </div>
        )}

        {/* Navegación interna de Caja */}
        <div
          role="tablist"
          aria-label="Secciones de Caja"
          hidden={Boolean(session) && !canViewCash}
          className="flex flex-wrap gap-2 rounded-xl border border-[#DFE5E8] bg-white p-1.5 [&[hidden]]:hidden"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'cobros'}
            onClick={() => setActiveTab('cobros')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'cobros'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <CreditCard className="h-4 w-4" aria-hidden="true" />
            <span>Cobros y Ticket</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'sesiones'}
            onClick={() => setActiveTab('sesiones')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'sesiones'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Wallet className="h-4 w-4" aria-hidden="true" />
            <span>Apertura, Movimientos y Arqueo Ciego ({openSessions.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'historial'}
            onClick={() => setActiveTab('historial')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'historial'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <History className="h-4 w-4" aria-hidden="true" />
            <span>Historial de Cortes ({closedSessions.length})</span>
          </button>
        </div>

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando módulo de caja y ventas...
          </div>
        ) : session && !canViewCash ? null : activeTab === 'cobros' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* COLUMNA IZQUIERDA: Cuentas y Pedidos */}
            <section className="space-y-3 lg:col-span-5">
              {openSessions.length === 0 ? (
                <div className="rounded-xl border border-[#F5C26B] bg-[#FFFBEB] p-4 text-xs font-semibold text-[#8C4300]">
                  <p>No hay ninguna caja abierta en esta sucursal.</p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('sesiones')}
                    className="mt-2 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#BD400D] px-3 py-1.5 text-xs font-bold text-white"
                  >
                    <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Abrir caja ahora</span>
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
                  <label className="block text-[11px] font-bold uppercase text-[#48606A]">
                    Caja activa para cobrar
                  </label>
                  <select
                    value={activeCashSessionId}
                    onChange={(e) => setActiveCashSessionId(e.target.value)}
                    aria-label="Caja activa para cobrar"
                    className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-bold"
                  >
                    {openSessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.registerName} · Fondo {formatMxn(s.openingFloatCents)} · Ventas{' '}
                        {formatMxn(s.totals.netSalesCents)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-2">
                <h2 className="text-xs font-bold uppercase text-[#48606A]">
                  Cuentas de la sucursal ({orders.length})
                </h2>
                {orders.map((order) => {
                  const total = calculatePersistedOrderTotalCents(order);
                  const balance = getOrderBalanceCents(order);
                  const isSel = order.id === selectedOrderId;
                  return (
                    <button
                      key={order.id}
                      type="button"
                      onClick={() => {
                        setSelectedOrderId(order.id);
                        setActiveTicket(null);
                      }}
                      className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                        isSel
                          ? 'border-[#103D40] bg-white ring-2 ring-[#103D40]/20'
                          : 'border-[#DFE5E8] bg-white hover:border-[#103D40]/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-bold text-[#103D40]">
                              {order.folio}
                            </span>
                            <span className="rounded bg-[#F0F3F5] px-2 py-0.5 text-[11px] font-bold">
                              {ORDER_CHANNEL_LABELS[order.channel]}
                              {order.tableNumber ? ` #${order.tableNumber}` : ''}
                            </span>
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                                isOrderSettled(order)
                                  ? 'bg-[#E8F7F0] text-[#0B6640]'
                                  : order.paymentStatus === 'parcial'
                                    ? 'bg-[#EAF2FF] text-[#134B9A]'
                                    : 'bg-[#FFF5E0] text-[#8C4300]'
                              }`}
                            >
                              {PAYMENT_STATUS_LABELS[order.paymentStatus]}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-[#48606A]">
                            {order.items.filter((i) => i.elaborationStatus !== 'cancelado').length}{' '}
                            platillo(s) · Mesero: {order.waiterName}
                          </p>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="text-sm font-extrabold text-[#162A32]">
                            {formatMxn(total)}
                          </div>
                          <div className="text-[11px] font-semibold text-[#BD400D]">
                            {balance > 0
                              ? `Saldo: ${formatMxn(balance)}`
                              : isOrderSettled(order)
                                ? PAYMENT_STATUS_LABELS[order.paymentStatus]
                                : 'Sin saldo'}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* COLUMNA DERECHA: Formulario de Cobro Mixto / Parcial y Ticket */}
            <section className="space-y-4 lg:col-span-7">
              {!selectedOrder ? (
                <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
                  Selecciona una cuenta para cobrar o consultar su ticket.
                </div>
              ) : (
                <div className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#DFE5E8] pb-3">
                    <div>
                      <h2 className="text-lg font-extrabold text-[#162A32]">
                        {selectedOrder.folio} · {ORDER_CHANNEL_LABELS[selectedOrder.channel]}
                        {selectedOrder.tableNumber ? ` #${selectedOrder.tableNumber}` : ''}
                      </h2>
                      <p className="text-xs text-[#48606A]">
                        Total venta:{' '}
                        <strong className="text-[#162A32]">
                          {formatMxn(calculatePersistedOrderTotalCents(selectedOrder))}
                        </strong>{' '}
                        · Saldo por cobrar:{' '}
                        <strong className="text-[#BD400D]">
                          {formatMxn(selectedOrderBalanceCents)}
                        </strong>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleOpenTicket(selectedOrder.id)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 py-1.5 text-xs font-bold text-[#162A32] hover:bg-white"
                    >
                      <Receipt className="h-4 w-4" aria-hidden="true" />
                      <span>Ver Ticket / Reembolso</span>
                    </button>
                  </div>

                  {selectedOrder.paymentStatus === 'reembolsado' ? (
                    <div className="rounded-xl border border-[#F5C26B] bg-[#FFFBEB] p-4 text-sm font-semibold text-[#8C4300]">
                      Esta cuenta se reembolsó completa y no tiene saldo por cobrar. Si el cliente
                      vuelve a pagar, crea un pedido nuevo.
                    </div>
                  ) : selectedOrder.paymentStatus === 'pagado' ? (
                    <div className="rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-4 text-sm font-semibold text-[#0B6640]">
                      Esta cuenta ya está liquidada. El sistema bloquea cualquier cobro duplicado.
                      Pulsa «Ver Ticket / Reembolso» si necesitas consultar el comprobante o emitir
                      una devolución autorizada.
                    </div>
                  ) : (
                    <form onSubmit={(e) => void handlePayOrder(e)} className="space-y-4">
                      {/* Vincular cliente (puntos + descuento automático del cliente) */}
                      <div className="space-y-1.5 rounded-xl border border-[#B5D1FB] bg-[#F5F9FF] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label
                            htmlFor="cash-loyalty-customer"
                            className="text-xs font-bold text-[#134B9A]"
                          >
                            Cliente (puntos{loyaltyConfig?.enabled ? ` · cada $${loyaltyConfig.pesosPerPoint} MXN = 1 pt` : ''} y descuento automático)
                          </label>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(() => {
                              const cust = customers.find((c) => c.id === selectedCustomerId);
                              if (!cust || !(cust.autoDiscountPercent && cust.autoDiscountPercent > 0)) {
                                return null;
                              }
                              return (
                                <span className="rounded bg-[#E6F6EC] px-2 py-0.5 font-mono text-[11px] font-bold text-[#0F6E3A]">
                                  Desc. auto {cust.autoDiscountPercent}% aplicado
                                </span>
                              );
                            })()}
                            {selectedCustomerId && loyaltyConfig?.enabled && (
                              <span className="rounded bg-[#E8F7F0] px-2 py-0.5 font-mono text-[11px] font-bold text-[#0B6640]">
                                +
                                {Math.floor(
                                  totalDraftAppliedCents / (loyaltyConfig.pesosPerPoint * 100),
                                )}{' '}
                                pts en este cobro
                              </span>
                            )}
                          </div>
                        </div>
                        <select
                          id="cash-loyalty-customer"
                          value={selectedCustomerId}
                          onChange={(e) => {
                            const cid = e.target.value;
                            setSelectedCustomerId(cid);
                            const cust = customers.find((c) => c.id === cid);
                            const baseBal = getOrderBalanceCents(selectedOrder);
                            if (cust?.autoDiscountPercent && cust.autoDiscountPercent > 0) {
                              const discCents = Math.round(
                                (baseBal * cust.autoDiscountPercent) / 100,
                              );
                              const netCents = Math.max(0, baseBal - discCents);
                              setExtraDiscountMxn(centsToInput(discCents));
                              resetToSinglePayment(netCents);
                              setNotice(
                                `Descuento automático del ${cust.autoDiscountPercent}% aplicado por cliente ${cust.name} (-${formatMxn(discCents)}).`,
                              );
                            } else {
                              setExtraDiscountMxn('');
                              resetToSinglePayment(baseBal);
                            }
                          }}
                          className="h-9 w-full rounded-lg border border-[#B5D1FB] bg-white px-2.5 text-xs font-semibold text-[#162A32]"
                        >
                          <option value="">Sin cliente</option>
                          {customers.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} {c.phone ? `(${c.phone})` : ''} — {c.pointsBalance} pts
                              {(c.autoDiscountPercent ?? 0) > 0
                                ? ` · Desc. auto ${c.autoDiscountPercent}%`
                                : ''}
                            </option>
                          ))}
                        </select>

                        {/* Escáner / lector rápido de QR de tarjeta virtual Mi Club */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <div className="relative flex-1">
                            <QrCode
                              className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-[#134B9A]"
                              aria-hidden="true"
                            />
                            <input
                              type="text"
                              value={qrScanInput}
                              onChange={(e) => setQrScanInput(e.target.value)}
                              placeholder="Escanear QR Mi Club (MN-CLUB-...) o teléfono"
                              aria-label="Escanear código QR de tarjeta de lealtad"
                              className="h-8 w-full rounded-lg border border-[#B5D1FB] bg-white pl-8 pr-2.5 font-mono text-[11px]"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const raw = qrScanInput.trim().toUpperCase();
                              const digits = qrScanInput.replace(/\D/g, '');
                              const match = customers.find((c) => {
                                const code = buildLoyaltyCardCode(c.id).toUpperCase();
                                if (raw && (code === raw || c.id.toUpperCase() === raw)) {
                                  return true;
                                }
                                if (
                                  digits.length >= 7 &&
                                  c.phone.replace(/\D/g, '').endsWith(digits.slice(-8))
                                ) {
                                  return true;
                                }
                                return false;
                              });
                              if (!match) {
                                setError(
                                  `No se encontró tarjeta de lealtad para "${qrScanInput.trim()}".`,
                                );
                                return;
                              }
                              setError(null);
                              setSelectedCustomerId(match.id);
                              setQrScanInput('');
                              const baseBal = getOrderBalanceCents(selectedOrder);
                              if (match.autoDiscountPercent && match.autoDiscountPercent > 0) {
                                const discCents = Math.round(
                                  (baseBal * match.autoDiscountPercent) / 100,
                                );
                                const netCents = Math.max(0, baseBal - discCents);
                                setExtraDiscountMxn(centsToInput(discCents));
                                resetToSinglePayment(netCents);
                              }
                              setNotice(
                                `Tarjeta QR escaneada: ${match.name} (${buildLoyaltyCardCode(match.id)} · ${match.pointsBalance} pts).`,
                              );
                            }}
                            disabled={!qrScanInput.trim()}
                            className="h-8 rounded-lg bg-[#134B9A] px-2.5 text-[11px] font-bold text-white disabled:opacity-50"
                          >
                            Leer QR
                          </button>
                        </div>
                      </div>

                      {/* Cierre parcial por productos específicos */}
                      {(() => {
                        const activeItems = selectedOrder.items.filter(
                          (i) => i.elaborationStatus !== 'cancelado',
                        );
                        if (activeItems.length === 0) return null;
                        const selectedSumCents = activeItems
                          .filter((i) => selectedPartialItemIds.includes(i.id))
                          .reduce((acc, i) => acc + i.unitPriceCents * i.quantity, 0);
                        return (
                          <div className="space-y-2 rounded-xl border border-[#DFE5E8] bg-[#FAFBFD] p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <div className="text-xs font-bold text-[#162A32]">
                                  Cierre parcial por productos
                                </div>
                                <div className="text-[11px] text-[#48606A]">
                                  Marca solo los productos a cobrar ahora sin cerrar toda la cuenta.
                                </div>
                              </div>
                              {selectedSumCents > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const capped = Math.min(
                                      selectedOrderBalanceCents,
                                      selectedSumCents,
                                    );
                                    setPaymentLines([
                                      {
                                        id: `line-${Date.now()}`,
                                        method: paymentLines[0]?.method ?? 'efectivo',
                                        amountMxn: centsToInput(capped),
                                        tenderedMxn: centsToInput(capped),
                                        tipMxn: '0.00',
                                        externalReference: '',
                                      },
                                    ]);
                                    setNotice(
                                      `Monto parcial cargado por ${formatMxn(capped)} (${selectedPartialItemIds.length} producto(s)). La cuenta permanecerá abierta por el saldo restante.`,
                                    );
                                  }}
                                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#BD400D] px-2.5 text-[11px] font-bold text-white"
                                >
                                  Cobrar seleccionados ({formatMxn(selectedSumCents)})
                                </button>
                              )}
                            </div>
                            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                              {activeItems.map((item) => {
                                const checked = selectedPartialItemIds.includes(item.id);
                                return (
                                  <label
                                    key={item.id}
                                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                                      checked
                                        ? 'border-[#BD400D] bg-[#FFF4EE]'
                                        : 'border-[#DFE5E8] bg-white'
                                    }`}
                                  >
                                    <span className="flex items-center gap-2">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          setSelectedPartialItemIds((prev) =>
                                            prev.includes(item.id)
                                              ? prev.filter((id) => id !== item.id)
                                              : [...prev, item.id],
                                          )
                                        }
                                        className="h-3.5 w-3.5 accent-[#BD400D]"
                                      />
                                      <span className="font-semibold text-[#162A32]">
                                        {item.quantity}x {item.name}
                                      </span>
                                    </span>
                                    <span className="font-mono text-[11px] font-bold text-[#103D40]">
                                      {formatMxn(item.unitPriceCents * item.quantity)}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })()}

                      {/* Promociones vigentes hoy (auto-aplicables en caja) */}
                      {activeTodayPromotions.length > 0 && selectedOrder && (
                        <div className="space-y-2 rounded-xl border border-orange-200 bg-orange-50 p-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-extrabold text-[#BD400D]">
                              Promociones vigentes hoy ({activeTodayPromotions.length})
                            </span>
                            {appliedPromoId && (
                              <button
                                type="button"
                                onClick={() => {
                                  const baseBal = getOrderBalanceCents(selectedOrder);
                                  setAppliedPromoId(null);
                                  setExtraDiscountMxn('');
                                  resetToSinglePayment(baseBal, false);
                                }}
                                className="text-[11px] font-bold text-[#103D40] underline"
                              >
                                Quitar promo
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {activeTodayPromotions.map((promo) => {
                              const disc = computePromoDiscountForOrder(selectedOrder, promo);
                              const isApplied = appliedPromoId === promo.id;
                              return (
                                <button
                                  key={promo.id}
                                  type="button"
                                  onClick={() => {
                                    const baseBal = getOrderBalanceCents(selectedOrder);
                                    const netBal = Math.max(0, baseBal - disc);
                                    setAppliedPromoId(promo.id);
                                    setExtraDiscountMxn(disc > 0 ? centsToInput(disc) : '');
                                    resetToSinglePayment(netBal, false);
                                  }}
                                  className={`rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-bold ${
                                    isApplied
                                      ? 'border-emerald-500 bg-emerald-100 text-emerald-950'
                                      : 'border-orange-300 bg-white text-[#103D40]'
                                  }`}
                                >
                                  {promo.label}{' '}
                                  <span className="font-mono text-[#BD400D]">
                                    (−{formatMxn(disc)})
                                  </span>
                                  {isApplied ? ' ✓' : ''}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Descuento adicional previo al cobro */}
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F6F7F9] p-3">
                        <label
                          htmlFor="extra-discount-input"
                          className="text-xs font-bold text-[#162A32]"
                        >
                          Descuento adicional en caja ($ MXN)
                        </label>
                        <input
                          id="extra-discount-input"
                          type="number"
                          step="0.01"
                          min="0"
                          value={extraDiscountMxn}
                          onChange={(e) => {
                            setExtraDiscountMxn(e.target.value);
                            setAppliedPromoId(null);
                            // Con un solo pago por el total, el importe sigue al descuento
                            if (paymentLines.length <= 1 && selectedPartialItemIds.length === 0) {
                              resetToSinglePayment(
                                Math.max(
                                  0,
                                  getOrderBalanceCents(selectedOrder) -
                                    pesosToCents(e.target.value),
                                ),
                              );
                            }
                          }}
                          placeholder="0.00"
                          className="h-9 w-32 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-right font-mono text-xs font-bold"
                        />
                        {discountNeedsPin && (
                          <div className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-[#DFE5E8] pt-2">
                            <label
                              htmlFor="discount-pin-input"
                              className="text-xs font-semibold text-[#8C4300]"
                            >
                              Este descuento necesita el PIN de un gerente
                            </label>
                            <input
                              id="discount-pin-input"
                              type="password"
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              maxLength={6}
                              value={discountPin}
                              onChange={(e) => setDiscountPin(e.target.value)}
                              placeholder="PIN"
                              className="h-9 w-32 rounded-lg border border-[#F5C26B] bg-white px-2.5 text-center font-mono text-xs font-bold"
                            />
                          </div>
                        )}
                      </div>

                      {/* Líneas de pago (parciales o mixtas) */}
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase text-[#48606A]">
                            Métodos de pago (parcial o mixto)
                          </h3>
                          <button
                            type="button"
                            onClick={() => {
                              const remaining = Math.max(
                                0,
                                selectedOrderBalanceCents - totalDraftAppliedCents,
                              );
                              setPaymentLines((prev) => [
                                ...prev,
                                {
                                  id: `line-${Date.now()}`,
                                  method: 'tarjeta_externa',
                                  amountMxn: centsToInput(remaining),
                                  tenderedMxn: centsToInput(remaining),
                                  tipMxn: '0.00',
                                  externalReference: '',
                                },
                              ]);
                            }}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#103D40] px-2.5 py-1 text-xs font-bold text-white"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Agregar otro método</span>
                          </button>
                        </div>

                        {paymentLines.map((line, idx) => (
                          <div
                            key={line.id}
                            className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#103D40]">
                                Pago #{idx + 1}
                              </span>
                              {paymentLines.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPaymentLines((prev) =>
                                      prev.filter((item) => item.id !== line.id),
                                    )
                                  }
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#9B1C1C]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Quitar</span>
                                </button>
                              )}
                            </div>

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                              <div>
                                <label className="block text-[11px] font-bold text-[#48606A]">
                                  Método
                                </label>
                                <select
                                  value={line.method}
                                  aria-label={`Método pago ${idx + 1}`}
                                  onChange={(e) => {
                                    const nextMethod = e.target.value as PaymentMethod;
                                    setPaymentLines((prev) =>
                                      prev.map((item) =>
                                        item.id === line.id
                                          ? {
                                              ...item,
                                              method: nextMethod,
                                              tenderedMxn: tenderedFor(item.amountMxn, item.tipMxn),
                                            }
                                          : item,
                                      ),
                                    );
                                  }}
                                  className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-semibold"
                                >
                                  <option value="efectivo">
                                    {PAYMENT_METHOD_LABELS.efectivo}
                                  </option>
                                  <option value="tarjeta_externa">
                                    {PAYMENT_METHOD_LABELS.tarjeta_externa}
                                  </option>
                                  <option value="transferencia">
                                    {PAYMENT_METHOD_LABELS.transferencia}
                                  </option>
                                </select>
                              </div>

                              <div>
                                <label className="block text-[11px] font-bold text-[#48606A]">
                                  Monto a aplicar ($ MXN)
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0.01"
                                  aria-label={`Monto a aplicar pago ${idx + 1}`}
                                  value={line.amountMxn}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setPaymentLines((prev) =>
                                      prev.map((item) =>
                                        item.id === line.id
                                          ? {
                                              ...item,
                                              amountMxn: val,
                                              tenderedMxn:
                                                item.method === 'efectivo'
                                                  ? tenderedFor(val, item.tipMxn)
                                                  : item.tenderedMxn,
                                            }
                                          : item,
                                      ),
                                    );
                                  }}
                                  className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-right font-mono text-xs font-bold"
                                />
                              </div>

                              <div>
                                <label className="block text-[11px] font-bold text-[#48606A]">
                                  Propina voluntaria ($ MXN)
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  aria-label={`Propina pago ${idx + 1}`}
                                  value={line.tipMxn}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setPaymentLines((prev) =>
                                      prev.map((item) =>
                                        item.id === line.id
                                          ? {
                                              ...item,
                                              tipMxn: val,
                                              tenderedMxn: centsToInput(
                                                Math.max(
                                                  pesosToCents(item.tenderedMxn),
                                                  pesosToCents(item.amountMxn) + pesosToCents(val),
                                                ),
                                              ),
                                            }
                                          : item,
                                      ),
                                    );
                                  }}
                                  className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-right font-mono text-xs font-bold"
                                />
                              </div>
                            </div>

                            {line.method === 'efectivo' && (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-xs">
                                <label className="font-semibold text-[#48606A]">
                                  Efectivo recibido del cliente ($ MXN):
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  aria-label={`Efectivo recibido pago ${idx + 1}`}
                                  value={line.tenderedMxn}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setPaymentLines((prev) =>
                                      prev.map((item) =>
                                        item.id === line.id
                                          ? { ...item, tenderedMxn: val }
                                          : item,
                                      ),
                                    );
                                  }}
                                  className="h-9 w-32 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-right font-mono text-xs font-bold"
                                />
                              </div>
                            )}

                            {line.method === 'tarjeta_externa' && (
                              <div className="space-y-1.5 rounded-lg border border-[#B5D1FB] bg-[#F5F9FF] p-2.5 text-xs">
                                <div className="font-bold text-[#134B9A]">
                                  Registro manual de terminal externa (no procesa tarjetas reales)
                                </div>
                                <input
                                  type="text"
                                  required
                                  aria-label={`Referencia terminal externa pago ${idx + 1}`}
                                  value={line.externalReference}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setPaymentLines((prev) =>
                                      prev.map((item) =>
                                        item.id === line.id
                                          ? { ...item, externalReference: val }
                                          : item,
                                      ),
                                    );
                                  }}
                                  placeholder="Folio / autorización de terminal externa (ej. CLIP-9921)"
                                  className="h-9 w-full rounded-lg border border-[#B5D1FB] bg-white px-2.5 text-xs"
                                />
                              </div>
                            )}

                            {line.method === 'transferencia' && (
                              <input
                                type="text"
                                value={line.externalReference}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setPaymentLines((prev) =>
                                    prev.map((item) =>
                                      item.id === line.id
                                        ? { ...item, externalReference: val }
                                        : item,
                                    ),
                                  );
                                }}
                                placeholder="Referencia SPEI (opcional)"
                                className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                              />
                            )}
                          </div>
                        ))}
                      </div>

                      {/* Resumen previo al cobro */}
                      <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs sm:grid-cols-4">
                        <div>
                          <div className="text-[#48606A]">Aplicado a venta</div>
                          <div className="font-mono text-sm font-extrabold text-[#162A32]">
                            {formatMxn(totalDraftAppliedCents)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#48606A]">Propina (aparte)</div>
                          <div className="font-mono text-sm font-extrabold text-[#103D40]">
                            {formatMxn(totalDraftTipsCents)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#48606A]">Cambio efectivo</div>
                          <div className="font-mono text-sm font-extrabold text-[#0B6640]">
                            {formatMxn(totalDraftChangeCents)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#48606A]">Saldo restante</div>
                          <div className="font-mono text-sm font-extrabold text-[#BD400D]">
                            {formatMxn(
                              Math.max(0, selectedOrderBalanceCents - totalDraftAppliedCents),
                            )}
                          </div>
                        </div>
                      </div>

                      {/* El aviso superior queda fuera de vista al llegar a este botón */}
                      {error && (
                        <p className="rounded-lg border border-[#F5B5B5] bg-[#FFF2F2] px-3 py-2 text-xs font-semibold text-[#9B1C1C]">
                          {error}
                        </p>
                      )}
                      <button
                        type="submit"
                        disabled={
                          submitting ||
                          !canOperateCash ||
                          !activeCashSessionId ||
                          (paymentLines.length === 0 && !closesWithoutPayment) ||
                          (discountNeedsPin && !discountPin.trim())
                        }
                        className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#BD400D] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#9F350A] disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                        <span>
                          {closesWithoutPayment
                            ? 'Cerrar cuenta sin cobro'
                            : `Confirmar cobro (${formatMxn(totalDraftAppliedCents)}${
                                totalDraftTipsCents > 0
                                  ? ` + ${formatMxn(totalDraftTipsCents)} propina`
                                  : ''
                              })`}
                        </span>
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* Vista de Ticket y Reembolso */}
              {activeTicket && (
                <div className="space-y-4 rounded-xl border-2 border-[#103D40] bg-white p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[#DFE5E8] pb-3">
                    <div>
                      <div className="text-xs font-bold uppercase text-[#103D40]">
                        Ticket de venta · {activeTicket.organizationName}
                      </div>
                      <h3 className="text-base font-extrabold text-[#162A32]">
                        {activeTicket.folio} · {activeTicket.branchName}
                      </h3>
                      <p className="text-xs text-[#48606A]">
                        {activeTicket.channelLabel}
                        {activeTicket.tableNumber ? ` #${activeTicket.tableNumber}` : ''} ·
                        Mesero: {activeTicket.waiterName}
                      </p>
                    </div>
                    <span className="rounded-full bg-[#E8F7F0] px-3 py-1 text-xs font-bold text-[#0B6640]">
                      {PAYMENT_STATUS_LABELS[activeTicket.paymentStatus]}
                    </span>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    {activeTicket.items.map((item, i) => (
                      <div key={i} className="flex justify-between gap-2">
                        <span>
                          {item.quantity}× {item.name}
                          {item.note ? ` (${item.note})` : ''}
                        </span>
                        <span className="font-mono font-bold">
                          {formatMxn(item.lineTotalCents)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-1 border-t border-dashed border-[#DFE5E8] pt-3 text-xs tabular-nums">
                    <div className="flex justify-between">
                      <span>Subtotal</span>
                      <span>{formatMxn(activeTicket.subtotalCents)}</span>
                    </div>
                    {activeTicket.discountCents > 0 && (
                      <div className="flex justify-between text-[#0B6640]">
                        <span>Descuento</span>
                        <span>-{formatMxn(activeTicket.discountCents)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-extrabold text-[#162A32]">
                      <span>Total Ventas Netas (sin propina)</span>
                      <span>{formatMxn(activeTicket.netSalesTotalCents)}</span>
                    </div>
                    <div className="flex justify-between font-semibold text-[#103D40]">
                      <span>Propina voluntaria (aparte)</span>
                      <span>{formatMxn(activeTicket.tipsTotalCents)}</span>
                    </div>
                    <div className="flex justify-between font-semibold text-[#0B6640]">
                      <span>Cambio entregado</span>
                      <span>{formatMxn(activeTicket.changeTotalCents)}</span>
                    </div>
                  </div>

                  {activeTicket.payments.length > 0 && (
                    <div className="space-y-1 rounded-lg bg-[#F6F7F9] p-3 text-xs">
                      <div className="font-bold text-[#48606A]">Pagos registrados</div>
                      {activeTicket.payments.map((p) => (
                        <div key={p.id} className="flex flex-wrap justify-between gap-2">
                          <span>
                            {PAYMENT_METHOD_LABELS[p.method]}
                            {p.externalReference ? ` · Ref: ${p.externalReference}` : ''}
                            {p.tipCents > 0 ? ` · Propina: ${formatMxn(p.tipCents)}` : ''}
                          </span>
                          <span className="font-mono font-bold">
                            {formatMxn(p.amountAppliedCents)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {activeTicket.refunds.length > 0 && (
                    <div className="space-y-1 rounded-lg border border-[#F5B5B5] bg-[#FFF2F2] p-3 text-xs text-[#9B1C1C]">
                      <div className="font-bold">Reembolsos emitidos</div>
                      {activeTicket.refunds.map((r) => (
                        <div key={r.id} className="flex justify-between gap-2">
                          <span>
                            {PAYMENT_METHOD_LABELS[r.method]} — {r.reason} ({r.authorizedBy})
                          </span>
                          <span className="font-mono font-bold">
                            -{formatMxn(r.amountCents)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Reembolso autorizado */}
                  {activeTicket.paidAppliedCents - activeTicket.refundedCents > 0 &&
                    canOperateCash &&
                    openSessions.length > 0 && (
                      <form
                        onSubmit={(e) => void handleRefundOrder(e)}
                        className="space-y-2 rounded-xl border border-[#F5B5B5] bg-[#FFF8F8] p-3.5"
                      >
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#9B1C1C]">
                          <RotateCcw className="h-4 w-4" aria-hidden="true" />
                          <span>Emitir reembolso autorizado</span>
                        </div>
                        {error && (
                          <p className="rounded-lg border border-[#F5B5B5] bg-[#FFF2F2] px-3 py-2 text-xs font-semibold text-[#9B1C1C]">
                            {error}
                          </p>
                        )}
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <select
                            value={refundMethod}
                            onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}
                            className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-semibold"
                          >
                            <option value="efectivo">Efectivo</option>
                            <option value="tarjeta_externa">Tarjeta externa (manual)</option>
                            <option value="transferencia">Transferencia</option>
                          </select>
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            required
                            value={refundAmountMxn}
                            onChange={(e) => setRefundAmountMxn(e.target.value)}
                            placeholder="Monto ($ MXN)"
                            className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                          />
                          {!isAdmin && (
                            <input
                              type="password"
                              value={refundPin}
                              onChange={(e) => setRefundPin(e.target.value)}
                              placeholder="PIN de gerente"
                              aria-label="PIN de autorización del gerente"
                              required
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              maxLength={6}
                              className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                            />
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <input
                            type="text"
                            required
                            value={refundReason}
                            onChange={(e) => setRefundReason(e.target.value)}
                            placeholder="Motivo obligatorio del reembolso..."
                            className="h-9 flex-1 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                          />
                          <button
                            type="submit"
                            disabled={submitting}
                            className="h-9 rounded-lg bg-[#9B1C1C] px-3.5 text-xs font-bold text-white"
                          >
                            Confirmar reembolso
                          </button>
                        </div>
                      </form>
                    )}
                </div>
              )}
            </section>
          </div>
        ) : activeTab === 'sesiones' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Apertura de caja (soporta múltiples cajas simultáneas) */}
            <section className="space-y-4 lg:col-span-5">
              <form
                onSubmit={(e) => void handleOpenSession(e)}
                className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5"
              >
                <h2 className="text-base font-extrabold text-[#162A32]">
                  Abrir turno de caja
                </h2>
                <p className="text-xs text-[#48606A]">
                  Puedes mantener abiertas y cerrar simultáneamente cajas distintas de la
                  sucursal (ej. Caja Principal Salón y Caja Terraza).
                </p>
                <div>
                  <label className="block text-xs font-bold text-[#48606A]">
                    Caja física
                  </label>
                  <select
                    value={openRegisterId}
                    onChange={(e) => setOpenRegisterId(e.target.value)}
                    aria-label="Seleccionar caja física"
                    className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-sm font-semibold"
                  >
                    {registers.map((reg) => {
                      const alreadyOpen = openSessions.some((s) => s.registerId === reg.id);
                      return (
                        <option key={reg.id} value={reg.id} disabled={alreadyOpen}>
                          {reg.name} {alreadyOpen ? '(Ya abierta)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="opening-float-input"
                    className="block text-xs font-bold text-[#48606A]"
                  >
                    Fondo inicial en efectivo ($ MXN)
                  </label>
                  <input
                    id="opening-float-input"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={openingFloatMxn}
                    onChange={(e) => setOpeningFloatMxn(e.target.value)}
                    className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] bg-white px-3 font-mono text-sm font-bold"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting || !canOperateCash || !openRegisterId}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#BD400D] px-4 text-sm font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
                >
                  <Wallet className="h-4 w-4" aria-hidden="true" />
                  <span>Abrir caja</span>
                </button>
              </form>

              {/* Movimientos de caja (Ingreso / Retiro / Gasto de caja) */}
              {openSessions.length > 0 && (
                <form
                  onSubmit={(e) => void handleAddMovement(e)}
                  className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5"
                >
                  <h2 className="text-base font-extrabold text-[#162A32]">
                    Registrar movimiento de efectivo
                  </h2>
                  <div>
                    <label className="block text-xs font-bold text-[#48606A]">
                      Caja abierta
                    </label>
                    <select
                      value={movSessionId}
                      onChange={(e) => setMovSessionId(e.target.value)}
                      className="mt-1 h-10 w-full rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs font-bold"
                    >
                      {openSessions.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.registerName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-bold text-[#48606A]">Tipo</label>
                      <select
                        value={movType}
                        onChange={(e) => setMovType(e.target.value as CashMovementType)}
                        aria-label="Tipo de movimiento"
                        className="mt-1 h-10 w-full rounded-xl border border-[#DFE5E8] bg-white px-2.5 text-xs font-semibold"
                      >
                        <option value="ingreso">Ingreso</option>
                        <option value="retiro">Retiro</option>
                        <option value="gasto_caja">Gasto de caja</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#48606A]">
                        Monto ($ MXN)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        aria-label="Monto movimiento caja"
                        value={movAmountMxn}
                        onChange={(e) => setMovAmountMxn(e.target.value)}
                        placeholder="50.00"
                        className="mt-1 h-10 w-full rounded-xl border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs font-bold"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#48606A]">
                      Motivo obligatorio
                    </label>
                    <input
                      type="text"
                      required
                      aria-label="Motivo movimiento caja"
                      value={movReason}
                      onChange={(e) => setMovReason(e.target.value)}
                      placeholder="Ej. Pago hielo de emergencia / Fondo extra"
                      className="mt-1 h-10 w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || !canOperateCash}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#103D40] px-4 text-xs font-bold text-white hover:bg-[#0B2D30]"
                  >
                    {movType === 'ingreso' ? (
                      <ArrowUpCircle className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <ArrowDownCircle className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>Registrar {CASH_MOVEMENT_LABELS[movType].toLowerCase()}</span>
                  </button>
                </form>
              )}
            </section>

            {/* Cajas abiertas y Arqueo Ciego */}
            <section className="space-y-4 lg:col-span-7">
              {openSessions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
                  Aún no hay cajas abiertas. Abre una caja en el panel izquierdo para iniciar
                  operaciones.
                </div>
              ) : (
                openSessions.map((s) => (
                  <div
                    key={s.id}
                    className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-extrabold text-[#162A32]">
                          {s.registerName}
                        </h3>
                        <p className="text-xs text-[#48606A]">
                          Abierta por {s.openedBy} · Fondo inicial:{' '}
                          <strong>{formatMxn(s.openingFloatCents)}</strong>
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF2FF] px-3 py-1 text-[11px] font-bold text-[#134B9A]">
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Arqueo ciego activo</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#F6F7F9] p-3 text-xs sm:grid-cols-4">
                      <div>
                        <div className="text-[#48606A]">Ventas netas</div>
                        <div className="font-mono text-sm font-extrabold text-[#162A32]">
                          {formatMxn(s.totals.netSalesCents)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#48606A]">Propinas (aparte)</div>
                        <div className="font-mono text-sm font-extrabold text-[#103D40]">
                          {formatMxn(s.totals.tipsCents)}
                        </div>
                        {s.totals.cashTipsCents > 0 && (
                          <div className="text-[11px] text-[#48606A]">
                            En efectivo, dentro del cajón: {formatMxn(s.totals.cashTipsCents)}
                          </div>
                        )}
                      </div>
                      <div>
                        <div className="text-[#48606A]">Tarjeta externa</div>
                        <div className="font-mono text-sm font-extrabold text-[#134B9A]">
                          {formatMxn(s.totals.externalCardPaymentsCents)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#48606A]">Efectivo esperado</div>
                        <div className="font-mono text-sm font-bold text-[#48606A]">
                          Oculto hasta cierre
                        </div>
                      </div>
                    </div>

                    {s.totals.cashTipsCents > 0 && (
                      <p className="text-xs text-[#48606A]">
                        El arqueo cuenta las propinas en efectivo. Si ya las entregaste al personal,
                        regístralas como retiro antes de cerrar.
                      </p>
                    )}

                    {s.movements.length > 0 && (
                      <div className="space-y-1 rounded-lg border border-[#DFE5E8] p-3 text-xs">
                        <div className="font-bold text-[#48606A]">
                          Movimientos del turno ({s.movements.length})
                        </div>
                        {s.movements.map((m) => (
                          <div key={m.id} className="flex justify-between gap-2">
                            <span>
                              {CASH_MOVEMENT_LABELS[m.type]}: {m.reason}
                            </span>
                            <span
                              className={`font-mono font-bold ${
                                m.type === 'ingreso' ? 'text-[#0B6640]' : 'text-[#9B1C1C]'
                              }`}
                            >
                              {m.type === 'ingreso' ? '+' : '-'}
                              {formatMxn(m.amountCents)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {closingSessionId === s.id ? (
                      <form
                        onSubmit={(e) => void handleCloseBlind(e)}
                        className="space-y-2.5 rounded-xl border-2 border-[#BD400D] bg-[#FFF8F5] p-4"
                      >
                        <div className="flex items-center gap-2 text-xs font-bold text-[#BD400D]">
                          <Lock className="h-4 w-4" aria-hidden="true" />
                          <span>
                            Arqueo ciego · Cuenta el efectivo físico sin ver el esperado
                          </span>
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div>
                            <label className="block text-xs font-bold text-[#162A32]">
                              Efectivo contado físicamente ($ MXN)
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              required
                              aria-label="Efectivo contado físicamente"
                              value={declaredCashMxn}
                              onChange={(e) => setDeclaredCashMxn(e.target.value)}
                              placeholder="1140.00"
                              className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-sm font-bold"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-[#162A32]">
                              Nota de cierre (opcional)
                            </label>
                            <input
                              type="text"
                              value={closeNote}
                              onChange={(e) => setCloseNote(e.target.value)}
                              placeholder="Ej. Turno vespertino"
                              className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                            />
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="submit"
                            disabled={submitting || !canOperateCash}
                            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-4 text-xs font-bold text-white"
                          >
                            Confirmar cierre ciego
                          </button>
                          <button
                            type="button"
                            onClick={() => setClosingSessionId(null)}
                            className="inline-flex min-h-[42px] items-center rounded-xl border border-[#DFE5E8] bg-white px-4 text-xs font-bold text-[#162A32]"
                          >
                            Cancelar
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setClosingSessionId(s.id);
                          setDeclaredCashMxn('');
                          setCloseNote('');
                        }}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BD400D] px-4 text-xs font-bold text-white hover:bg-[#9F350A]"
                      >
                        <Lock className="h-4 w-4" aria-hidden="true" />
                        <span>Realizar arqueo ciego y cerrar caja</span>
                      </button>
                    )}
                  </div>
                ))
              )}
            </section>
          </div>
        ) : (
          /* HISTORIAL DE CORTES Y AJUSTES AUDITADOS */
          <div className="space-y-4">
            {closedSessions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
                Todavía no hay cortes de caja cerrados en esta sucursal.
              </div>
            ) : (
              closedSessions.map((s) => {
                const diff = s.differenceCents ?? 0;
                return (
                  <div
                    key={s.id}
                    className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#DFE5E8] pb-3">
                      <div>
                        <h3 className="text-base font-extrabold text-[#162A32]">
                          {s.registerName} · Cierre confirmado
                        </h3>
                        <p className="text-xs text-[#48606A]">
                          Abrió: {s.openedBy} · Cerró: {s.closedBy}
                          {s.closeNote ? ` · Nota: ${s.closeNote}` : ''}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-3 py-1 font-mono text-xs font-extrabold ${
                          diff === 0
                            ? 'bg-[#E8F7F0] text-[#0B6640]'
                            : diff < 0
                              ? 'bg-[#FFF2F2] text-[#9B1C1C]'
                              : 'bg-[#EAF2FF] text-[#134B9A]'
                        }`}
                      >
                        Diferencia: {diff >= 0 ? '+' : '-'}
                        {formatMxn(Math.abs(diff))}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
                      <div className="rounded-lg bg-[#F6F7F9] p-2.5">
                        <div className="text-[#48606A]">Esperado físico</div>
                        <div className="font-mono text-sm font-extrabold">
                          {formatMxn(s.expectedCashCents ?? 0)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#F6F7F9] p-2.5">
                        <div className="text-[#48606A]">Declarado</div>
                        <div className="font-mono text-sm font-extrabold">
                          {formatMxn(s.declaredCashCents ?? 0)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#F6F7F9] p-2.5">
                        <div className="text-[#48606A]">Ventas netas</div>
                        <div className="font-mono text-sm font-extrabold text-[#103D40]">
                          {formatMxn(s.totals.netSalesCents)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#F6F7F9] p-2.5">
                        <div className="text-[#48606A]">Propinas (aparte)</div>
                        <div className="font-mono text-sm font-extrabold">
                          {formatMxn(s.totals.tipsCents)}
                        </div>
                        {s.totals.cashTipsCents > 0 && (
                          <div className="text-[11px] text-[#48606A]">
                            En efectivo: {formatMxn(s.totals.cashTipsCents)}
                          </div>
                        )}
                      </div>
                      <div className="rounded-lg bg-[#F6F7F9] p-2.5">
                        <div className="text-[#48606A]">Tarjeta externa</div>
                        <div className="font-mono text-sm font-extrabold text-[#134B9A]">
                          {formatMxn(s.totals.externalCardPaymentsCents)}
                        </div>
                      </div>
                    </div>

                    {s.postCloseAdjustments.length > 0 && (
                      <div className="space-y-1 rounded-lg border border-[#B5D1FB] bg-[#F5F9FF] p-3 text-xs">
                        <div className="font-bold text-[#134B9A]">
                          Movimientos auditados post-cierre ({s.postCloseAdjustments.length})
                        </div>
                        {s.postCloseAdjustments.map((adj) => (
                          <div key={adj.id} className="flex justify-between gap-2">
                            <span>
                              {adj.reason} · Autorizó: {adj.authorizedBy}
                            </span>
                            <span className="font-mono font-bold">
                              {adj.deltaCents >= 0 ? '+' : '-'}
                              {formatMxn(Math.abs(adj.deltaCents))}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {isAdmin &&
                      (adjSessionId === s.id ? (
                        <form
                          onSubmit={(e) => void handlePostCloseAdjustment(e)}
                          className="flex flex-wrap gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3"
                        >
                          <input
                            type="number"
                            step="0.01"
                            required
                            value={adjDeltaMxn}
                            onChange={(e) => setAdjDeltaMxn(e.target.value)}
                            placeholder="Ajuste (+/- $ MXN)"
                            className="h-9 w-40 rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs font-bold"
                          />
                          <input
                            type="text"
                            required
                            value={adjReason}
                            onChange={(e) => setAdjReason(e.target.value)}
                            placeholder="Motivo obligatorio del ajuste auditado..."
                            className="h-9 flex-1 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                          />
                          <button
                            type="submit"
                            disabled={submitting}
                            className="h-9 rounded-lg bg-[#103D40] px-3.5 text-xs font-bold text-white"
                          >
                            Guardar ajuste
                          </button>
                          <button
                            type="button"
                            onClick={() => setAdjSessionId(null)}
                            className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs font-bold"
                          >
                            Cancelar
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setAdjSessionId(s.id);
                            setAdjDeltaMxn('');
                            setAdjReason('');
                          }}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs font-bold text-[#162A32] hover:bg-white"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Registrar movimiento auditado post-cierre</span>
                        </button>
                      ))}
                  </div>
                );
              })
            )}
          </div>
        )}
      </main>
    </div>
  );
}
