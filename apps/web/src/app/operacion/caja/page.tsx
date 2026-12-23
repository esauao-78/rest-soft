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
  Receipt,
  RefreshCw,
  Wallet,
} from 'lucide-react';
import {
  CASH_MOVEMENT_LABELS,
  ORDER_CHANNEL_LABELS,
  calculatePersistedOrderDiscountCents,
  calculatePersistedOrderTotalCents,
  formatMxn,
  isOrderSettled,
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
  type PersistedOrder,
  type SaleTicketView,
  type SessionContext,
} from '@mesa-norte/contracts';
import { CheckoutPanel, type CheckoutSubmit } from '@/components/cash/CheckoutPanel';
import { TicketPanel, type RefundSubmit } from '@/components/cash/TicketPanel';
import { apiClient, ApiClientError, getStoredBranchId } from '@/lib/api-client';
import { pesosToCents } from '@/lib/checkout';

type CashTab = 'cobros' | 'sesiones' | 'historial';

interface LastSale {
  orderId: string;
  settled: boolean;
  changeCents: number;
  balanceDueCents: number;
  pointsEarned: number;
}

/** En caja abierta el servidor oculta a quien cobra las cifras que delatan el efectivo esperado */
const liveAmount = (cents: number | null) =>
  cents === null ? 'Oculto hasta cierre' : formatMxn(cents);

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
  const [accountFilter, setAccountFilter] = useState<'abiertas' | 'cobradas'>('abiertas');
  const [accountSearch, setAccountSearch] = useState('');
  /** En pantallas chicas se ve la lista o la cuenta, no ambas */
  const [showAccount, setShowAccount] = useState(false);
  const [lastSale, setLastSale] = useState<LastSale | null>(null);
  const [billRequestedTableIds, setBillRequestedTableIds] = useState<string[]>([]);
  const [branchPromotions, setBranchPromotions] = useState<DemoPromotion[]>([]);
  const [branchProducts, setBranchProducts] = useState<CatalogProduct[]>([]);

  // Ticket y reembolso
  const [activeTicket, setActiveTicket] = useState<SaleTicketView | null>(null);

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
    if (floorRes?.floor) {
      setBillRequestedTableIds(
        floorRes.floor.tables.filter((t) => t.status === 'cuenta_solicitada').map((t) => t.id),
      );
    }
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
        : null,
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

  const canOperateCash = sessionHasAction(session, 'caja.cobrar');
  const canViewCash = canOperateCash || sessionHasAction(session, 'finanzas.ver');

  const openAccounts = useMemo(() => {
    const wantsBill = (o: PersistedOrder) =>
      !!o.tableId && billRequestedTableIds.includes(o.tableId);
    return orders
      .filter(
        (o) =>
          !isOrderSettled(o) &&
          o.elaborationStatus !== 'cancelado' &&
          o.items.some((i) => i.elaborationStatus !== 'cancelado'),
      )
      .sort((a, b) => Number(wantsBill(b)) - Number(wantsBill(a)));
  }, [orders, billRequestedTableIds]);
  const settledAccounts = useMemo(
    () =>
      orders
        .filter((o) => isOrderSettled(o))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [orders],
  );
  const visibleAccounts = useMemo(() => {
    const list = accountFilter === 'abiertas' ? openAccounts : settledAccounts;
    const query = accountSearch.trim().toLowerCase();
    if (!query) return list;
    return list.filter((o) =>
      `${ORDER_CHANNEL_LABELS[o.channel]} ${o.tableNumber ?? ''} ${o.folio} ${o.waiterName} ${o.customer?.name ?? ''}`
        .toLowerCase()
        .includes(query),
    );
  }, [accountFilter, accountSearch, openAccounts, settledAccounts]);

  const selectAccount = (orderId: string | null) => {
    setSelectedOrderId(orderId);
    setActiveTicket(null);
    setLastSale(null);
    setError(null);
    setNotice(null);
    setShowAccount(orderId !== null);
    window.scrollTo({ top: 0 });
  };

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

  const handlePayOrder = async (input: CheckoutSubmit) => {
    if (!branchId || !selectedOrder || !activeCashSessionId) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await apiClient.payOrder(
        branchId,
        selectedOrder.id,
        {
          cashSessionId: activeCashSessionId,
          expectedBalanceCents: getOrderBalanceCents(selectedOrder),
          customerId: input.customerId,
          discountCents:
            input.extraDiscountCents > 0
              ? calculatePersistedOrderDiscountCents(selectedOrder) + input.extraDiscountCents
              : undefined,
          managerPin: input.managerPin,
          payments: input.payments,
        },
        // Misma clave mientras la cuenta no cambie: reintentar no cobra dos veces
        `pay-${selectedOrder.id}-v${selectedOrder.version}`,
      );
      setActiveTicket(res.ticket);
      setLastSale({
        orderId: selectedOrder.id,
        settled: res.balanceDueCents === 0,
        changeCents: res.changeTotalCents,
        balanceDueCents: res.balanceDueCents,
        pointsEarned: res.pointsEarned ?? 0,
      });
      window.scrollTo({ top: 0 });
      await loadAll(branchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el cobro.');
      if (err instanceof ApiClientError && err.status === 409) {
        await loadAll(branchId).catch(() => undefined);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenTicket = useCallback(
    async (orderId: string) => {
      if (!branchId) return;
      try {
        const res = await apiClient.getOrderTicket(branchId, orderId);
        setActiveTicket(res.ticket);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo cargar el ticket.');
      }
    },
    [branchId],
  );

  // Una cuenta ya cobrada se abre directo en su ticket
  const settledOrderId = selectedOrder && isOrderSettled(selectedOrder) ? selectedOrder.id : null;
  useEffect(() => {
    if (settledOrderId) void handleOpenTicket(settledOrderId);
  }, [settledOrderId, handleOpenTicket]);

  const handleRefundOrder = async (input: RefundSubmit) => {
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
          ...input,
        },
        `ref-${activeTicket.orderId}-v${refundVersion}`,
      );
      setActiveTicket(res.ticket);
      setLastSale(null);
      await loadAll(branchId);
      setNotice(
        `Reembolso de ${formatMxn(res.refund.amountCents)} registrado en ${activeTicket.folio}.${
          res.pointsReversed > 0 ? ` Se restaron ${res.pointsReversed} puntos al cliente.` : ''
        }`,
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
              Caja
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
              ? openSessions.length === 1
                ? 'Caja abierta'
                : `${openSessions.length} cajas abiertas`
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
        {error && !(activeTab === 'cobros' && selectedOrder) && (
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
          className="flex gap-1 rounded-xl border border-[#DFE5E8] bg-white p-1.5 sm:gap-2 [&[hidden]]:hidden"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'cobros'}
            onClick={() => setActiveTab('cobros')}
            className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-2 py-2 text-sm font-semibold sm:flex-none sm:px-4 ${
              activeTab === 'cobros'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <CreditCard className="hidden h-4 w-4 sm:block" aria-hidden="true" />
            <span>Cobrar</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'sesiones'}
            onClick={() => setActiveTab('sesiones')}
            className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-2 py-2 text-sm font-semibold sm:flex-none sm:px-4 ${
              activeTab === 'sesiones'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Wallet className="hidden h-4 w-4 sm:block" aria-hidden="true" />
            <span>Turno de caja</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'historial'}
            onClick={() => setActiveTab('historial')}
            className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-2 py-2 text-sm font-semibold sm:flex-none sm:px-4 ${
              activeTab === 'historial'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <History className="hidden h-4 w-4 sm:block" aria-hidden="true" />
            <span>Cortes</span>
          </button>
        </div>

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando módulo de caja y ventas...
          </div>
        ) : session && !canViewCash ? null : activeTab === 'cobros' ? (
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
            {/* Lista de cuentas */}
            <section
              aria-label="Cuentas"
              className={`space-y-3 lg:col-span-4 lg:block ${showAccount ? 'hidden' : ''}`}
            >
              {openSessions.length > 1 && (
                <label className="block text-sm font-semibold text-[#162A32]">
                  Cobrar en
                  <select
                    value={activeCashSessionId}
                    onChange={(e) => setActiveCashSessionId(e.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-[#C3CDD2] bg-white px-3 text-sm font-normal"
                  >
                    {openSessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.registerName}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="flex gap-2">
                {(
                  [
                    ['abiertas', 'Por cobrar', openAccounts.length],
                    ['cobradas', 'Cobradas', settledAccounts.length],
                  ] as const
                ).map(([key, label, count]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={accountFilter === key}
                    onClick={() => setAccountFilter(key)}
                    className={`min-h-[44px] flex-1 rounded-lg border text-sm font-semibold tabular-nums ${
                      accountFilter === key
                        ? 'border-[#103D40] bg-[#103D40] text-white'
                        : 'border-[#C3CDD2] bg-white text-[#162A32]'
                    }`}
                  >
                    {label} ({count})
                  </button>
                ))}
              </div>
              <input
                type="search"
                aria-label="Buscar cuenta"
                placeholder="Buscar mesa, folio o cliente"
                value={accountSearch}
                onChange={(e) => setAccountSearch(e.target.value)}
                className="h-11 w-full rounded-lg border border-[#C3CDD2] bg-white px-3 text-sm"
              />

              {visibleAccounts.length === 0 && (
                <p className="py-8 text-center text-sm text-[#48606A]">
                  {accountSearch.trim()
                    ? 'Ninguna cuenta coincide con la búsqueda.'
                    : accountFilter === 'abiertas'
                      ? 'No hay cuentas por cobrar.'
                      : 'Todavía no hay cuentas cobradas.'}
                </p>
              )}
              <ul className="space-y-2">
                {visibleAccounts.map((order) => {
                  const settled = isOrderSettled(order);
                  const wantsBill =
                    !settled && !!order.tableId && billRequestedTableIds.includes(order.tableId);
                  const status = wantsBill
                    ? 'Pidió la cuenta'
                    : order.paymentStatus === 'parcial'
                      ? 'Pago parcial'
                      : order.paymentStatus === 'reembolsado'
                        ? 'Reembolsado'
                        : null;
                  return (
                    <li key={order.id}>
                      <button
                        type="button"
                        aria-current={order.id === selectedOrderId}
                        onClick={() => selectAccount(order.id)}
                        className={`flex min-h-[64px] w-full items-center justify-between gap-3 rounded-xl border bg-white px-4 py-3 text-left ${
                          order.id === selectedOrderId
                            ? 'border-[#103D40] ring-1 ring-[#103D40]'
                            : 'border-[#DFE5E8] hover:border-[#103D40]'
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block text-base font-bold text-[#162A32]">
                            {ORDER_CHANNEL_LABELS[order.channel]}
                            {order.tableNumber ? ` ${order.tableNumber}` : ''}
                          </span>
                          <span className="block truncate text-sm text-[#48606A]">
                            {order.folio} · {order.customer?.name ?? order.waiterName}
                          </span>
                          {status && (
                            <span className="block text-sm font-semibold text-[#8C4300]">
                              {status}
                            </span>
                          )}
                        </span>
                        <span className="text-lg font-bold tabular-nums text-[#162A32]">
                          {formatMxn(
                            settled
                              ? calculatePersistedOrderTotalCents(order)
                              : getOrderBalanceCents(order),
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Cuenta seleccionada */}
            <section
              aria-label="Cuenta seleccionada"
              className={`space-y-4 lg:col-span-8 lg:block ${showAccount ? '' : 'hidden'}`}
            >
              <button
                type="button"
                onClick={() => selectAccount(null)}
                className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-[#103D40] lg:hidden"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Todas las cuentas
              </button>

              {openSessions.length === 0 && canOperateCash && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F5C26B] bg-[#FFFBEB] p-4 text-sm text-[#8C4300]">
                  <span>Abre un turno de caja para empezar a cobrar.</span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('sesiones')}
                    className="min-h-[44px] rounded-lg bg-[#BD400D] px-4 text-sm font-bold text-white"
                  >
                    Abrir caja
                  </button>
                </div>
              )}

              {selectedOrder && lastSale?.orderId === selectedOrder.id && (
                <div
                  role="status"
                  className="rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-5 text-[#0B6640]"
                >
                  <div className="flex items-center gap-2 text-base font-bold">
                    <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                    {lastSale.settled ? 'Cuenta pagada' : 'Pago registrado'}
                  </div>
                  {lastSale.changeCents > 0 && (
                    <p className="mt-2">
                      Entrega de cambio{' '}
                      <strong className="block text-4xl font-bold tabular-nums">
                        {formatMxn(lastSale.changeCents)}
                      </strong>
                    </p>
                  )}
                  {!lastSale.settled && (
                    <p className="mt-2 text-sm">
                      Faltan {formatMxn(lastSale.balanceDueCents)}. Cobra el resto aquí abajo.
                    </p>
                  )}
                  {lastSale.pointsEarned > 0 && (
                    <p className="mt-2 text-sm">El cliente ganó {lastSale.pointsEarned} puntos.</p>
                  )}
                  {lastSale.settled && (
                    <button
                      type="button"
                      onClick={() => {
                        setAccountFilter('abiertas');
                        setAccountSearch('');
                        selectAccount(null);
                      }}
                      className="mt-4 min-h-[48px] rounded-lg bg-[#103D40] px-5 text-sm font-bold text-white"
                    >
                      Cobrar otra cuenta
                    </button>
                  )}
                </div>
              )}

              {!selectedOrder ? (
                <div className="hidden rounded-xl border border-dashed border-[#C3CDD2] p-12 text-center text-sm text-[#48606A] lg:block">
                  Elige una cuenta de la lista.
                </div>
              ) : settledOrderId ? (
                activeTicket?.orderId !== settledOrderId && (
                  <p className="p-6 text-center text-sm text-[#48606A]">
                    {error ?? 'Cargando ticket…'}
                  </p>
                )
              ) : (
                <CheckoutPanel
                  key={`${selectedOrder.id}-${selectedOrder.version}-${selectedOrder.updatedAt}-${getOrderBalanceCents(selectedOrder)}`}
                  order={selectedOrder}
                  balanceCents={getOrderBalanceCents(selectedOrder)}
                  promotions={branchPromotions}
                  products={branchProducts}
                  customers={customers}
                  loyaltyConfig={loyaltyConfig}
                  canDiscount={sessionHasAction(session, 'descuentos.aplicar')}
                  disabledReason={
                    !canOperateCash
                      ? 'Tu perfil no puede cobrar.'
                      : !activeCashSessionId
                        ? 'Abre un turno de caja para cobrar.'
                        : null
                  }
                  submitting={submitting}
                  error={error}
                  onSubmit={(input) => void handlePayOrder(input)}
                  onOpenTicket={() => void handleOpenTicket(selectedOrder.id)}
                />
              )}

              {activeTicket && activeTicket.orderId === selectedOrderId && (
                <TicketPanel
                  key={`${activeTicket.orderId}-${activeTicket.refundedCents}-${activeTicket.paidAppliedCents}`}
                  ticket={activeTicket}
                  canRefund={canOperateCash && openSessions.length > 0}
                  needsPin={!isAdmin}
                  submitting={submitting}
                  error={error}
                  onRefund={(input) => void handleRefundOrder(input)}
                />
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
                          {liveAmount(s.totals.netSalesCents)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#48606A]">Propinas (aparte)</div>
                        <div className="font-mono text-sm font-extrabold text-[#103D40]">
                          {liveAmount(s.totals.tipsCents)}
                        </div>
                        {!!s.totals.cashTipsCents && (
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

                    {s.totals.cashTipsCents !== 0 && (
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
                          {formatMxn(s.totals.netSalesCents ?? 0)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#F6F7F9] p-2.5">
                        <div className="text-[#48606A]">Propinas (aparte)</div>
                        <div className="font-mono text-sm font-extrabold">
                          {formatMxn(s.totals.tipsCents ?? 0)}
                        </div>
                        {!!s.totals.cashTipsCents && (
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
