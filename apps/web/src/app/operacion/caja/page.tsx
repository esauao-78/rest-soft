'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  Ban,
  CheckCircle2,
  History,
  Lock,
  Printer,
  Receipt,
  RefreshCw,
} from 'lucide-react';
import {
  ORDER_CHANNEL_LABELS,
  calculatePersistedOrderDiscountCents,
  calculatePersistedOrderTotalCents,
  formatMxn,
  isOpenAccount,
  isOrderSettled,
  sessionHasAction,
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
  type SalesHistoryResponse,
  type SessionContext,
} from '@mesa-norte/contracts';
import { CheckoutPanel, type CheckoutSubmit } from '@/components/cash/CheckoutPanel';
import { TicketPanel, type RefundSubmit } from '@/components/cash/TicketPanel';
import { apiClient, ApiClientError, getStoredBranchId } from '@/lib/api-client';
import { printBill, printTicket } from '@/lib/print-order';
import { getPrintSettings } from '@/lib/print-settings';
import { suiteApi } from '@/lib/suite-api';
import { dayLabel, isPastDay, todayIso } from '@/lib/suite';
import { CloseCashDialog, MovementDialog, OpenCashDialog } from '@/components/cash/CashDialogs';
import { CancelOrderDialog } from '@/components/orders/CancelOrderDialog';
import { BUTTON, HEADER_LINK } from '@/components/suite/kit';

interface LastSale {
  orderId: string;
  settled: boolean;
  changeCents: number;
  balanceDueCents: number;
  pointsEarned: number;
}

export default function CajaVentasPage() {
  const [session, setSession] = useState<SessionContext | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchLabel, setBranchLabel] = useState('');

  const [registers, setRegisters] = useState<CashRegisterConfig[]>([]);
  const [openSessions, setOpenSessions] = useState<CashSessionView[]>([]);
  const [payments, setPayments] = useState<OrderPaymentEntry[]>([]);
  const [history, setHistory] = useState<SalesHistoryResponse | null>(null);
  const [refunds, setRefunds] = useState<OrderRefundEntry[]>([]);
  const [orders, setOrders] = useState<PersistedOrder[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [loyaltyConfig, setLoyaltyConfig] = useState<LoyaltyProgramConfig | null>(null);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  const [dialog, setDialog] = useState<'open' | 'movement' | 'close' | 'cancel' | null>(null);


  const loadAll = useCallback(async (targetBranchId: string) => {
    const [cashRes, ordersRes, crmRes, floorRes, catalogRes, historyRes] = await Promise.all([
      apiClient.getCashState(targetBranchId),
      apiClient.listOrders(targetBranchId),
      apiClient.getBranchCrm(targetBranchId).catch(() => null),
      apiClient.getBranchFloor(targetBranchId).catch(() => null),
      apiClient.getBranchCatalog(targetBranchId).catch(() => null),
      // Motivos de descuento, cuentas y categorías de gasto
      suiteApi.salesHistory(targetBranchId, todayIso(), todayIso()).catch(() => null),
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
    if (historyRes) setHistory(historyRes);
    setRegisters(cashRes.registers);
    setOpenSessions(cashRes.openSessions);
    setPayments(cashRes.payments);
    setRefunds(cashRes.refunds);
    setOrders(ordersRes.orders);
    if (crmRes) {
      setCustomers(crmRes.customers);
      setLoyaltyConfig(crmRes.loyaltyConfig);
    }

    setActiveCashSessionId((prev) =>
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
      .filter(isOpenAccount)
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
    const found = list.filter((o) =>
      `${ORDER_CHANNEL_LABELS[o.channel]} ${o.tableNumber ?? ''} ${o.folio} ${o.waiterName} ${o.customer?.name ?? ''}`
        .toLowerCase()
        .includes(query),
    );
    const past = found.filter((o) => isPastDay(o.createdAt));
    return [...found.filter((o) => !past.includes(o)), ...past];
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
          couponCode: input.couponCode,
          couponLineId: input.couponLineId,
          discountCents:
            input.extraDiscountCents > 0 && !input.couponCode
              ? calculatePersistedOrderDiscountCents(selectedOrder) + input.extraDiscountCents
              : undefined,
          discountReason: input.extraDiscountCents > 0 ? input.discountReason : undefined,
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
      if (res.balanceDueCents === 0 && getPrintSettings().autoTicket) printTicket(res.ticket);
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

  const activeSession = openSessions.find((s) => s.id === activeCashSessionId) ?? null;
  const onCashDone = async (message: string) => {
    setError(null);
    if (branchId) await loadAll(branchId);
    setNotice(message);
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
          {canOperateCash && openSessions.length > 0 && (
            <>
              <button type="button" onClick={() => setDialog('movement')} className={HEADER_LINK}>
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                Movimiento
              </button>
              <button type="button" onClick={() => setDialog('close')} className={HEADER_LINK}>
                <Lock className="h-4 w-4" aria-hidden="true" />
                Cerrar caja
              </button>
            </>
          )}
          {canViewCash && (
            <Link href="/ventas" className={HEADER_LINK}>
              <History className="h-4 w-4" aria-hidden="true" />
              Ventas
            </Link>
          )}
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
        {error && !selectedOrder && (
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

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando caja…
          </div>
        ) : session && !canViewCash ? null : (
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
                {visibleAccounts.map((order, index) => {
                  const past = isPastDay(order.createdAt);
                  const firstPast =
                    past && (index === 0 || !isPastDay(visibleAccounts[index - 1]!.createdAt));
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
                      {firstPast && (
                        <h2 className="pb-2 pt-3 text-sm font-bold text-[#8C4300]">
                          De días anteriores
                        </h2>
                      )}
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
                            {past && `${dayLabel(todayIso(new Date(order.createdAt)))} · `}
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
                    onClick={() => setDialog('open')}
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
                  discountReasons={history?.discountReasons.filter((d) => d.active) ?? []}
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

              {selectedOrder && isOpenAccount(selectedOrder) && (
                <button
                  type="button"
                  onClick={() => printBill(selectedOrder, session?.organization.name ?? '')}
                  className={`${BUTTON.plain} w-full sm:mr-2 sm:w-auto`}
                >
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  Imprimir cuenta
                </button>
              )}

              {selectedOrder &&
                isOpenAccount(selectedOrder) &&
                selectedOrder.paymentStatus === 'pendiente' && (
                  <button
                    type="button"
                    onClick={() => setDialog('cancel')}
                    className={`${BUTTON.danger} w-full sm:w-auto`}
                  >
                    <Ban className="h-4 w-4" aria-hidden="true" />
                    Cancelar pedido
                  </button>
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
        )}
        {branchId && dialog === 'open' && (
          <OpenCashDialog
            branchId={branchId}
            registers={registers}
            openSessions={openSessions}
            onClose={() => setDialog(null)}
            onDone={onCashDone}
          />
        )}
        {branchId && dialog === 'movement' && (
          <MovementDialog
            branchId={branchId}
            openSessions={openSessions}
            sessionId={activeCashSessionId}
            accounts={history?.accounts ?? []}
            categories={history?.expenseCategories ?? []}
            onClose={() => setDialog(null)}
            onDone={onCashDone}
          />
        )}
        {branchId && dialog === 'cancel' && selectedOrder && (
          <CancelOrderDialog
            branchId={branchId}
            order={selectedOrder}
            canCancelSent={sessionHasAction(session, 'comandas.cancelar_enviada')}
            onClose={() => setDialog(null)}
            onDone={async (message) => {
              await onCashDone(message);
              selectAccount(null);
            }}
          />
        )}
        {branchId && dialog === 'close' && activeSession && (
          <CloseCashDialog
            branchId={branchId}
            session={activeSession}
            onClose={() => setDialog(null)}
            onDone={onCashDone}
          />
        )}
      </main>
    </div>
  );
}
