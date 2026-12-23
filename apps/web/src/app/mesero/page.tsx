'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  LogOut,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShoppingBag,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import {
  formatMxn,
  isOrderSettled,
  type CatalogCategory,
  type CatalogProduct,
  type DiningTable,
  type FloorState,
  type PersistedOrder,
  type SessionContext,
} from '@mesa-norte/contracts';
import {
  apiClient,
  getStoredBranchId,
  setStoredToken,
} from '@/lib/api-client';
import {
  ProductExtrasModal,
  type ProductSelectionResult,
} from '@/components/store/ProductExtrasModal';
import { SwitchEmployeeModal } from '@/components/auth/SwitchEmployeeModal';

interface DraftComandaLine {
  lineKey: string;
  productId: string;
  name: string;
  quantity: number;
  variantId?: string | null;
  selectedOptionIds: string[];
  unitPriceCents: number;
  summaryLabel: string;
  note?: string;
  seatLabel?: string;
}

function getTableBadge(t: DiningTable): {
  label: string;
  cardClass: string;
  dotClass: string;
} {
  if (t.cleaningPending) {
    return {
      label: 'En limpieza',
      cardClass: 'border-amber-300 bg-amber-50 text-amber-950',
      dotClass: 'bg-amber-500',
    };
  }
  if (t.status === 'libre') {
    return {
      label: 'Disponible',
      cardClass: 'border-emerald-300 bg-emerald-50 text-emerald-950',
      dotClass: 'bg-emerald-500',
    };
  }
  if (t.status === 'ocupada') {
    return {
      label: 'Ocupada',
      cardClass: 'border-sky-300 bg-sky-50 text-sky-950',
      dotClass: 'bg-sky-500',
    };
  }
  if (t.status === 'cuenta_solicitada') {
    return {
      label: 'Pedido listo / Cuenta',
      cardClass: 'border-orange-300 bg-orange-50 text-orange-950',
      dotClass: 'bg-orange-500',
    };
  }
  return {
    label: 'Reservada',
    cardClass: 'border-purple-300 bg-purple-50 text-purple-950',
    dotClass: 'bg-purple-500',
  };
}

export default function RestiaMeserosPage() {
  const [session, setSession] = useState<SessionContext | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchName, setBranchName] = useState('');
  const [floor, setFloor] = useState<FloorState | null>(null);
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [orders, setOrders] = useState<PersistedOrder[]>([]);

  const [selectedTable, setSelectedTable] = useState<DiningTable | null>(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [draftsByTable, setDraftsByTable] = useState<Record<string, DraftComandaLine[]>>({});
  const [mobileComandaOpen, setMobileComandaOpen] = useState(false);
  const [extrasProduct, setExtrasProduct] = useState<CatalogProduct | null>(null);
  const [showSwitchModal, setShowSwitchModal] = useState(false);

  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadWorkspace = useCallback(async (targetBranchId: string) => {
    const [flRes, catRes, ordRes] = await Promise.all([
      apiClient.getBranchFloor(targetBranchId),
      apiClient.getBranchCatalog(targetBranchId),
      apiClient.listOrders(targetBranchId),
    ]);
    setFloor(flRes.floor);
    setCategories(catRes.categories);
    setProducts(catRes.products);
    setOrders(ordRes.orders);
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
          setError('No tienes una sucursal asignada.');
          setLoading(false);
          return;
        }
        setBranchId(branch.id);
        setBranchName(branch.name);
        await loadWorkspace(branch.id);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Inicia sesión para usar Restia Meseros.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadWorkspace]);

  const authorizedTables = useMemo(() => {
    if (!floor) return [];
    const allowedZones = session?.operationalProfile?.allowedZones ?? [];
    if (allowedZones.length === 0) return floor.tables;
    const areaById = new Map(floor.areas.map((a) => [a.id, a.name.toLowerCase()]));
    const allowedLower = allowedZones.map((z) => z.toLowerCase());
    return floor.tables.filter((t) => {
      const aName = areaById.get(t.areaId) ?? '';
      return allowedLower.some((z) => aName.includes(z) || z.includes(aName));
    });
  }, [floor, session?.operationalProfile?.allowedZones]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const catOk = selectedCategoryId === 'all' || p.categoryId === selectedCategoryId;
      const qOk = !q || p.name.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [products, search, selectedCategoryId]);

  const currentDraft = useMemo(
    () => (selectedTable ? (draftsByTable[selectedTable.id] ?? []) : []),
    [draftsByTable, selectedTable],
  );

  const activeTableOrder = useMemo(() => {
    if (!selectedTable) return null;
    return (
      orders.find(
        (o) =>
          o.tableId === selectedTable.id &&
          !isOrderSettled(o) &&
          o.elaborationStatus !== 'cancelado',
      ) ?? null
    );
  }, [orders, selectedTable]);

  const draftUnits = useMemo(
    () => currentDraft.reduce((s, l) => s + l.quantity, 0),
    [currentDraft],
  );
  const draftTotalCents = useMemo(
    () => currentDraft.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0),
    [currentDraft],
  );

  const addDraftLine = (sel: ProductSelectionResult, prodName: string) => {
    if (!selectedTable) return;
    const lineKey = [
      sel.productId,
      sel.variantId ?? '',
      [...sel.selectedOptionIds].sort().join(','),
      sel.note ?? '',
    ].join('|');
    setDraftsByTable((prev) => {
      const list = prev[selectedTable.id] ?? [];
      const exists = list.find((l) => l.lineKey === lineKey);
      const next = exists
        ? list.map((l) =>
            l.lineKey === lineKey ? { ...l, quantity: l.quantity + sel.quantity } : l,
          )
        : [...list, { ...sel, name: prodName, lineKey }];
      return { ...prev, [selectedTable.id]: next };
    });
  };

  const handleTapProduct = (p: CatalogProduct) => {
    if (!p.available) return;
    const hasOpts =
      p.variants.length > 0 ||
      p.modifierGroups.some((g) => g.options.some((o) => o.available !== false));
    if (hasOpts) {
      setExtrasProduct(p);
      return;
    }
    addDraftLine(
      {
        productId: p.id,
        quantity: 1,
        variantId: null,
        selectedOptionIds: [],
        unitPriceCents: p.basePriceCents,
        summaryLabel: '',
      },
      p.name,
    );
  };

  const handleSendComanda = async () => {
    if (!branchId || !selectedTable || currentDraft.length === 0 || sending) return;
    setSending(true);
    setError(null);
    setNotice(null);
    const idempotencyKey = `waiter-round-${selectedTable.id}-${Date.now()}`;
    const itemsPayload = currentDraft.map((l) => ({
      productId: l.productId,
      quantity: l.quantity,
      variantId: l.variantId ?? undefined,
      selectedOptionIds: l.selectedOptionIds.length > 0 ? l.selectedOptionIds : undefined,
      note: [l.seatLabel ? `Comensal ${l.seatLabel}` : '', l.note ?? '']
        .filter(Boolean)
        .join(' · ') || undefined,
    }));

    try {
      if (activeTableOrder) {
        await apiClient.addOrderRound(
          branchId,
          activeTableOrder.id,
          {
            expectedVersion: activeTableOrder.version,
            items: itemsPayload,
          },
          idempotencyKey,
        );
      } else {
        await apiClient.createOrder(
          branchId,
          {
            channel: 'mesa',
            tableId: selectedTable.id,
            guests: Math.max(1, selectedTable.capacity || 2),
            items: itemsPayload,
            sendRound: true,
          },
          idempotencyKey,
        );
      }

      setDraftsByTable((prev) => ({ ...prev, [selectedTable.id]: [] }));
      setMobileComandaOpen(false);
      await loadWorkspace(branchId);
      setNotice(`Comanda enviada a cocina y barra · Mesa #${selectedTable.number}.`);
      setSelectedTable(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar la comanda.');
    } finally {
      setSending(false);
    }
  };

  const renderComandaPanel = () => (
    <div className="flex h-full flex-col rounded-2xl border border-[#DFE5E8] bg-white">
      <div className="flex items-center justify-between border-b border-[#DFE5E8] px-4 py-3">
        <div>
          <div className="text-sm font-extrabold text-[#103D40]">
            Comanda · Mesa #{selectedTable?.number}
          </div>
          <div className="text-[11px] text-[#48606A]">
            {activeTableOrder
              ? `Cuenta activa (${activeTableOrder.folio}) · Enviado: ${formatMxn(
                  activeTableOrder.items
                    .filter((i) => i.elaborationStatus !== 'cancelado')
                    .reduce((s, i) => s + i.unitPriceCents * i.quantity, 0),
                )}`
              : 'Primera ronda (borrador)'}
          </div>
        </div>
        <span className="rounded-lg bg-[#EBF4F4] px-2.5 py-1 font-mono text-xs font-extrabold text-[#103D40]">
          +{formatMxn(draftTotalCents)}
        </span>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {currentDraft.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DFE5E8] bg-[#F6F7F9] p-5 text-center text-xs text-[#48606A]">
            Toca cualquier platillo o bebida del catálogo para agregarlo al borrador.
          </div>
        ) : (
          <div className="space-y-2">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#BD400D]">
              Borrador por enviar ({draftUnits})
            </div>
            {currentDraft.map((line) => (
              <div
                key={line.lineKey}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-extrabold text-[#162A32]">{line.name}</div>
                  {line.summaryLabel && (
                    <div className="text-[10px] font-semibold text-[#103D40]">
                      {line.summaryLabel}
                    </div>
                  )}
                  {line.note && (
                    <div className="text-[10px] italic text-[#48606A]">Nota: {line.note}</div>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      selectedTable &&
                      setDraftsByTable((prev) => ({
                        ...prev,
                        [selectedTable.id]: (prev[selectedTable.id] ?? [])
                          .map((l) =>
                            l.lineKey === line.lineKey
                              ? { ...l, quantity: l.quantity - 1 }
                              : l,
                          )
                          .filter((l) => l.quantity > 0),
                      }))
                    }
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DFE5E8] bg-white"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="w-5 text-center font-mono text-xs font-extrabold">
                    {line.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      selectedTable &&
                      setDraftsByTable((prev) => ({
                        ...prev,
                        [selectedTable.id]: (prev[selectedTable.id] ?? []).map((l) =>
                          l.lineKey === line.lineKey
                            ? { ...l, quantity: l.quantity + 1 }
                            : l,
                        ),
                      }))
                    }
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DFE5E8] bg-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      selectedTable &&
                      setDraftsByTable((prev) => ({
                        ...prev,
                        [selectedTable.id]: (prev[selectedTable.id] ?? []).filter(
                          (l) => l.lineKey !== line.lineKey,
                        ),
                      }))
                    }
                    className="ml-1 text-[#9B1C1C]"
                    aria-label="Quitar"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {activeTableOrder && activeTableOrder.items.length > 0 && (
          <div className="space-y-1.5 border-t border-[#DFE5E8] pt-3">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#0B6640]">
              Enviado a cocina / barra ({activeTableOrder.items.length})
            </div>
            {activeTableOrder.items.map((it) => (
              <div
                key={it.id}
                className="flex items-center justify-between rounded-lg bg-emerald-50/60 px-2.5 py-1.5 text-[11px]"
              >
                <span className="font-semibold text-[#162A32]">
                  {it.quantity}× {it.name}
                </span>
                <span className="font-mono text-[10px] font-bold uppercase text-[#0B6640]">
                  {it.elaborationStatus}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="border-t border-[#DFE5E8] bg-[#F6F7F9] p-3">
        <button
          type="button"
          disabled={sending || currentDraft.length === 0}
          onClick={() => void handleSendComanda()}
          className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#BD400D] text-sm font-extrabold text-white shadow-sm hover:bg-[#9F350A] disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
          {sending
            ? 'Enviando a cocina…'
            : `Enviar comanda · Mesa #${selectedTable?.number} (${formatMxn(draftTotalCents)})`}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F6F7F9] pb-24 text-[#162A32] lg:pb-6">
      {/* Barra superior exclusiva de mesero (sin menús administrativos) */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-2 bg-[#103D40] px-4 py-3 text-white">
        <div className="flex min-w-0 items-center gap-2.5">
          {selectedTable ? (
            <button
              type="button"
              onClick={() => setSelectedTable(null)}
              className="inline-flex h-9 items-center gap-1 rounded-xl bg-white/15 px-3 text-xs font-bold"
            >
              <ArrowLeft className="h-4 w-4" />
              Mesas
            </button>
          ) : (
            <UtensilsCrossed className="h-5 w-5 shrink-0 text-[#F4A261]" />
          )}
          <div className="min-w-0">
            <div className="truncate text-sm font-extrabold">
              {selectedTable
                ? `Mesa #${selectedTable.number} · Captura de comanda`
                : `Restia Meseros · ${branchName || 'Salón'}`}
            </div>
            <div className="truncate text-[11px] text-white/75">
              {session?.user.fullName ?? 'Mesero'}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowSwitchModal(true)}
            className="inline-flex h-9 items-center gap-1 rounded-xl bg-white/15 px-2.5 text-xs font-bold hover:bg-white/25"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Cambiar</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setStoredToken(null);
              window.location.href = '/acceso';
            }}
            aria-label="Cerrar sesión"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 p-4">
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-[#9B1C1C]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-[#0B6640]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center rounded-2xl border border-[#DFE5E8] bg-white p-12 text-xs text-[#48606A]">
            <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
            Cargando tus mesas…
          </div>
        ) : !selectedTable ? (
          /* PANTALLA 1: SOLO MESAS AUTORIZADAS */
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h1 className="text-base font-extrabold text-[#162A32]">
                Tus mesas ({authorizedTables.length})
              </h1>
              <button
                type="button"
                onClick={() => branchId && void loadWorkspace(branchId)}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs font-bold text-[#103D40]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Actualizar
              </button>
            </div>

            {authorizedTables.length === 0 ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center text-sm font-bold text-amber-900">
                Pide a tu encargado que te asigne una zona o estación.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {authorizedTables.map((t) => {
                  const badge = getTableBadge(t);
                  const draftCount = (draftsByTable[t.id] ?? []).reduce(
                    (s, l) => s + l.quantity,
                    0,
                  );
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSelectedTable(t);
                        setNotice(null);
                      }}
                      className={`flex min-h-[112px] flex-col items-start justify-between rounded-2xl border-2 p-4 text-left shadow-2xs transition active:scale-[0.98] ${badge.cardClass}`}
                    >
                      <div className="flex w-full items-center justify-between">
                        <span className="text-2xl font-black">#{t.number}</span>
                        <span className={`h-3 w-3 rounded-full ${badge.dotClass}`} />
                      </div>
                      <div className="w-full space-y-0.5">
                        <div className="text-xs font-extrabold">{badge.label}</div>
                        <div className="text-[11px] opacity-75">{t.capacity} personas</div>
                        {draftCount > 0 && (
                          <div className="mt-1 inline-block rounded bg-[#BD400D] px-1.5 py-0.5 text-[10px] font-bold text-white">
                            {draftCount} en borrador
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          /* PANTALLA 2: CATÁLOGO VISUAL + COMANDA (Tablet lado a lado / Celular barra inferior) */
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <section className="space-y-3 lg:col-span-7">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#48606A]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar platillo o bebida…"
                  className="h-11 w-full rounded-xl border border-[#DFE5E8] bg-white pl-9 pr-3 text-sm"
                />
              </div>

              <div className="flex gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId('all')}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold ${
                    selectedCategoryId === 'all'
                      ? 'bg-[#103D40] text-white'
                      : 'border border-[#DFE5E8] bg-white text-[#48606A]'
                  }`}
                >
                  Todos
                </button>
                {categories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(c.id)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold ${
                      selectedCategoryId === c.id
                        ? 'bg-[#103D40] text-white'
                        : 'border border-[#DFE5E8] bg-white text-[#48606A]'
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {filteredProducts.map((p) => {
                  const inDraft = currentDraft
                    .filter((l) => l.productId === p.id)
                    .reduce((s, l) => s + l.quantity, 0);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={!p.available}
                      onClick={() => handleTapProduct(p)}
                      className={`group flex flex-col overflow-hidden rounded-2xl border bg-white text-left shadow-2xs transition active:scale-[0.98] ${
                        p.available
                          ? 'border-[#DFE5E8] hover:border-[#103D40]'
                          : 'cursor-not-allowed border-[#DFE5E8] opacity-50'
                      }`}
                    >
                      <div className="relative h-28 w-full bg-[#EEF4F4]">
                        {p.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={p.imageUrl}
                            alt={p.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#48606A]/50">
                            <UtensilsCrossed className="h-7 w-7" />
                          </div>
                        )}
                        {inDraft > 0 && (
                          <span className="absolute right-2 top-2 rounded-full bg-[#BD400D] px-2 py-0.5 font-mono text-xs font-extrabold text-white shadow">
                            {inDraft}
                          </span>
                        )}
                        {!p.available && (
                          <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-xs font-extrabold uppercase text-white">
                            Agotado
                          </span>
                        )}
                      </div>
                      <div className="flex flex-1 flex-col justify-between p-2.5">
                        <div className="line-clamp-2 text-xs font-extrabold text-[#162A32]">
                          {p.name}
                        </div>
                        <div className="mt-1 font-mono text-xs font-black text-[#103D40]">
                          {formatMxn(p.basePriceCents)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Comanda fija a la derecha en tablet/escritorio */}
            <aside className="hidden lg:col-span-5 lg:block">
              <div className="sticky top-20 h-[calc(100vh-6rem)]">{renderComandaPanel()}</div>
            </aside>
          </div>
        )}
      </main>

      {/* Barra fija inferior en celular */}
      {selectedTable && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#DFE5E8] bg-white p-3 shadow-lg lg:hidden">
          <button
            type="button"
            onClick={() => setMobileComandaOpen(true)}
            className="flex h-12 w-full items-center justify-between rounded-xl bg-[#103D40] px-4 text-xs font-extrabold text-white"
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingBag className="h-4 w-4" />
              Ver comanda · {draftUnits} art.
            </span>
            <span className="font-mono text-sm">{formatMxn(draftTotalCents)}</span>
          </button>
        </div>
      )}

      {mobileComandaOpen && selectedTable && (
        <div className="fixed inset-0 z-40 flex flex-col justify-end bg-black/55 lg:hidden">
          <div className="h-[80vh] rounded-t-2xl bg-white p-2">
            <div className="mb-1 flex justify-end">
              <button
                type="button"
                onClick={() => setMobileComandaOpen(false)}
                className="rounded-lg px-3 py-1 text-xs font-bold text-[#48606A]"
              >
                Cerrar
              </button>
            </div>
            <div className="h-[calc(100%-2rem)]">{renderComandaPanel()}</div>
          </div>
        </div>
      )}

      {extrasProduct && (
        <ProductExtrasModal
          product={extrasProduct}
          basePriceCents={extrasProduct.basePriceCents}
          onClose={() => setExtrasProduct(null)}
          onConfirm={(sel) => {
            addDraftLine(sel, extrasProduct.name);
            setExtrasProduct(null);
          }}
        />
      )}

      {showSwitchModal && (
        <SwitchEmployeeModal
          currentUserName={session?.user.fullName ?? 'Mesero'}
          onClose={() => setShowSwitchModal(false)}
        />
      )}
    </div>
  );
}
