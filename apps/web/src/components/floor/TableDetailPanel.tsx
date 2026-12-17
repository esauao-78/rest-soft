'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  Clock,
  Minus,
  Pencil,
  Plus,
  Receipt,
  Search,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  calculateOrderTotalCents,
  calculateSubtotalCents,
  formatMxn,
  type DiningTable,
  type ProductCatalogItem,
} from '@mesa-norte/contracts';
import { TABLE_STATUS_META } from './status-meta';

interface TableDetailPanelProps {
  table: DiningTable;
  areaName: string;
  catalog: readonly ProductCatalogItem[];
  waiters: readonly string[];
  isMobileSheet?: boolean;
  onClose: () => void;
  onOpenTable: (tableId: string, guests: number, waiterName: string) => string | null;
  onUpdateGuests: (tableId: string, guests: number) => string | null;
  onAddProduct: (tableId: string, product: ProductCatalogItem, note?: string) => void;
  onChangeItemQty: (tableId: string, itemId: string, delta: number) => void;
  onRemoveItem: (tableId: string, itemId: string) => void;
  onUpdateItemNote: (tableId: string, itemId: string, note: string) => void;
  onRequestCheck: (tableId: string) => string | null;
  onReopenToOccupied: (tableId: string) => void;
  onReleaseTable: (tableId: string) => void;
}

type CatalogCategory = 'Todos' | ProductCatalogItem['category'];

export function TableDetailPanel({
  table,
  areaName,
  catalog,
  waiters,
  isMobileSheet = false,
  onClose,
  onOpenTable,
  onUpdateGuests,
  onAddProduct,
  onChangeItemQty,
  onRemoveItem,
  onUpdateItemNote,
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
  const [catalogCategory, setCatalogCategory] = useState<CatalogCategory>('Todos');

  // Estado local para edición de nota por partida
  const [editingNoteItemId, setEditingNoteItemId] = useState<string | null>(null);
  const [draftNoteValue, setDraftNoteValue] = useState('');

  // Sincronizar cuando cambia la mesa seleccionada
  useEffect(() => {
    setGuestInput(String(table.reservation?.partySize ?? 2));
    setSelectedWaiter(table.waiterName ?? waiters[0] ?? 'Carlos Vega');
    setFormError(null);
    setShowCatalog(false);
    setCatalogSearch('');
    setCatalogCategory('Todos');
    setEditingNoteItemId(null);
  }, [table.id, table.reservation?.partySize, table.waiterName, waiters]);

  const subtotalCents = calculateSubtotalCents(table.orderItems);
  const totalCents = calculateOrderTotalCents(table);
  const suggestedTipCents = Math.round(totalCents * 0.1);
  const totalItemsCount = table.orderItems.reduce((sum, i) => sum + i.quantity, 0);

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
      <div className="flex-1 overflow-y-auto p-4">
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
                  Liberar reserva (Demo)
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
                  {(['Todos', 'Sushi y Rollos', 'Mariscos', 'Bebidas'] as const).map(
                    (cat) => (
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
                    ),
                  )}
                </div>

                <ul className="mt-2.5 max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
                  {filteredCatalog.length === 0 ? (
                    <li className="rounded-lg bg-white p-3 text-center text-xs text-[#48606A]">
                      Sin productos que coincidan con «{catalogSearch}».
                    </li>
                  ) : (
                    filteredCatalog.map((prod) => (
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
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onAddProduct(table.id, prod);
                            setFormError(null);
                          }}
                          aria-label={`Agregar ${prod.name}`}
                          className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl bg-[#BD400D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#9F350A]"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          Agregar
                        </button>
                      </li>
                    ))
                  )}
                </ul>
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

            {/* Resumen financiero con propina separada */}
            <div className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3.5 text-sm tabular-nums">
              <div className="flex justify-between text-[#48606A]">
                <span>Subtotal</span>
                <span className="font-medium text-[#162A32]">
                  {formatMxn(subtotalCents)}
                </span>
              </div>
              <div className="mt-1 flex justify-between text-[#48606A]">
                <span>Descuentos</span>
                <span className="font-medium text-[#162A32]">
                  {formatMxn(table.discountCents)}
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
                <span>Saldo pendiente (Demo)</span>
                <span>{formatMxn(totalCents)}</span>
              </div>
            </div>

            {table.status === 'cuenta_solicitada' && (
              <div className="rounded-xl border border-[#F5C065] bg-[#FFFBF2] p-3 text-xs text-[#8C4300]">
                <strong>Cuenta solicitada (Demostración):</strong> En la Fase 06 se habilitará el cobro en efectivo/tarjeta y el cierre de caja.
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
            Solicitar cuenta (Demo)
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
