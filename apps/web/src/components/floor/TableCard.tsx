'use client';

import { Clock, Users } from 'lucide-react';
import {
  calculateOrderTotalCents,
  formatMxn,
  type DiningTable,
} from '@mesa-norte/contracts';
import { TABLE_STATUS_META } from './status-meta';

interface TableCardProps {
  table: DiningTable;
  areaName: string;
  selected: boolean;
  viewMode: 'plano' | 'lista';
  showAreaBadge?: boolean;
  onSelect: (table: DiningTable) => void;
}

export function TableCard({
  table,
  areaName,
  selected,
  viewMode,
  showAreaBadge = false,
  onSelect,
}: TableCardProps) {
  const meta = TABLE_STATUS_META[table.status];
  const StatusIcon = meta.icon;
  const totalCents = calculateOrderTotalCents(table);
  const hasOrder = table.status === 'ocupada' || table.status === 'cuenta_solicitada';

  const shapeLabel =
    table.shape === 'round'
      ? 'Redonda'
      : table.shape === 'rectangle'
        ? 'Rectangular'
        : 'Cuadrada';

  if (viewMode === 'lista') {
    return (
      <button
        type="button"
        onClick={() => onSelect(table)}
        aria-pressed={selected}
        aria-label={`Mesa ${table.number}, ${areaName}, ${meta.label}, capacidad ${table.capacity} personas${hasOrder ? `, ${table.guests} ocupando, total ${formatMxn(totalCents)}` : ''}`}
        className={`group flex min-h-[76px] w-full items-center justify-between gap-3 rounded-xl border bg-white p-3.5 text-left transition-colors ${
          selected
            ? 'border-[#103D40] ring-2 ring-[#103D40]/25'
            : `${meta.cardBorder} hover:border-[#103D40]/60`
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl border font-bold tabular-nums ${meta.badgeBg} ${meta.badgeText} ${meta.badgeBorder} ${
              table.shape === 'round' ? 'rounded-full' : 'rounded-xl'
            }`}
          >
            <span className="text-[11px] font-medium uppercase leading-none opacity-80">
              Mesa
            </span>
            <span className="text-lg leading-tight">{table.number}</span>
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-semibold ${meta.badgeBg} ${meta.badgeText} ${meta.badgeBorder}`}
              >
                <StatusIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {meta.label}
              </span>
              {showAreaBadge && (
                <span className="rounded-md bg-[#F0F3F5] px-2 py-0.5 text-xs font-medium text-[#48606A]">
                  {areaName}
                </span>
              )}
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#48606A] tabular-nums">
              <span className="inline-flex items-center gap-1">
                <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {hasOrder
                  ? `${table.guests}/${table.capacity} pers.`
                  : `Cap. ${table.capacity}`}
              </span>
              {hasOrder && table.elapsedMinutes !== null && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {table.elapsedMinutes} min
                </span>
              )}
              {table.status === 'reservada' && table.reservation && (
                <span className="truncate text-xs font-medium text-[#5B21B6]">
                  {table.reservation.timeLabel} · {table.reservation.guestName} (
                  {table.reservation.partySize} pers.)
                </span>
              )}
              {hasOrder && table.waiterName && (
                <span className="truncate text-xs text-[#48606A]">
                  {table.waiterName}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="shrink-0 text-right tabular-nums">
          {hasOrder ? (
            <>
              <div className="text-base font-bold text-[#162A32]">
                {formatMxn(totalCents)}
              </div>
              <div className="text-xs text-[#48606A]">
                {table.orderItems.reduce((sum, item) => sum + item.quantity, 0)} art.
              </div>
            </>
          ) : (
            <span className="text-xs font-medium text-[#48606A]">
              {table.status === 'reservada' ? 'Ver reserva' : 'Abrir'}
            </span>
          )}
        </div>
      </button>
    );
  }

  // Vista Plano (posición fija en rejilla)
  return (
    <button
      type="button"
      onClick={() => onSelect(table)}
      aria-pressed={selected}
      aria-label={`Mesa ${table.number}, ${areaName}, ${meta.label}, ${shapeLabel}, capacidad ${table.capacity} personas${hasOrder ? `, ${table.guests} ocupando, ${table.elapsedMinutes ?? 0} minutos, total ${formatMxn(totalCents)}` : ''}`}
      className={`group relative flex min-h-[148px] w-full flex-col justify-between overflow-hidden rounded-xl border p-3.5 text-left transition-all ${
        selected
          ? 'border-[#103D40] bg-white shadow-md ring-2 ring-[#103D40]'
          : `${meta.cardBorder} ${meta.cardAccentBg} hover:border-[#103D40]/70 hover:bg-white hover:shadow-sm`
      }`}
    >
      {/* Barra superior de estado */}
      <span
        className={`absolute inset-x-0 top-0 h-1.5 ${meta.accentBar}`}
        aria-hidden="true"
      />

      {/* Encabezado de mesa */}
      <div className="flex items-start justify-between gap-2 pt-1">
        <div className="flex items-center gap-2">
          <span
            className={`flex h-10 w-10 shrink-0 items-center justify-center border text-lg font-bold tabular-nums ${meta.badgeBg} ${meta.badgeText} ${meta.badgeBorder} ${
              table.shape === 'round' ? 'rounded-full' : 'rounded-xl'
            }`}
          >
            {table.number}
          </span>
          <div className="min-w-0">
            <div className="text-xs font-medium text-[#48606A]">
              {showAreaBadge ? areaName : `Mesa ${table.number}`}
            </div>
            <div className="inline-flex items-center gap-1 text-xs font-semibold tabular-nums text-[#162A32]">
              <Users className="h-3.5 w-3.5 text-[#48606A]" aria-hidden="true" />
              {hasOrder ? `${table.guests}/${table.capacity}` : `Cap. ${table.capacity}`}
            </div>
          </div>
        </div>

        {hasOrder && table.elapsedMinutes !== null && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/90 px-2 py-0.5 text-xs font-semibold text-[#162A32] shadow-2xs ring-1 ring-[#DFE5E8] tabular-nums">
            <Clock className="h-3 w-3 text-[#48606A]" aria-hidden="true" />
            {table.elapsedMinutes}m
          </span>
        )}
      </div>

      {/* Estado con icono y texto */}
      <div className="mt-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-semibold ${meta.badgeBg} ${meta.badgeText} ${meta.badgeBorder}`}
        >
          <StatusIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{meta.label}</span>
        </span>
      </div>

      {/* Pie contextual */}
      <div className="mt-2.5 flex items-end justify-between gap-2 border-t border-[#DFE5E8]/80 pt-2">
        {hasOrder ? (
          <>
            <span className="truncate text-xs text-[#48606A]">
              {table.waiterName ?? 'Sin mesero'}
            </span>
            <span className="shrink-0 text-sm font-bold text-[#162A32] tabular-nums">
              {formatMxn(totalCents)}
            </span>
          </>
        ) : table.status === 'reservada' && table.reservation ? (
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-[#5B21B6]">
              {table.reservation.timeLabel} · {table.reservation.guestName}
            </div>
            <div className="text-[11px] text-[#48606A] tabular-nums">
              {table.reservation.partySize} personas
            </div>
          </div>
        ) : (
          <span className="text-xs text-[#48606A]">
            Lista para asignar
          </span>
        )}
      </div>
    </button>
  );
}
