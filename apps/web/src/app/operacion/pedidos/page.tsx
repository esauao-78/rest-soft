'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRightLeft,
  Ban,
  Trash2,
  CheckCircle2,
  ChefHat,
  Lock,
  Monitor,
  Plus,
  Send,
  Split,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  ELABORATION_LABELS,
  ORDER_CHANNEL_LABELS,
  PAYMENT_STATUS_LABELS,
  calculatePersistedOrderTotalCents,
  formatMxn,
  isOpenAccount,
  isRemovableOrder,
  sessionHasAction,
  type CatalogCategory,
  type CatalogProduct,
  type DemoPromotion,
  type DiningTable,
  type OrderChannel,
  type PersistedOrder,
  type SessionContext,
  type SplitPart,
  type WaiterNotification,
} from '@mesa-norte/contracts';
import { apiClient, ApiClientError, getStoredBranchId } from '@/lib/api-client';
import { dayLabel, isPastDay, todayIso } from '@/lib/suite';
import { ChannelWorkspace } from '@/components/orders/ChannelWorkspace';
import { OrderDetail } from '@/components/orders/OrderDetail';
import { useOrderDesk } from '@/components/orders/desk';
import { CancelOrderDialog } from '@/components/orders/CancelOrderDialog';
import { RemoveOrdersDialog } from '@/components/orders/RemoveOrdersDialog';
import { ReservationsPanel } from '@/components/reservations/ReservationsPanel';

type OrdersTab = OrderChannel | 'todos' | 'reservas';
type DeskChannel = Exclude<OrderChannel, 'mesa'>;

/** Tienen su propia pantalla; mesa se sigue viendo como lista */
const deskChannel = (tab: OrdersTab): DeskChannel | null =>
  tab === 'todos' || tab === 'reservas' || tab === 'mesa' ? null : tab;

const CHANNELS: OrdersTab[] = [
  'todos',
  'mesa',
  'mostrador',
  'express',
  'para_llevar',
  'domicilio',
  'reservas',
];

const tabLabel = (tab: OrdersTab, orderCount: number) => {
  if (tab === 'todos') return `Todos (${orderCount})`;
  return tab === 'reservas' ? 'Reservas' : ORDER_CHANNEL_LABELS[tab];
};

export default function PedidosComandasPage() {
  const [session, setSession] = useState<SessionContext | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchLabel, setBranchLabel] = useState('');
  const [orders, setOrders] = useState<PersistedOrder[]>([]);
  const [waiterAlerts, setWaiterAlerts] = useState<WaiterNotification[]>([]);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [promotions, setPromotions] = useState<DemoPromotion[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [cashOpen, setCashOpen] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [channelFilter, setChannelFilter] = useState<OrdersTab>('todos');

  // El menú enlaza directo a Reservas
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('canal') as OrdersTab | null;
    if (wanted && CHANNELS.includes(wanted)) setChannelFilter(wanted);
  }, []);
  /** El canal con el que se eligió «Nuevo pedido», para abrir su formulario */
  const [startNew, setStartNew] = useState(false);
  const openTab = (tab: OrdersTab, withNew = false) => {
    setChannelFilter(tab);
    setStartNew(withNew);
    setSelectedOrderId(null);
    setError(null);
    setNotice(null);
    const url = new URL(window.location.href);
    url.searchParams.set('canal', tab);
    window.history.replaceState(window.history.state, '', url);
  };
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  // Modal Nuevo Pedido
  const [showNewModal, setShowNewModal] = useState(false);
  const [newChannel, setNewChannel] = useState<OrderChannel>('mesa');
  const [newTableId, setNewTableId] = useState('');
  const [newGuests, setNewGuests] = useState('2');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [newOrderTag, setNewOrderTag] = useState('');
  const [editTagInput, setEditTagInput] = useState('');

  // Agregar producto a pedido seleccionado
  const [addProductId, setAddProductId] = useState('');
  const [addVariantId, setAddVariantId] = useState<string | null>(null);
  const [addSelectedOptionIds, setAddSelectedOptionIds] = useState<string[]>([]);
  const [addNote, setAddNote] = useState('');

  // Trasladar / Unir mesa
  const [showTransfer, setShowTransfer] = useState(false);
  const [transferMode, setTransferMode] = useState<'transfer' | 'merge'>('transfer');
  const [transferTargetId, setTransferTargetId] = useState('');

  // Dividir cuenta
  const [showSplit, setShowSplit] = useState(false);
  const [splitPeople, setSplitPeople] = useState('2');
  const [splitParts, setSplitParts] = useState<SplitPart[] | null>(null);

  // Cancelación autorizada de línea congelada
  const [cancelLineId, setCancelLineId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelPin, setCancelPin] = useState('');
  const [cancelingOrder, setCancelingOrder] = useState(false);
  const [removingOrder, setRemovingOrder] = useState(false);

  const loadAll = useCallback(async (targetBranchId: string) => {
    const [ordersRes, catRes, floorRes, kdsRes] = await Promise.all([
      apiClient.listOrders(targetBranchId),
      apiClient.getBranchCatalog(targetBranchId),
      apiClient.getBranchFloor(targetBranchId),
      apiClient.listKdsTickets(targetBranchId).catch(() => ({
        tickets: [],
        notifications: [],
        serverNowIso: new Date().toISOString(),
      })),
    ]);
    setOrders(ordersRes.orders);
    setWaiterAlerts(kdsRes.notifications.filter((n) => !n.read));
    setCatalog(catRes.products.filter((p) => p.available));
    setCategories(catRes.categories.filter((c) => c.active));
    setPromotions(floorRes.floor.promotions ?? []);
    setTables(floorRes.floor.tables);
    setCashOpen(floorRes.floor.branch.cashRegisterOpen);
    setAddProductId((prev) => prev || catRes.products[0]?.id || '');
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
        setBranchId(branch.id);
        setBranchLabel(`${me.session.organization.name} · ${branch.name}`);
        await loadAll(branch.id);
        if (active) setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Inicia sesión para operar pedidos y comandas.',
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadAll]);

  useEffect(() => {
    if (!branchId) return;
    const url = apiClient.getKdsStreamUrl(branchId);
    if (!url || typeof EventSource === 'undefined') return;
    const es = new EventSource(url);
    es.onmessage = () => {
      void loadAll(branchId);
    };
    return () => {
      es.close();
    };
  }, [branchId, loadAll]);

  const reloadOrders = useCallback(async () => {
    if (branchId) await loadAll(branchId);
  }, [branchId, loadAll]);
  const desk = useOrderDesk({
    session,
    branchId,
    categories,
    products: catalog,
    promotions,
    orders,
    reloadOrders,
  });

  // Los de hoy y, al final, los atrasados que siguen sin cobrar. Lo demás vive en el historial
  const currentOrders = useMemo(
    () => [
      ...orders.filter((o) => !isPastDay(o.createdAt)),
      ...orders.filter((o) => isPastDay(o.createdAt) && isOpenAccount(o)),
    ],
    [orders],
  );
  const filteredOrders = useMemo(
    () =>
      channelFilter === 'todos'
        ? currentOrders
        : currentOrders.filter((o) => o.channel === channelFilter),
    [currentOrders, channelFilter],
  );

  const selectedOrder = useMemo(
    // Solo del canal elegido: un pedido de otro canal no se queda a la vista
    () => filteredOrders.find((o) => o.id === selectedOrderId) ?? filteredOrders[0] ?? null,
    [filteredOrders, selectedOrderId],
  );

  const selectedAddProduct = useMemo(
    () => catalog.find((p) => p.id === addProductId) ?? null,
    [catalog, addProductId],
  );

  const handleSelectAddProduct = (nextProductId: string) => {
    setAddProductId(nextProductId);
    const prod = catalog.find((p) => p.id === nextProductId) ?? null;
    const firstVar = prod?.variants[0]?.id ?? null;
    setAddVariantId(firstVar);
    setAddSelectedOptionIds([]);
  };

  const toggleAddExtraOption = (groupId: string, optionId: string, maxSelect: number) => {
    if (!selectedAddProduct) return;
    const group = selectedAddProduct.modifierGroups.find((g) => g.id === groupId);
    if (!group) return;
    const groupOptionIds = new Set(group.options.map((o) => o.id));
    setAddSelectedOptionIds((prev) => {
      if (prev.includes(optionId)) {
        return prev.filter((id) => id !== optionId);
      }
      const currentInGroup = prev.filter((id) => groupOptionIds.has(id));
      if (maxSelect === 1) {
        return [...prev.filter((id) => !groupOptionIds.has(id)), optionId];
      }
      if (currentInGroup.length >= maxSelect) {
        return prev;
      }
      return [...prev, optionId];
    });
  };

  const addPreviewPriceCents = useMemo(() => {
    if (!selectedAddProduct) return 0;
    const variantDelta =
      selectedAddProduct.variants.find((v) => v.id === addVariantId)?.priceDeltaCents ?? 0;
    const extrasDelta = selectedAddProduct.modifierGroups
      .flatMap((g) => g.options)
      .filter((o) => addSelectedOptionIds.includes(o.id))
      .reduce((sum, o) => sum + o.priceCents, 0);
    return selectedAddProduct.basePriceCents + variantDelta + extrasDelta;
  }, [selectedAddProduct, addVariantId, addSelectedOptionIds]);

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    const channel = deskChannel(newChannel);
    if (channel) {
      setShowNewModal(false);
      openTab(channel, true);
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const idemKey = `create-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const res = await apiClient.createOrder(
        branchId,
        {
          channel: newChannel,
          tableId: newTableId,
          guests: Number.parseInt(newGuests, 10) || 1,
          customer: newCustomerName.trim()
            ? {
                name: newCustomerName.trim(),
                phone: newCustomerPhone.trim() || undefined,
              }
            : null,
          tag: newOrderTag.trim() || null,
        },
        idemKey,
      );
      setShowNewModal(false);
      setNewCustomerName('');
      setNewCustomerPhone('');
      setNewOrderTag('');
      await loadAll(branchId);
      setSelectedOrderId(res.order.id);
      setNotice(`Pedido ${res.order.folio} (${ORDER_CHANNEL_LABELS[res.order.channel]}) creado.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el pedido.');
    }
  };

  const handleUpdateOrderTag = async (tagValue: string | null) => {
    if (!branchId || !selectedOrder) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.setOrderTag(branchId, selectedOrder.id, tagValue);
      await loadAll(branchId);
      setEditTagInput('');
      setNotice(
        res.order.tag
          ? `Etiqueta "${res.order.tag}" asignada a ${res.order.folio}.`
          : `Etiqueta removida de ${res.order.folio}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la etiqueta.');
    }
  };

  const handleAddItemToOrder = async () => {
    if (!branchId || !selectedOrder || !addProductId) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.addOrderRound(branchId, selectedOrder.id, {
        expectedVersion: selectedOrder.version,
        items: [
          {
            productId: addProductId,
            quantity: 1,
            variantId: addVariantId,
            selectedOptionIds: addSelectedOptionIds,
            note: addNote.trim(),
          },
        ],
        sendRound: false,
      });
      setAddNote('');
      setAddSelectedOptionIds([]);
      await loadAll(branchId);
      setNotice(
        `Producto agregado a ${res.order.folio}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo agregar producto.');
    }
  };

  const handleSendRound = async () => {
    if (!branchId || !selectedOrder) return;
    setError(null);
    setNotice(null);
    try {
      const idemKey = `round-${selectedOrder.id}-v${selectedOrder.version}`;
      const res = await apiClient.addOrderRound(
        branchId,
        selectedOrder.id,
        {
          expectedVersion: selectedOrder.version,
          sendRound: true,
        },
        idemKey,
      );
      await loadAll(branchId);
      setNotice(
        `Ronda #${res.order.roundsSent} enviada a cocina (${res.createdTickets.length} comanda(s)).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar la ronda.');
    }
  };

  const handleTransferOrMerge = async () => {
    if (!branchId || !selectedOrder || !transferTargetId) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.transferOrMergeOrder(branchId, selectedOrder.id, {
        expectedVersion: selectedOrder.version,
        targetTableId: transferTargetId,
        mode: transferMode,
      });
      setShowTransfer(false);
      setTransferTargetId('');
      await loadAll(branchId);
      setSelectedOrderId(res.order.id);
      setNotice(
        transferMode === 'transfer'
          ? `Pedido trasladado a Mesa ${res.order.tableNumber} y Mesa ${res.freedTableNumber} liberada.`
          : `Mesa ${res.freedTableNumber} unida a Mesa ${res.order.tableNumber}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo trasladar/unir.');
    }
  };

  const handleSplit = async (mode: 'personas' | 'productos') => {
    if (!branchId || !selectedOrder) return;
    setError(null);
    try {
      const res = await apiClient.splitOrder(branchId, selectedOrder.id, {
        mode,
        people: Number.parseInt(splitPeople, 10) || 2,
      });
      setSplitParts(res.parts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo dividir la cuenta.');
    }
  };

  const handleConfirmCancelLine = async () => {
    if (!branchId || !selectedOrder || !cancelLineId) return;
    setError(null);
    setNotice(null);
    try {
      await apiClient.cancelOrderLine(branchId, selectedOrder.id, {
        expectedVersion: selectedOrder.version,
        lineItemId: cancelLineId,
        reason: cancelReason,
        managerPin: cancelPin || undefined,
      });
      setCancelLineId(null);
      setCancelReason('');
      setCancelPin('');
      await loadAll(branchId);
      setNotice('Línea cancelada con motivo y movimiento de corrección registrado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cancelar la línea.');
    }
  };

  const canCancelSent = sessionHasAction(session, 'comandas.cancelar_enviada');
  const handleRemoved = async (message: string) => {
    if (!branchId) return;
    await loadAll(branchId);
    setSelectedOrderId(null);
    setError(null);
    setNotice(message);
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex h-16 items-center justify-between gap-2 bg-[#103D40] px-4 text-white">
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
              Pedidos y comandas
            </h1>
            {branchLabel && (
              <p className="truncate text-xs text-white/80">{branchLabel}</p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Link
            href="/operacion/cocina"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25"
          >
            <Monitor className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Cocina KDS</span>
          </Link>
          <Link
            href="/operacion/caja"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25"
          >
            <Wallet className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Caja</span>
          </Link>
          {(channelFilter === 'todos' || channelFilter === 'mesa') && (
            <button
              type="button"
              onClick={() => setShowNewModal(true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#9F350A]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nuevo pedido</span>
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5">
        {!cashOpen && channelFilter !== 'reservas' && (
          <div
            role="status"
            className="rounded-xl border border-[#F5C065] bg-[#FFFBF2] px-3 py-2 text-xs text-[#8C4300]"
          >
            <strong>Caja sin abrir:</strong> puedes tomar pedidos y enviarlos a cocina. Para cobrar,{' '}
            <Link href="/operacion/caja" className="font-bold underline">
              abre la caja
            </Link>
            .
          </div>
        )}
        {waiterAlerts.length > 0 && branchId && (
          <div
            role="status"
            aria-label="Avisos de cocina para meseros"
            className="space-y-2 rounded-xl border border-[#22C55E] bg-[#ECFDF5] p-3.5"
          >
            {waiterAlerts.slice(0, 3).map((alert) => (
              <div
                key={alert.id}
                className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold text-[#065F46]"
              >
                <span className="flex items-center gap-2">
                  <ChefHat className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{alert.message}</span>
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await apiClient.markKdsNotificationRead(branchId, alert.id);
                    setWaiterAlerts((prev) => prev.filter((n) => n.id !== alert.id));
                  }}
                  className="min-h-[34px] rounded-lg bg-[#065F46] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#044734]"
                >
                  Enterado
                </button>
              </div>
            ))}
          </div>
        )}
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

        {/* Pestañas de canal */}
        <div
          role="tablist"
          aria-label="Canales de pedido"
          className="flex flex-wrap gap-1.5 rounded-xl border border-[#DFE5E8] bg-white p-1.5"
        >
          {CHANNELS.map((ch) => (
            <button
              key={ch}
              type="button"
              role="tab"
              aria-selected={channelFilter === ch}
              onClick={() => openTab(ch)}
              className={`min-h-[42px] rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors ${
                channelFilter === ch
                  ? 'bg-[#103D40] text-white'
                  : 'text-[#162A32] hover:bg-[#F6F7F9]'
              }`}
            >
              {tabLabel(ch, currentOrders.length)}
            </button>
          ))}
        </div>

        {channelFilter === 'reservas' ? (
          branchId && <ReservationsPanel branchId={branchId} />
        ) : loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando pedidos…
          </div>
        ) : desk && deskChannel(channelFilter) ? (
          <ChannelWorkspace
            key={channelFilter}
            channel={deskChannel(channelFilter)!}
            desk={desk}
            orders={orders}
            startNew={startNew}
          />
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* LISTADO DE PEDIDOS */}
            <section className="space-y-2.5 lg:col-span-5">
              {filteredOrders.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#DFE5E8] bg-white p-6 text-center text-sm text-[#48606A]">
                  No hay pedidos de hoy en este canal. Pulsa «Nuevo pedido» para crear uno.
                </div>
              ) : (
                filteredOrders.map((order, index) => {
                  const past = isPastDay(order.createdAt);
                  const firstPast =
                    past && (index === 0 || !isPastDay(filteredOrders[index - 1]!.createdAt));
                  const total = calculatePersistedOrderTotalCents(order);
                  const isSel = order.id === selectedOrder?.id;
                  return (
                    <Fragment key={order.id}>
                    {firstPast && (
                      <h2 className="pt-2 text-sm font-bold text-[#8C4300]">
                        De días anteriores, sin cobrar
                      </h2>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedOrderId(order.id);
                        setShowTransfer(false);
                        setShowSplit(false);
                        setSplitParts(null);
                        setCancelLineId(null);
                      }}
                      className={`w-full rounded-xl border p-4 text-left transition-colors ${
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
                            <span className="rounded bg-[#F0F3F5] px-2 py-0.5 text-[11px] font-bold text-[#162A32]">
                              {ORDER_CHANNEL_LABELS[order.channel]}
                              {order.tableNumber ? ` #${order.tableNumber}` : ''}
                            </span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
                            <span className="rounded bg-[#EAF2FF] px-2 py-0.5 font-semibold text-[#134B9A]">
                              {ELABORATION_LABELS[order.elaborationStatus]}
                            </span>
                            {!isRemovableOrder(order) && (
                              <span className="rounded bg-[#FFF5E0] px-2 py-0.5 font-semibold text-[#8C4300]">
                                {PAYMENT_STATUS_LABELS[order.paymentStatus]}
                              </span>
                            )}
                            {order.tag && (
                              <span className="rounded bg-[#F3E8FF] px-2 py-0.5 font-bold text-[#6B21A8]">
                                #{order.tag}
                              </span>
                            )}
                          </div>
                          {order.customer && (
                            <p className="mt-1 text-xs text-[#48606A]">
                              Cliente: {order.customer.name}
                            </p>
                          )}
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="text-base font-extrabold text-[#162A32]">
                            {formatMxn(total)}
                          </div>
                          <div className="text-[11px] text-[#48606A]">
                            {past
                              ? dayLabel(todayIso(new Date(order.createdAt)))
                              : `${order.roundsSent} ronda(s)`}
                          </div>
                        </div>
                      </div>
                    </button>
                    </Fragment>
                  );
                })
              )}
            </section>

            {/* DETALLE DEL PEDIDO SELECCIONADO */}
            <section className="lg:col-span-7">
              {!selectedOrder ? (
                <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
                  Elige un pedido para ver su detalle.
                </div>
              ) : desk && selectedOrder.channel !== 'mesa' ? (
                <OrderDetail
                  key={selectedOrder.id}
                  desk={desk}
                  order={selectedOrder}
                  orders={orders}
                  onBack={() => setSelectedOrderId(null)}
                  onRemoved={handleRemoved}
                />
              ) : (
                <div className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs">
                  {/* Encabezado y estados separados */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DFE5E8] pb-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-bold text-[#162A32]">
                          {selectedOrder.folio} · {ORDER_CHANNEL_LABELS[selectedOrder.channel]}
                          {selectedOrder.tableNumber ? ` ${selectedOrder.tableNumber}` : ''}
                        </h2>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                        <span className="inline-flex items-center gap-1 text-[#48606A]">
                          <Users className="h-3.5 w-3.5" aria-hidden="true" />
                          {selectedOrder.guests} comensal(es) · {selectedOrder.waiterName}
                        </span>
                        <span className="rounded bg-[#EAF2FF] px-2 py-0.5 font-semibold text-[#134B9A]">
                          Elaboración: {ELABORATION_LABELS[selectedOrder.elaborationStatus]}
                        </span>
                        <span className="rounded bg-[#FFF5E0] px-2 py-0.5 font-semibold text-[#8C4300]">
                          {PAYMENT_STATUS_LABELS[selectedOrder.paymentStatus]}
                        </span>
                        {selectedOrder.tag && (
                          <span className="rounded bg-[#F3E8FF] px-2 py-0.5 font-bold text-[#6B21A8]">
                            #{selectedOrder.tag}
                          </span>
                        )}
                      </div>
                      {/* Etiqueta rápida del pedido */}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-bold text-[#48606A]">Etiqueta:</span>
                        {['VIP', 'Cumpleaños', 'Sin picante', 'Para llevar rápido'].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => void handleUpdateOrderTag(preset)}
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              selectedOrder.tag === preset
                                ? 'bg-[#6B21A8] text-white'
                                : 'border border-[#DFE5E8] bg-[#F6F7F9] text-[#48606A] hover:bg-white'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                        <input
                          type="text"
                          value={editTagInput}
                          onChange={(e) => setEditTagInput(e.target.value)}
                          placeholder="Otra etiqueta..."
                          className="h-7 w-28 rounded-lg border border-[#DFE5E8] bg-white px-2 text-[11px]"
                        />
                        {editTagInput.trim() && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateOrderTag(editTagInput.trim())}
                            className="h-7 rounded-lg bg-[#6B21A8] px-2 text-[10px] font-bold text-white"
                          >
                            Aplicar
                          </button>
                        )}
                        {selectedOrder.tag && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateOrderTag(null)}
                            className="text-[10px] font-bold text-[#9B1C1C] hover:underline"
                          >
                            Quitar
                          </button>
                        )}
                      </div>
                      {selectedOrder.customer && (
                        <p className="mt-1 text-xs text-[#48606A]">
                          Cliente: <strong>{selectedOrder.customer.name}</strong>
                          {selectedOrder.customer.phone ? ` · ${selectedOrder.customer.phone}` : ''}
                          {selectedOrder.customer.address ? ` · ${selectedOrder.customer.address}` : ''}
                        </p>
                      )}
                    </div>

                    <div className="text-right tabular-nums">
                      <div className="text-xs text-[#48606A]">Total</div>
                      <div className="text-2xl font-extrabold text-[#162A32]">
                        {formatMxn(calculatePersistedOrderTotalCents(selectedOrder))}
                      </div>
                    </div>
                  </div>

                  {/* Acciones principales */}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSendRound()}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-4 py-2 text-xs font-bold text-white hover:bg-[#9F350A]"
                    >
                      <Send className="h-4 w-4" aria-hidden="true" />
                      <span>Enviar ronda a cocina</span>
                    </button>

                    {selectedOrder.channel === 'mesa' && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowTransfer((prev) => !prev);
                          setShowSplit(false);
                        }}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3.5 py-2 text-xs font-bold text-[#162A32] hover:bg-white"
                      >
                        <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
                        <span>Trasladar / Unir mesa</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setShowSplit((prev) => !prev);
                        setShowTransfer(false);
                        setSplitParts(null);
                      }}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3.5 py-2 text-xs font-bold text-[#162A32] hover:bg-white"
                    >
                      <Split className="h-4 w-4" aria-hidden="true" />
                      <span>Dividir cuenta</span>
                    </button>
                    {isOpenAccount(selectedOrder) && selectedOrder.paymentStatus === 'pendiente' && (
                      <button
                        type="button"
                        onClick={() => setCancelingOrder(true)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#F5B5B5] bg-white px-3.5 py-2 text-xs font-bold text-[#9B1C1C] hover:bg-[#FFF2F2]"
                      >
                        <Ban className="h-4 w-4" aria-hidden="true" />
                        <span>Cancelar pedido</span>
                      </button>
                    )}
                    {desk?.canRemove && isRemovableOrder(selectedOrder) && (
                      <button
                        type="button"
                        onClick={() => setRemovingOrder(true)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#F5B5B5] bg-white px-3.5 py-2 text-xs font-bold text-[#9B1C1C] hover:bg-[#FFF2F2]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                        <span>Eliminar del historial</span>
                      </button>
                    )}
                  </div>

                  {/* Panel Trasladar / Unir */}
                  {showTransfer && (
                    <div className="space-y-2.5 rounded-xl border border-[#B5D1FB] bg-[#F5F9FF] p-3.5">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setTransferMode('transfer')}
                          className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                            transferMode === 'transfer'
                              ? 'bg-[#103D40] text-white'
                              : 'bg-white text-[#162A32]'
                          }`}
                        >
                          Trasladar a mesa libre
                        </button>
                        <button
                          type="button"
                          onClick={() => setTransferMode('merge')}
                          className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                            transferMode === 'merge'
                              ? 'bg-[#103D40] text-white'
                              : 'bg-white text-[#162A32]'
                          }`}
                        >
                          Unir con mesa ocupada
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <select
                          value={transferTargetId}
                          onChange={(e) => setTransferTargetId(e.target.value)}
                          aria-label="Mesa destino"
                          className="h-10 flex-1 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs font-semibold"
                        >
                          <option value="">Selecciona mesa destino...</option>
                          {tables
                            .filter((t) =>
                              transferMode === 'transfer'
                                ? t.status === 'libre'
                                : t.status === 'ocupada' &&
                                  t.id !== selectedOrder.tableId,
                            )
                            .map((t) => (
                              <option key={t.id} value={t.id}>
                                Mesa {t.number} ({t.status})
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => void handleTransferOrMerge()}
                          className="h-10 rounded-lg bg-[#BD400D] px-4 text-xs font-bold text-white"
                        >
                          Confirmar
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Panel Dividir cuenta */}
                  {showSplit && (
                    <div className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="text-xs font-bold">Personas:</label>
                        <input
                          type="number"
                          min={2}
                          max={20}
                          value={splitPeople}
                          onChange={(e) => setSplitPeople(e.target.value)}
                          className="h-9 w-16 rounded-lg border border-[#DFE5E8] bg-white px-2 text-center text-xs font-bold tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSplit('personas')}
                          className="h-9 rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white"
                        >
                          Dividir equitativo
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSplit('productos')}
                          className="h-9 rounded-lg border border-[#103D40] bg-white px-3 text-xs font-bold text-[#103D40]"
                        >
                          Dividir por producto
                        </button>
                      </div>
                      {splitParts && (
                        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {splitParts.map((part) => (
                            <li
                              key={part.index}
                              className="flex items-center justify-between rounded-lg bg-white px-3 py-2 text-xs ring-1 ring-[#DFE5E8]"
                            >
                              <div>
                                <div className="font-bold">{part.label}</div>
                                {part.itemNames && (
                                  <div className="text-[11px] text-[#48606A]">
                                    {part.itemNames.join(', ')}
                                  </div>
                                )}
                              </div>
                              <span className="font-extrabold tabular-nums">
                                {formatMxn(part.amountCents)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {/* Agregar nueva línea al pedido (con variantes y extras) */}
                  <div className="space-y-3 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3">
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <select
                        value={addProductId}
                        onChange={(e) => handleSelectAddProduct(e.target.value)}
                        aria-label="Seleccionar producto del catálogo"
                        className="h-10 flex-1 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs font-semibold"
                      >
                        {catalog.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} — {formatMxn(p.basePriceCents)}
                            {p.modifierGroups.length > 0 ? ' (+ extras)' : ''}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={addNote}
                        onChange={(e) => setAddNote(e.target.value)}
                        placeholder="Nota (ej. sin cebolla)..."
                        className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs sm:w-44"
                      />
                      <button
                        type="button"
                        onClick={() => void handleAddItemToOrder()}
                        className="h-10 shrink-0 rounded-lg bg-[#103D40] px-3.5 text-xs font-bold text-white hover:bg-[#0B2D30]"
                      >
                        + Agregar ({formatMxn(addPreviewPriceCents)})
                      </button>
                    </div>

                    {selectedAddProduct &&
                      (selectedAddProduct.variants.length > 0 ||
                        selectedAddProduct.modifierGroups.length > 0) && (
                        <div className="space-y-2.5 rounded-lg border border-[#DFE5E8] bg-white p-2.5">
                          {selectedAddProduct.variants.length > 0 && (
                            <div>
                              <p className="mb-1.5 text-[11px] font-bold uppercase text-[#48606A]">
                                Variante / Tamaño
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {selectedAddProduct.variants.map((variant) => {
                                    const active = addVariantId === variant.id;
                                    return (
                                      <button
                                        key={variant.id}
                                        type="button"
                                        onClick={() => setAddVariantId(variant.id)}
                                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                                          active
                                            ? 'border-[#103D40] bg-[#103D40] text-white'
                                            : 'border-[#DFE5E8] bg-[#F6F7F9] text-[#162A32] hover:border-[#103D40]'
                                        }`}
                                      >
                                        {variant.name}
                                        {variant.priceDeltaCents !== 0
                                          ? ` (${variant.priceDeltaCents > 0 ? '+' : ''}${formatMxn(variant.priceDeltaCents)})`
                                          : ''}
                                      </button>
                                    );
                                  })}
                              </div>
                            </div>
                          )}

                          {selectedAddProduct.modifierGroups.map((group) => {
                            const selectedCount = group.options.filter((o) =>
                              addSelectedOptionIds.includes(o.id),
                            ).length;
                            return (
                              <div key={group.id}>
                                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                                  <span className="text-[11px] font-bold uppercase text-[#48606A]">
                                    {group.name}
                                  </span>
                                  <span className="text-[10px] font-semibold text-[#48606A]">
                                    {group.required ? 'Obligatorio · ' : 'Opcional · '}
                                    Cant. Máx.: {group.maxSelect} ({selectedCount}/{group.maxSelect})
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {group.options
                                    .filter((o) => o.available)
                                    .map((opt) => {
                                      const selected = addSelectedOptionIds.includes(opt.id);
                                      const atMax =
                                        !selected &&
                                        group.maxSelect > 1 &&
                                        selectedCount >= group.maxSelect;
                                      return (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          disabled={atMax}
                                          onClick={() =>
                                            toggleAddExtraOption(
                                              group.id,
                                              opt.id,
                                              group.maxSelect,
                                            )
                                          }
                                          className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                                            selected
                                              ? 'border-[#BD400D] bg-[#BD400D] text-white'
                                              : 'border-[#DFE5E8] bg-[#F6F7F9] text-[#162A32] hover:border-[#BD400D]'
                                          } disabled:cursor-not-allowed disabled:opacity-45`}
                                        >
                                          {opt.name}
                                          {opt.priceCents > 0
                                            ? ` (+${formatMxn(opt.priceCents)})`
                                            : ''}
                                        </button>
                                      );
                                    })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                  </div>

                  {/* Líneas del pedido (borrador vs congeladas vs canceladas) */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase text-[#48606A]">
                      Líneas del pedido ({selectedOrder.items.length})
                    </h3>
                    {selectedOrder.items.map((line) => {
                      const isCanceled = line.elaborationStatus === 'cancelado';
                      return (
                        <div
                          key={line.id}
                          className={`rounded-xl border p-3 text-xs ${
                            isCanceled
                              ? 'border-[#F5B5B5] bg-[#FFF2F2]/60 opacity-75'
                              : line.isDraft
                                ? 'border-[#DFE5E8] bg-white'
                                : 'border-[#B5D1FB] bg-[#F5F9FF]/60'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`text-sm font-bold ${
                                    isCanceled ? 'line-through text-[#9B1C1C]' : 'text-[#162A32]'
                                  }`}
                                >
                                  {line.quantity}× {line.name}
                                </span>
                                {isCanceled ? (
                                  <span className="rounded bg-[#FFF2F2] px-1.5 py-0.5 text-[10px] font-bold text-[#9B1C1C]">
                                    Cancelada
                                  </span>
                                ) : line.isDraft ? (
                                  <span className="rounded bg-[#FFF5E0] px-1.5 py-0.5 text-[10px] font-bold text-[#8C4300]">
                                    Sin enviar
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-0.5 rounded bg-[#EAF2FF] px-1.5 py-0.5 text-[10px] font-bold text-[#134B9A]">
                                    <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                                    Enviada · Ronda #{line.roundNumber}
                                  </span>
                                )}
                                <span className="text-[10px] text-[#48606A]">
                                  · {line.prepAreaName}
                                </span>
                              </div>
                              {line.note && (
                                <p className="mt-0.5 text-[11px] text-[#8C4300]">
                                  Nota: {line.note}
                                </p>
                              )}
                              {isCanceled && line.cancelReason && (
                                <p className="mt-0.5 text-[11px] text-[#9B1C1C]">
                                  Motivo: {line.cancelReason} ({line.canceledBy})
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="font-bold tabular-nums text-[#162A32]">
                                {formatMxn(line.unitPriceCents * line.quantity)}
                              </span>
                              {!isCanceled && (
                                <button
                                  type="button"
                                  onClick={() => setCancelLineId(line.id)}
                                  aria-label={`Cancelar ${line.name}`}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#F5B5B5] bg-white px-2 py-1 text-[11px] font-semibold text-[#9B1C1C] hover:bg-[#FFF2F2]"
                                >
                                  <Ban className="h-3 w-3" aria-hidden="true" />
                                  <span>Cancelar</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {cancelLineId === line.id && (
                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[#DFE5E8] pt-2">
                              <input
                                type="text"
                                value={cancelReason}
                                onChange={(e) => setCancelReason(e.target.value)}
                                placeholder="Motivo obligatorio..."
                                className="h-9 flex-1 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                              />
                              {!line.isDraft && !canCancelSent && (
                                <input
                                  type="password"
                                  value={cancelPin}
                                  onChange={(e) => setCancelPin(e.target.value)}
                                  placeholder="PIN de gerente"
                                  aria-label="PIN de autorización del gerente"
                                  inputMode="numeric"
                                  autoComplete="one-time-code"
                                  maxLength={6}
                                  className="h-9 w-36 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                                />
                              )}
                              <button
                                type="button"
                                onClick={() => void handleConfirmCancelLine()}
                                className="h-9 rounded-lg bg-[#9B1C1C] px-3 text-xs font-bold text-white"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setCancelLineId(null)}
                                className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                              >
                                Cerrar
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Comandas enviadas */}
                  {selectedOrder.kitchenTickets.length > 0 && (
                    <div className="border-t border-[#DFE5E8] pt-3">
                      <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase text-[#103D40]">
                        <ChefHat className="h-4 w-4" aria-hidden="true" />
                        <span>
                          Comandas generadas ({selectedOrder.kitchenTickets.length})
                        </span>
                      </h3>
                      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {selectedOrder.kitchenTickets.map((tkt) => (
                          <div
                            key={tkt.id}
                            className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                          >
                            <div className="flex items-center justify-between font-bold text-[#103D40]">
                              <span>{tkt.stationName}</span>
                              <span>Ronda #{tkt.roundNumber}</span>
                            </div>
                            <ul className="mt-1 space-y-0.5 text-[#162A32]">
                              {tkt.items.map((it) => (
                                <li key={it.lineItemId}>
                                  {it.quantity}× {it.name}
                                  {it.note ? ` (${it.note})` : ''}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Movimientos de corrección / cancelación */}
                  {selectedOrder.corrections.length > 0 && (
                    <div className="border-t border-[#DFE5E8] pt-3">
                      <h3 className="text-xs font-bold uppercase text-[#9B1C1C]">
                        Movimientos de corrección ({selectedOrder.corrections.length})
                      </h3>
                      <ul className="mt-1.5 space-y-1 text-xs">
                        {selectedOrder.corrections.map((c) => (
                          <li
                            key={c.id}
                            className="flex justify-between rounded-lg bg-[#FFF2F2] px-3 py-1.5 text-[#9B1C1C]"
                          >
                            <span>
                              {c.lineName} — {c.reason} ({c.authorizedBy})
                            </span>
                            <span className="font-bold tabular-nums">
                              {formatMxn(c.amountDeltaCents)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {/* MODAL: NUEVO PEDIDO MULTICANAL */}
      {showNewModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#162A32]/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-order-title"
        >
          <div className="w-full max-w-md rounded-xl border border-[#DFE5E8] bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 id="new-order-title" className="text-lg font-bold">
                Nuevo pedido
              </h2>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                aria-label="Cerrar"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-[#48606A] hover:bg-[#F6F7F9]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateOrder(e)} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-bold">Canal *</label>
                <select
                  value={newChannel}
                  onChange={(e) => setNewChannel(e.target.value as OrderChannel)}
                  className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm font-semibold"
                >
                  <option value="mostrador">Mostrador</option>
                  <option value="express">Express</option>
                  <option value="para_llevar">Para llevar</option>
                  <option value="domicilio">Domicilio</option>
                  <option value="mesa">Mesa</option>
                </select>
              </div>

              {newChannel === 'mesa' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-bold">Mesa *</label>
                    <select
                      required
                      value={newTableId}
                      onChange={(e) => setNewTableId(e.target.value)}
                      className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm"
                    >
                      <option value="">Elegir mesa...</option>
                      {tables.map((t) => (
                        <option key={t.id} value={t.id}>
                          Mesa {t.number} ({t.status})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold">Comensales</label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={newGuests}
                      onChange={(e) => setNewGuests(e.target.value)}
                      className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm tabular-nums"
                    />
                  </div>
                </div>
              )}

              {newChannel === 'mesa' && (
                <>
              <div>
                <label className="block text-xs font-bold">
                  Cliente (opcional)
                </label>
                <input
                  type="text"
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                  placeholder="Ej. María López"
                  className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold">Teléfono (opcional)</label>
                <input
                  type="tel"
                  value={newCustomerPhone}
                  onChange={(e) => setNewCustomerPhone(e.target.value)}
                  placeholder="Ej. 669 123 4567"
                  className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold">Etiqueta de venta (opcional)</label>
                <input
                  type="text"
                  value={newOrderTag}
                  onChange={(e) => setNewOrderTag(e.target.value)}
                  placeholder="Ej. VIP, Cumpleaños, Sin picante..."
                  className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {['VIP', 'Cumpleaños', 'Sin picante', 'Para llevar rápido'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setNewOrderTag(preset)}
                      className="rounded-full border border-[#DFE5E8] bg-[#F6F7F9] px-2 py-0.5 text-[11px] font-semibold text-[#48606A] hover:bg-white"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
                </>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="min-h-[44px] rounded-xl border border-[#DFE5E8] px-4 py-2 text-sm font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] rounded-xl bg-[#BD400D] px-5 py-2 text-sm font-bold text-white hover:bg-[#9F350A]"
                >
                  {newChannel === 'mesa' ? 'Crear pedido' : 'Continuar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {removingOrder && branchId && selectedOrder && (
        <RemoveOrdersDialog
          branchId={branchId}
          orders={[selectedOrder]}
          onClose={() => setRemovingOrder(false)}
          onDone={handleRemoved}
        />
      )}
      {cancelingOrder && branchId && selectedOrder && (
        <CancelOrderDialog
          branchId={branchId}
          order={selectedOrder}
          canCancelSent={canCancelSent}
          onClose={() => setCancelingOrder(false)}
          onDone={async (message) => {
            await loadAll(branchId);
            setError(null);
            setNotice(message);
          }}
        />
      )}
    </div>
  );
}
