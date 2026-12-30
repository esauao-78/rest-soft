'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  Clock,
  Minus,
  Pencil,
  Percent,
  Plus,
  Receipt,
  Search,
  Sparkles,
  Tag,
  TicketPercent,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  calculateDiscountCents,
  couponNeedsCheckout,
  calculateOrderTotalCents,
  calculateSubtotalCents,
  formatMxn,
  type AppliedBenefit,
  type DemoCoupon,
  type DemoPromotion,
  type DiningTable,
  type ProductCatalogItem,
  promotionRequiresManager,
  benefitOfPromotion,
  isPromotionActiveOnDate,
  pendingGifts,
} from '@mesa-norte/contracts';
import { TABLE_STATUS_META } from './status-meta';

interface TableDetailPanelProps {
  table: DiningTable;
  areaName: string;
  catalog: readonly ProductCatalogItem[];
  waiters: readonly string[];
  coupons?: readonly DemoCoupon[];
  promotions?: readonly DemoPromotion[];
  isMobileSheet?: boolean;
  /** Descuentos manuales; cupones y promociones configurados siempre se pueden usar */
  canApplyManualDiscount?: boolean;
  onClose: () => void;
  onOpenTable: (tableId: string, guests: number, waiterName: string) => string | null;
  onUpdateGuests: (tableId: string, guests: number) => string | null;
  onAddProduct: (tableId: string, product: ProductCatalogItem, note?: string) => void;
  onChangeItemQty: (tableId: string, itemId: string, delta: number) => void;
  onRemoveItem: (tableId: string, itemId: string) => void;
  onUpdateItemNote: (tableId: string, itemId: string, note: string) => void;
  onApplyBenefit: (tableId: string, benefit: AppliedBenefit) => string | null;
  onRemoveBenefit: (tableId: string) => void;
  onRequestCheck: (tableId: string) => string | null;
  onReopenToOccupied: (tableId: string) => void;
  onReleaseTable: (tableId: string) => void;
}

export function TableDetailPanel({
  table,
  areaName,
  catalog,
  waiters,
  coupons = [],
  promotions = [],
  isMobileSheet = false,
  canApplyManualDiscount = true,
  onClose,
  onOpenTable,
  onUpdateGuests,
  onAddProduct,
  onChangeItemQty,
  onRemoveItem,
  onUpdateItemNote,
  onApplyBenefit,
  onRemoveBenefit,
  onRequestCheck,
  onReopenToOccupied,
  onReleaseTable,
}: TableDetailPanelProps) {
  const meta = TABLE_STATUS_META[table.status];
  const StatusIcon = meta.icon;

  // Estado local del formulario de apertura
  const [guestInput, setGuestInput] = useState<string>(
    String(table.reservation?.partySize ?? 2),
  );
  const [selectedWaiter, setSelectedWaiter] = useState<string>(
    table.waiterName ?? waiters[0] ?? 'Carlos Vega',
  );
  const [formError, setFormError] = useState<string | null>(null);

  // Estado local del selector de catálogo
  const [showCatalog, setShowCatalog] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategory, setCatalogCategory] = useState<string>('Todos');

  // Selector inline de variantes y extras al ordenar un producto en mesa
  const [customizingProduct, setCustomizingProduct] =
    useState<ProductCatalogItem | null>(null);
  const [pickedVariantId, setPickedVariantId] = useState<string | null>(null);
  const [pickedExtraIds, setPickedExtraIds] = useState<string[]>([]);
  const [pickedCustomNote, setPickedCustomNote] = useState('');
  const [customizerError, setCustomizerError] = useState<string | null>(null);

  // Estado local para edición de nota por partida
  const [editingNoteItemId, setEditingNoteItemId] = useState<string | null>(null);
  const [draftNoteValue, setDraftNoteValue] = useState('');

  // Estado local para descuentos, cupones y promociones
  const [showBenefitPanel, setShowBenefitPanel] = useState(false);
  const [benefitTab, setBenefitTab] = useState<'descuento' | 'cupon' | 'promocion'>(
    canApplyManualDiscount ? 'descuento' : 'cupon',
  );
  const [customPercent, setCustomPercent] = useState('10');
  const [customAmountPesos, setCustomAmountPesos] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [benefitError, setBenefitError] = useState<string | null>(null);

  // Sincronizar cuando cambia la mesa seleccionada
  useEffect(() => {
    setGuestInput(String(table.reservation?.partySize ?? 2));
    setSelectedWaiter(table.waiterName ?? waiters[0] ?? 'Carlos Vega');
    setFormError(null);
    setShowCatalog(false);
    setCatalogSearch('');
    setCatalogCategory('Todos');
    setCustomizingProduct(null);
    setCustomizerError(null);
    setEditingNoteItemId(null);
    setShowBenefitPanel(false);
    setBenefitError(null);
    setCouponInput('');
  }, [table.id, table.reservation?.partySize, table.waiterName, waiters]);

  const subtotalCents = calculateSubtotalCents(table.orderItems);
  const discountCents = calculateDiscountCents(table);
  const totalCents = calculateOrderTotalCents(table);
  const suggestedTipCents = Math.round(totalCents * 0.1);
  const totalItemsCount = table.orderItems.reduce((sum, i) => sum + i.quantity, 0);

  const catalogCategories = useMemo(() => {
    const unique = Array.from(new Set(catalog.map((c) => c.category)));
    return ['Todos', ...unique];
  }, [catalog]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return catalog.filter((item) => {
      const matchesCat =
        catalogCategory === 'Todos' || item.category === catalogCategory;
      const matchesQuery =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [catalog, catalogCategory, catalogSearch]);

  /** Regalos que la cuenta ya ganó y todavía no se agregan */
  const giftNotices = promotions.flatMap((promo) => {
    const chosen =
      table.appliedBenefit?.label === promo.label || (!table.appliedBenefit && promo.autoApply);
    const product = catalog.find((c) => c.id === promo.gift?.productId);
    const name = promo.gift?.name ?? product?.name;
    if (!chosen || !name || !isPromotionActiveOnDate(promo)) return [];
    const quantity = pendingGifts(table.orderItems, promo);
    return quantity > 0 ? [{ promo, quantity, product, name }] : [];
  });

  const startCustomizeOrAdd = (prod: ProductCatalogItem) => {
    const hasOptions =
      (prod.variants && prod.variants.length > 0) ||
      (prod.modifierGroups && prod.modifierGroups.length > 0);
    if (!hasOptions) {
      onAddProduct(table.id, prod);
      setFormError(null);
      return;
    }
    setCustomizingProduct(prod);
    setPickedVariantId(prod.variants?.[0]?.id ?? null);
    setPickedExtraIds([]);
    setPickedCustomNote('');
    setCustomizerError(null);
  };

  const confirmCustomizedProduct = () => {
    if (!customizingProduct) return;
    let totalCents = customizingProduct.priceCents;
    const noteParts: string[] = [];

    if (pickedVariantId && customizingProduct.variants) {
      const variant = customizingProduct.variants.find((v) => v.id === pickedVariantId);
      if (variant) {
        totalCents += variant.priceDeltaCents;
        if (variant.priceDeltaCents !== 0 || customizingProduct.variants.length > 1) {
          noteParts.push(variant.name);
        }
      }
    }

    const selectedSet = new Set(pickedExtraIds);
    for (const group of customizingProduct.modifierGroups ?? []) {
      const chosen = group.options.filter((o) => selectedSet.has(o.id));
      const minRequired = group.required ? Math.max(1, group.minSelect) : group.minSelect;
      if (chosen.length < minRequired) {
        setCustomizerError(
          `Selecciona al menos ${minRequired} opción(es) en «${group.name}».`,
        );
        return;
      }
      if (chosen.length > group.maxSelect) {
        setCustomizerError(
          `Solo puedes elegir máximo ${group.maxSelect} extra(s) en «${group.name}».`,
        );
        return;
      }
      for (const opt of chosen) {
        totalCents += opt.priceCents;
        noteParts.push(opt.priceCents > 0 ? `+ ${opt.name}` : opt.name);
      }
    }

    if (pickedCustomNote.trim()) {
      noteParts.push(pickedCustomNote.trim());
    }

    onAddProduct(
      table.id,
      {
        ...customizingProduct,
        priceCents: Math.max(0, totalCents),
        minPriceCents: customizingProduct.priceCents,
      },
      noteParts.join(' · '),
    );
    setCustomizingProduct(null);
    setCustomizerError(null);
    setFormError(null);
  };

  const previewCustomizedTotalCents = useMemo(() => {
    if (!customizingProduct) return 0;
    let total = customizingProduct.priceCents;
    if (pickedVariantId && customizingProduct.variants) {
      const v = customizingProduct.variants.find((item) => item.id === pickedVariantId);
      if (v) total += v.priceDeltaCents;
    }
    const selectedSet = new Set(pickedExtraIds);
    for (const group of customizingProduct.modifierGroups ?? []) {
      for (const opt of group.options) {
        if (selectedSet.has(opt.id)) total += opt.priceCents;
      }
    }
    return Math.max(0, total);
  }, [customizingProduct, pickedVariantId, pickedExtraIds]);

  const handleOpenSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(guestInput, 10);
    if (Number.isNaN(parsed) || parsed <= 0) {
      setFormError('Ingresa al menos 1 persona para abrir la mesa.');
      return;
    }
    const err = onOpenTable(table.id, parsed, selectedWaiter);
    if (err) {
      setFormError(err);
    } else {
      setFormError(null);
    }
  };

  const handleRequestCheck = () => {
    const err = onRequestCheck(table.id);
    if (err) {
      setFormError(err);
    } else {
      setFormError(null);
    }
  };

  const adjustGuestInput = (delta: number) => {
    const current = Number.parseInt(guestInput, 10);
    const base = Number.isNaN(current) ? 0 : current;
    const next = Math.max(0, Math.min(20, base + delta));
    setGuestInput(String(next));
    if (next > 0) setFormError(null);
  };

  return (
    <div className="flex h-full flex-col bg-white">
      {/* Encabezado fijo del panel */}
      <div className="flex items-center justify-between gap-2 border-b border-[#DFE5E8] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {isMobileSheet && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Volver a mesas"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DFE5E8] text-[#162A32] hover:bg-[#F6F7F9]"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-[#162A32] tabular-nums">
                Mesa {table.number}
              </h2>
              <span className="rounded-md bg-[#F0F3F5] px-2 py-0.5 text-xs font-medium text-[#48606A]">
                {areaName}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold ${meta.badgeBg} ${meta.badgeText} ${meta.badgeBorder}`}
              >
                <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
                {meta.label}
              </span>
              <span className="text-xs text-[#48606A] tabular-nums">
                Cap. {table.capacity}
              </span>
            </div>
          </div>
        </div>

        {!isMobileSheet && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar detalle de mesa"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#48606A] hover:bg-[#F6F7F9]"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Cuerpo desplazable */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5">
        {formError && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3 text-sm font-medium text-[#9B1C1C]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{formError}</span>
          </div>
        )}

        {/* ESTADO: LIBRE o RESERVADA */}
        {(table.status === 'libre' || table.status === 'reservada') && (
          <form id="open-table-form" onSubmit={handleOpenSubmit} className="space-y-4">
            {table.status === 'reservada' && table.reservation && (
              <div className="rounded-xl border border-[#C4B5FD] bg-[#FAF8FF] p-3.5">
                <div className="flex items-center gap-2 text-sm font-bold text-[#5B21B6]">
                  <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Reserva · {table.reservation.timeLabel}</span>
                </div>
                <p className="mt-1 text-sm font-semibold text-[#162A32]">
                  {table.reservation.guestName} ({table.reservation.partySize} personas)
                </p>
                {table.reservation.note && (
                  <p className="mt-1 text-xs text-[#48606A]">{table.reservation.note}</p>
                )}
              </div>
            )}

            <div>
              <label
                htmlFor="guests-input"
                className="block text-sm font-semibold text-[#162A32]"
              >
                Número de personas
              </label>
              <p className="mt-0.5 text-xs text-[#48606A]">
                Capacidad sugerida de la mesa: {table.capacity} personas.
              </p>

              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => adjustGuestInput(-1)}
                  aria-label="Disminuir personas"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DFE5E8] bg-white text-[#162A32] hover:bg-[#F6F7F9]"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <input
                  id="guests-input"
                  type="number"
                  min={0}
                  max={20}
                  inputMode="numeric"
                  value={guestInput}
                  onChange={(e) => {
                    setGuestInput(e.target.value);
                    setFormError(null);
                  }}
                  className="h-11 w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-center text-base font-bold text-[#162A32] tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => adjustGuestInput(1)}
                  aria-label="Aumentar personas"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DFE5E8] bg-white text-[#162A32] hover:bg-[#F6F7F9]"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="waiter-select"
                className="block text-sm font-semibold text-[#162A32]"
              >
                Mesero responsable
              </label>
              <select
                id="waiter-select"
                value={selectedWaiter}
                onChange={(e) => setSelectedWaiter(e.target.value)}
                className="mt-2 h-11 w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm font-medium text-[#162A32]"
              >
                {waiters.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </div>

            {table.status === 'reservada' && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => onReleaseTable(table.id)}
                  className="min-h-[44px] w-full rounded-xl border border-[#DFE5E8] bg-white px-4 py-2.5 text-sm font-semibold text-[#48606A] hover:bg-[#F6F7F9]"
                >
                  Liberar reserva
                </button>
              </div>
            )}
          </form>
        )}

        {/* ESTADO: OCUPADA o CUENTA SOLICITADA */}
        {(table.status === 'ocupada' || table.status === 'cuenta_solicitada') && (
          <div className="space-y-4">
            {/* Metadatos de la sesión */}
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-sm">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 shrink-0 text-[#103D40]" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-[#48606A]">Responsable</div>
                  <div className="truncate font-semibold text-[#162A32]">
                    {table.waiterName ?? 'Sin asignar'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 shrink-0 text-[#103D40]" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-[#48606A]">Tiempo</div>
                  <div className="font-semibold text-[#162A32] tabular-nums">
                    {table.elapsedMinutes ?? 1} min
                  </div>
                </div>
              </div>

              <div className="col-span-2 flex items-center justify-between border-t border-[#DFE5E8] pt-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#162A32]">
                  <Users className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                  <span>Personas en mesa</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Restar una persona"
                    disabled={table.guests <= 1}
                    onClick={() => {
                      const err = onUpdateGuests(table.id, table.guests - 1);
                      if (err) setFormError(err);
                    }}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#DFE5E8] bg-white text-[#162A32] hover:bg-[#F6F7F9] disabled:opacity-40"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="w-7 text-center text-sm font-bold tabular-nums">
                    {table.guests}
                  </span>
                  <button
                    type="button"
                    aria-label="Sumar una persona"
                    onClick={() => {
                      const err = onUpdateGuests(table.id, table.guests + 1);
                      if (err) setFormError(err);
                    }}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#DFE5E8] bg-white text-[#162A32] hover:bg-[#F6F7F9]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Botón toggle catálogo rápido */}
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#162A32] tabular-nums">
                Pedido borrador ({totalItemsCount})
              </h3>
              <button
                type="button"
                onClick={() => setShowCatalog((prev) => !prev)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#103D40] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B2D30]"
              >
                {showCatalog ? (
                  <>
                    <X className="h-4 w-4" aria-hidden="true" />
                    Cerrar menú
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Agregar producto
                  </>
                )}
              </button>
            </div>

            {/* Catálogo rápido desplegable */}
            {showCatalog && (
              <div className="rounded-xl border border-[#103D40]/25 bg-[#F6F7F9] p-3">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#48606A]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Buscar platillo o bebida..."
                    aria-label="Buscar producto en el catálogo"
                    className="h-11 w-full rounded-xl border border-[#DFE5E8] bg-white pl-9 pr-3 text-sm text-[#162A32]"
                  />
                </div>

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {catalogCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCatalogCategory(cat)}
                      className={`min-h-[36px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                        catalogCategory === cat
                          ? 'bg-[#103D40] text-white'
                          : 'border border-[#DFE5E8] bg-white text-[#162A32] hover:bg-[#EEF2F4]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                {/* Selector de variantes y extras cuando el producto tiene modificadores */}
                {customizingProduct ? (
                  <div className="mt-3 space-y-3 rounded-xl border border-[#103D40]/30 bg-white p-3">
                    <div className="flex items-start justify-between gap-2 border-b border-[#F0F3F5] pb-2">
                      <div>
                        <div className="text-sm font-bold text-[#162A32]">
                          Personalizar: {customizingProduct.name}
                        </div>
                        <div className="text-xs text-[#48606A] tabular-nums">
                          Base: {formatMxn(customizingProduct.priceCents)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCustomizingProduct(null)}
                        aria-label="Cancelar personalización"
                        className="rounded-lg p-1 text-[#48606A] hover:bg-[#F6F7F9]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    {customizerError && (
                      <div
                        role="alert"
                        className="rounded-lg border border-[#F5B5B5] bg-[#FFF2F2] px-2.5 py-2 text-xs font-semibold text-[#9B1C1C]"
                      >
                        {customizerError}
                      </div>
                    )}

                    {customizingProduct.variants &&
                      customizingProduct.variants.length > 0 && (
                        <div>
                          <span className="block text-[11px] font-bold uppercase text-[#48606A]">
                            Variante
                          </span>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {customizingProduct.variants.map((v) => (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() => setPickedVariantId(v.id)}
                                className={`min-h-[36px] rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                                  pickedVariantId === v.id
                                    ? 'border-[#103D40] bg-[#103D40] text-white'
                                    : 'border-[#DFE5E8] bg-[#F6F7F9] text-[#162A32]'
                                }`}
                              >
                                {v.name}{' '}
                                {v.priceDeltaCents !== 0
                                  ? `(${v.priceDeltaCents > 0 ? '+' : ''}${formatMxn(v.priceDeltaCents)})`
                                  : ''}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                    {(customizingProduct.modifierGroups ?? []).map((group) => (
                      <div key={group.id}>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold uppercase text-[#48606A]">
                            {group.name}
                          </span>
                          <span className="font-semibold text-[#103D40]">
                            {group.required ? 'Obligatorio' : 'Opcional'} · Máx.{' '}
                            {group.maxSelect}
                          </span>
                        </div>
                        <div className="mt-1.5 space-y-1">
                          {group.options.map((opt) => {
                            const checked = pickedExtraIds.includes(opt.id);
                            return (
                              <label
                                key={opt.id}
                                className="flex min-h-[38px] cursor-pointer items-center justify-between rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 py-1.5 text-xs"
                              >
                                <span className="flex items-center gap-2">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      setPickedExtraIds((prev) =>
                                        checked
                                          ? prev.filter((id) => id !== opt.id)
                                          : [...prev, opt.id],
                                      );
                                      setCustomizerError(null);
                                    }}
                                    className="h-4 w-4 accent-[#103D40]"
                                  />
                                  <span className="font-medium text-[#162A32]">
                                    {opt.name}
                                  </span>
                                </span>
                                <span className="font-bold tabular-nums text-[#162A32]">
                                  {opt.priceCents > 0
                                    ? `+${formatMxn(opt.priceCents)}`
                                    : 'Incluido'}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}

                    <input
                      type="text"
                      value={pickedCustomNote}
                      onChange={(e) => setPickedCustomNote(e.target.value)}
                      placeholder="Nota adicional para cocina (opcional)..."
                      className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
                    />

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setCustomizingProduct(null)}
                        className="min-h-[40px] rounded-lg border border-[#DFE5E8] px-3 py-1.5 text-xs font-semibold"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={confirmCustomizedProduct}
                        className="min-h-[40px] rounded-lg bg-[#BD400D] px-3.5 py-1.5 text-xs font-bold text-white tabular-nums hover:bg-[#9F350A]"
                      >
                        Agregar ({formatMxn(previewCustomizedTotalCents)})
                      </button>
                    </div>
                  </div>
                ) : (
                  <ul className="mt-2.5 max-h-72 space-y-2 overflow-y-auto pr-0.5">
                    {filteredCatalog.length === 0 ? (
                      <li className="rounded-lg bg-white p-3 text-center text-xs text-[#48606A]">
                        Sin productos que coincidan con «{catalogSearch}».
                      </li>
                    ) : (
                      filteredCatalog.map((prod) => {
                        const hasExtras =
                          (prod.variants && prod.variants.length > 0) ||
                          (prod.modifierGroups && prod.modifierGroups.length > 0);
                        return (
                          <li
                            key={prod.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-white p-2.5"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold text-[#162A32]">
                                {prod.name}
                              </div>
                              <div className="text-xs text-[#48606A] tabular-nums">
                                {prod.category} · {formatMxn(prod.priceCents)}
                                {hasExtras && (
                                  <span className="ml-1.5 rounded bg-[#EAF2FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#134B9A]">
                                    Con extras
                                  </span>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => startCustomizeOrAdd(prod)}
                              aria-label={`Agregar ${prod.name}`}
                              className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl bg-[#BD400D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#9F350A]"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{hasExtras ? 'Extras / +' : 'Agregar'}</span>
                            </button>
                          </li>
                        );
                      })
                    )}
                  </ul>
                )}
              </div>
            )}

            {/* Lista de partidas del pedido */}
            {table.orderItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#DFE5E8] bg-[#F6F7F9] p-5 text-center">
                <p className="text-sm font-semibold text-[#162A32]">
                  Aún no hay productos en esta mesa
                </p>
                <p className="mt-1 text-xs text-[#48606A]">
                  Usa «Agregar producto» para capturar el pedido en borrador.
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5" aria-label="Productos en la mesa">
                {table.orderItems.map((item) => {
                  const isEditingNote = editingNoteItemId === item.id;
                  const lineTotal = item.unitPriceCents * item.quantity;

                  return (
                    <li
                      key={item.id}
                      className="rounded-xl border border-[#DFE5E8] bg-white p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#162A32]">
                            {item.name}
                          </div>
                          <div className="text-xs text-[#48606A] tabular-nums">
                            {formatMxn(item.unitPriceCents)} c/u
                          </div>
                        </div>
                        <div className="text-right text-sm font-bold text-[#162A32] tabular-nums">
                          {formatMxn(lineTotal)}
                        </div>
                      </div>

                      {/* Nota / Modificador */}
                      {isEditingNote ? (
                        <div className="mt-2 flex items-center gap-1.5">
                          <input
                            type="text"
                            value={draftNoteValue}
                            onChange={(e) => setDraftNoteValue(e.target.value)}
                            placeholder="Ej. Sin aguacate, salsa aparte..."
                            aria-label={`Nota para ${item.name}`}
                            className="h-10 flex-1 rounded-lg border border-[#103D40] px-2.5 text-xs text-[#162A32]"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateItemNote(table.id, item.id, draftNoteValue.trim());
                              setEditingNoteItemId(null);
                            }}
                            className="h-10 rounded-lg bg-[#103D40] px-3 text-xs font-semibold text-white hover:bg-[#0B2D30]"
                          >
                            Guardar
                          </button>
                        </div>
                      ) : (
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          {item.note ? (
                            <span className="inline-flex items-center rounded-md bg-[#FFF5E0] px-2 py-0.5 text-xs font-medium text-[#8C4300]">
                              Nota: {item.note}
                            </span>
                          ) : (
                            <span className="text-xs text-[#48606A]">Sin nota</span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteItemId(item.id);
                              setDraftNoteValue(item.note);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[#103D40] hover:bg-[#F6F7F9]"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            {item.note ? 'Editar nota' : 'Agregar nota'}
                          </button>
                        </div>
                      )}

                      {/* Controles de cantidad y borrado */}
                      <div className="mt-2.5 flex items-center justify-between border-t border-[#F0F3F5] pt-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={`Quitar uno de ${item.name}`}
                            onClick={() => onChangeItemQty(table.id, item.id, -1)}
                            className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] text-[#162A32] hover:bg-[#E9EEF1]"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="w-7 text-center text-sm font-bold tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label={`Agregar uno más de ${item.name}`}
                            onClick={() => onChangeItemQty(table.id, item.id, 1)}
                            className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] text-[#162A32] hover:bg-[#E9EEF1]"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>

                        <button
                          type="button"
                          aria-label={`Eliminar ${item.name}`}
                          onClick={() => onRemoveItem(table.id, item.id)}
                          className="flex h-10 w-10 items-center justify-center rounded-lg text-[#9B1C1C] hover:bg-[#FFF2F2]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Sección Descuento, Cupón o Promociones */}
            <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-sm font-bold text-[#162A32]">
                  <Tag className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                  <span>Descuento, cupón o promoción</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowBenefitPanel((prev) => !prev);
                    setBenefitError(null);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#103D40]/30 bg-[#F0F7F7] px-2.5 py-1.5 text-xs font-semibold text-[#103D40] hover:bg-[#E1EFEF]"
                >
                  {showBenefitPanel ? 'Cerrar' : table.appliedBenefit ? 'Cambiar' : 'Aplicar'}
                </button>
              </div>

              {table.appliedBenefit && (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[#9AD8BC] bg-[#E8F7F0] px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-bold text-[#0B6640]">
                      {table.appliedBenefit.label}
                    </div>
                    <div className="text-[#0B6640]/85 tabular-nums">
                      Ahorro aplicado: −{formatMxn(discountCents)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveBenefit(table.id)}
                    aria-label="Quitar descuento o promoción"
                    className="min-h-[34px] shrink-0 rounded-lg bg-white px-2.5 py-1 font-semibold text-[#9B1C1C] ring-1 ring-[#F5B5B5] hover:bg-[#FFF2F2]"
                  >
                    Quitar
                  </button>
                </div>
              )}

              {giftNotices.map(({ promo, quantity, product, name }) => (
                <div
                  key={promo.id}
                  className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[#F5C26B] bg-[#FFFBEB] px-3 py-2 text-xs"
                >
                  <p className="min-w-0 font-semibold text-[#8C4300]">
                    {promo.label}: falta agregar {quantity} × {name} de regalo.
                  </p>
                  {product && (
                    <button
                      type="button"
                      onClick={() => startCustomizeOrAdd(product)}
                      className="min-h-[36px] shrink-0 rounded-lg bg-[#BD400D] px-2.5 font-semibold text-white hover:bg-[#9F350A]"
                    >
                      Agregar regalo
                    </button>
                  )}
                </div>
              ))}

              {showBenefitPanel && (
                <div className="mt-3 space-y-3 border-t border-[#F0F3F5] pt-3">
                  {/* Pestañas Descuento / Cupón / Promociones */}
                  <div
                    role="tablist"
                    aria-label="Tipo de beneficio"
                    className={`grid gap-1 rounded-xl bg-[#F6F7F9] p-1 ${canApplyManualDiscount ? 'grid-cols-3' : 'grid-cols-2'}`}
                  >
                    {canApplyManualDiscount && (<button
                      type="button"
                      role="tab"
                      aria-selected={benefitTab === 'descuento'}
                      onClick={() => {
                        setBenefitTab('descuento');
                        setBenefitError(null);
                      }}
                      className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg text-xs font-semibold ${
                        benefitTab === 'descuento'
                          ? 'bg-[#103D40] text-white'
                          : 'text-[#162A32] hover:bg-white'
                      }`}
                    >
                      <Percent className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Descuento</span>
                    </button>)}
                    <button
                      type="button"
                      role="tab"
                      aria-selected={benefitTab === 'cupon'}
                      onClick={() => {
                        setBenefitTab('cupon');
                        setBenefitError(null);
                      }}
                      className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg text-xs font-semibold ${
                        benefitTab === 'cupon'
                          ? 'bg-[#103D40] text-white'
                          : 'text-[#162A32] hover:bg-white'
                      }`}
                    >
                      <TicketPercent className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Cupón</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={benefitTab === 'promocion'}
                      onClick={() => {
                        setBenefitTab('promocion');
                        setBenefitError(null);
                      }}
                      className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg text-xs font-semibold ${
                        benefitTab === 'promocion'
                          ? 'bg-[#103D40] text-white'
                          : 'text-[#162A32] hover:bg-white'
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Promos</span>
                    </button>
                  </div>

                  {benefitError && (
                    <div
                      role="alert"
                      className="rounded-lg border border-[#F5B5B5] bg-[#FFF2F2] px-2.5 py-2 text-xs font-medium text-[#9B1C1C]"
                    >
                      {benefitError}
                    </div>
                  )}

                  {/* TAB: DESCUENTO MANUAL */}
                  {canApplyManualDiscount && benefitTab === 'descuento' && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        {[5, 10, 15, 20].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => {
                              const err = onApplyBenefit(table.id, {
                                type: 'descuento_porcentaje',
                                label: `Descuento ${pct}%`,
                                percent: pct,
                              });
                              if (err) setBenefitError(err);
                              else setShowBenefitPanel(false);
                            }}
                            className="min-h-[38px] flex-1 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 py-1.5 text-xs font-bold text-[#162A32] tabular-nums hover:border-[#103D40] hover:bg-white"
                          >
                            {pct}%
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={customPercent}
                            onChange={(e) => setCustomPercent(e.target.value)}
                            aria-label="Porcentaje de descuento"
                            placeholder="% ej. 12"
                            className="h-10 w-full rounded-lg border border-[#DFE5E8] px-2.5 text-xs font-semibold text-[#162A32] tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const pct = Number.parseFloat(customPercent);
                              const err = onApplyBenefit(table.id, {
                                type: 'descuento_porcentaje',
                                label: `Descuento ${pct}%`,
                                percent: pct,
                              });
                              if (err) setBenefitError(err);
                              else setShowBenefitPanel(false);
                            }}
                            className="h-10 shrink-0 rounded-lg bg-[#103D40] px-2.5 text-xs font-semibold text-white hover:bg-[#0B2D30]"
                          >
                            Aplicar %
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={1}
                            value={customAmountPesos}
                            onChange={(e) => setCustomAmountPesos(e.target.value)}
                            aria-label="Monto fijo de descuento en pesos"
                            placeholder="$ MXN"
                            className="h-10 w-full rounded-lg border border-[#DFE5E8] px-2.5 text-xs font-semibold text-[#162A32] tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const pesos = Number.parseFloat(customAmountPesos);
                              const cents = Math.round(pesos * 100);
                              const err = onApplyBenefit(table.id, {
                                type: 'descuento_fijo',
                                label: `Descuento fijo (${formatMxn(cents)})`,
                                fixedCents: cents,
                              });
                              if (err) setBenefitError(err);
                              else {
                                setCustomAmountPesos('');
                                setShowBenefitPanel(false);
                              }
                            }}
                            className="h-10 shrink-0 rounded-lg bg-[#103D40] px-2.5 text-xs font-semibold text-white hover:bg-[#0B2D30]"
                          >
                            Aplicar $
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB: CUPÓN */}
                  {benefitTab === 'cupon' && (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={couponInput}
                          onChange={(e) => {
                            setCouponInput(e.target.value.toUpperCase());
                            setBenefitError(null);
                          }}
                          placeholder="Código del cupón"
                          aria-label="Código de cupón"
                          className="h-10 flex-1 rounded-lg border border-[#DFE5E8] px-2.5 text-xs font-bold uppercase text-[#162A32]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const code = couponInput.trim().toUpperCase();
                            const match = coupons.find((c) => c.code === code);
                            if (!match) {
                              setBenefitError('No existe un cupón con ese código.');
                              return;
                            }
                            if (couponNeedsCheckout(match)) {
                              setBenefitError('Este cupón se aplica en Caja, al cobrar la cuenta.');
                              return;
                            }
                            const err = onApplyBenefit(table.id, {
                              type: 'cupon',
                              label: match.label,
                              code: match.code,
                              percent: match.percent,
                              fixedCents: match.fixedCents,
                            });
                            if (err) setBenefitError(err);
                            else {
                              setCouponInput('');
                              setShowBenefitPanel(false);
                            }
                          }}
                          className="h-10 shrink-0 rounded-lg bg-[#BD400D] px-3 text-xs font-bold text-white hover:bg-[#9F350A]"
                        >
                          Canjear
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {coupons.filter((c) => !couponNeedsCheckout(c)).map((c) => (
                          <button
                            key={c.code}
                            type="button"
                            onClick={() => {
                              const err = onApplyBenefit(table.id, {
                                type: 'cupon',
                                label: c.label,
                                code: c.code,
                                percent: c.percent,
                                fixedCents: c.fixedCents,
                              });
                              if (err) setBenefitError(err);
                              else setShowBenefitPanel(false);
                            }}
                            className="rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 py-1 text-[11px] font-semibold text-[#103D40] hover:border-[#103D40] hover:bg-white"
                          >
                            {c.code}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* TAB: PROMOCIONES */}
                  {benefitTab === 'promocion' && (
                    <ul className="space-y-1.5">
                      {promotions.map((promo) => (
                        <li
                          key={promo.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] p-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#162A32]">
                              {promo.label}
                            </div>
                            <div className="text-[11px] text-[#48606A]">
                              {promo.description}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={!canApplyManualDiscount && promotionRequiresManager(promo)}
                            onClick={() => {
                              const err = onApplyBenefit(table.id, benefitOfPromotion(promo));
                              if (err) setBenefitError(err);
                              else setShowBenefitPanel(false);
                            }}
                            className="min-h-[36px] shrink-0 rounded-lg bg-[#BD400D] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#9F350A] disabled:bg-[#DFE5E8] disabled:text-[#48606A]"
                          >
                            {!canApplyManualDiscount && promotionRequiresManager(promo)
                              ? 'En caja, con PIN'
                              : 'Aplicar'}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {/* Resumen financiero con propina separada */}
            <div className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3.5 text-sm tabular-nums">
              <div className="flex justify-between text-[#48606A]">
                <span>Subtotal</span>
                <span className="font-medium text-[#162A32]">
                  {formatMxn(subtotalCents)}
                </span>
              </div>
              <div className="mt-1 flex justify-between text-[#48606A]">
                <span>
                  Descuentos
                  {table.appliedBenefit ? ` (${table.appliedBenefit.label})` : ''}
                </span>
                <span
                  className={`font-semibold ${
                    discountCents > 0 ? 'text-[#0B6640]' : 'text-[#162A32]'
                  }`}
                >
                  {discountCents > 0 ? `−${formatMxn(discountCents)}` : formatMxn(0)}
                </span>
              </div>
              <div className="mt-1 flex justify-between text-xs text-[#48606A]">
                <span>Propina sugerida (10%, aparte)</span>
                <span>{formatMxn(suggestedTipCents)}</span>
              </div>
              <div className="mt-2.5 flex justify-between border-t border-[#DFE5E8] pt-2.5 text-base font-bold text-[#162A32]">
                <span>Total consumo</span>
                <span data-testid="table-detail-total">{formatMxn(totalCents)}</span>
              </div>
              <div className="mt-0.5 flex justify-between text-xs font-semibold text-[#48606A]">
                <span>Saldo pendiente</span>
                <span>{formatMxn(totalCents)}</span>
              </div>
            </div>

            {table.status === 'cuenta_solicitada' && (
              <div className="rounded-xl border border-[#F5C065] bg-[#FFFBF2] p-3 text-xs text-[#8C4300]">
                <strong>Cuenta solicitada.</strong> Cóbrala en Caja.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Acción principal fija al pie según estado */}
      <div className="border-t border-[#DFE5E8] bg-white p-4">
        {table.status === 'libre' && (
          <button
            type="submit"
            form="open-table-form"
            className="min-h-[48px] w-full rounded-xl bg-[#BD400D] px-4 py-3 text-sm font-bold text-white shadow-xs transition-colors hover:bg-[#9F350A]"
          >
            Abrir mesa
          </button>
        )}

        {table.status === 'reservada' && (
          <button
            type="submit"
            form="open-table-form"
            className="min-h-[48px] w-full rounded-xl bg-[#BD400D] px-4 py-3 text-sm font-bold text-white shadow-xs transition-colors hover:bg-[#9F350A]"
          >
            Sentar comensales y abrir mesa
          </button>
        )}

        {table.status === 'ocupada' && (
          <button
            type="button"
            onClick={handleRequestCheck}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#BD400D] px-4 py-3 text-sm font-bold text-white shadow-xs transition-colors hover:bg-[#9F350A]"
          >
            <Receipt className="h-4 w-4" aria-hidden="true" />
            Solicitar cuenta
          </button>
        )}

        {table.status === 'cuenta_solicitada' && (
          <button
            type="button"
            onClick={() => onReopenToOccupied(table.id)}
            className="min-h-[48px] w-full rounded-xl bg-[#103D40] px-4 py-3 text-sm font-bold text-white shadow-xs transition-colors hover:bg-[#0B2D30]"
          >
            Volver a ocupada
          </button>
        )}
      </div>
    </div>
  );
}
