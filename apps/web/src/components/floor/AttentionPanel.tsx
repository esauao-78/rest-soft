'use client';

import { ArrowRight, BellRing, Clock, Users } from 'lucide-react';
import {
  calculateOrderTotalCents,
  formatMxn,
  type AreaDefinition,
  type DiningTable,
} from '@mesa-norte/contracts';
import { getAttentionTables } from '@/lib/floor-actions';
import { TABLE_STATUS_META } from './status-meta';

interface AttentionPanelProps {
  tables: readonly DiningTable[];
  areas: readonly AreaDefinition[];
  onSelectTable: (table: DiningTable) => void;
}

export function AttentionPanel({
  tables,
  areas,
  onSelectTable,
}: AttentionPanelProps) {
  const attentionTables = getAttentionTables(tables);
  const areaMap = new Map(areas.map((a) => [a.id, a.name]));

  const cuentaCount = tables.filter((t) => t.status === 'cuenta_solicitada').length;
  const ocupadasCount = tables.filter((t) => t.status === 'ocupada').length;
  const libresCount = tables.filter((t) => t.status === 'libre').length;

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="border-b border-[#DFE5E8] p-4">
        <div className="flex items-center gap-2 text-[#103D40]">
          <BellRing className="h-5 w-5 shrink-0" aria-hidden="true" />
          <h2 className="text-base font-bold text-[#162A32]">
            Mesas que requieren atención
          </h2>
        </div>
        <p className="mt-1 text-sm text-[#48606A]">
          Toca cualquier mesa para ver su consumo, editar el pedido o abrir una mesa libre.
        </p>

        {/* Resumen rápido */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-2.5 text-center">
            <div className="text-lg font-bold text-[#8C4300] tabular-nums">
              {cuentaCount}
            </div>
            <div className="text-xs font-medium text-[#48606A]">Cuenta</div>
          </div>
          <div className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-2.5 text-center">
            <div className="text-lg font-bold text-[#134B9A] tabular-nums">
              {ocupadasCount}
            </div>
            <div className="text-xs font-medium text-[#48606A]">Ocupadas</div>
          </div>
          <div className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-2.5 text-center">
            <div className="text-lg font-bold text-[#0B6640] tabular-nums">
              {libresCount}
            </div>
            <div className="text-xs font-medium text-[#48606A]">Libres</div>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {attentionTables.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DFE5E8] bg-[#F6F7F9] p-6 text-center">
            <p className="text-sm font-semibold text-[#162A32]">
              Todas las mesas están libres
            </p>
            <p className="mt-1 text-sm text-[#48606A]">
              Selecciona una mesa en el plano o la lista para recibir comensales.
            </p>
          </div>
        ) : (
          <ul className="space-y-2.5" aria-label="Listado de mesas con actividad">
            {attentionTables.map((table) => {
              const meta = TABLE_STATUS_META[table.status];
              const StatusIcon = meta.icon;
              const total = calculateOrderTotalCents(table);
              const areaName = areaMap.get(table.areaId) ?? table.areaId;

              return (
                <li key={table.id}>
                  <button
                    type="button"
                    onClick={() => onSelectTable(table)}
                    className={`flex min-h-[68px] w-full items-center justify-between gap-3 rounded-xl border p-3 text-left transition-colors ${meta.cardBorder} ${meta.cardAccentBg} hover:border-[#103D40] hover:bg-white`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-[#162A32] tabular-nums">
                          Mesa {table.number}
                        </span>
                        <span className="text-xs text-[#48606A]">· {areaName}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-semibold ${meta.badgeBg} ${meta.badgeText} ${meta.badgeBorder}`}
                        >
                          <StatusIcon className="h-3 w-3" aria-hidden="true" />
                          {meta.label}
                        </span>
                        {table.elapsedMinutes !== null && (
                          <span className="inline-flex items-center gap-1 text-xs text-[#48606A] tabular-nums">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {table.elapsedMinutes} min
                          </span>
                        )}
                        {table.guests > 0 && (
                          <span className="inline-flex items-center gap-1 text-xs text-[#48606A] tabular-nums">
                            <Users className="h-3 w-3" aria-hidden="true" />
                            {table.guests}
                          </span>
                        )}
                      </div>
                      {table.status === 'reservada' && table.reservation && (
                        <p className="mt-1 truncate text-xs text-[#5B21B6]">
                          {table.reservation.timeLabel} · {table.reservation.guestName}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {table.status !== 'reservada' && (
                        <span className="text-sm font-bold text-[#162A32] tabular-nums">
                          {formatMxn(total)}
                        </span>
                      )}
                      <ArrowRight
                        className="h-4 w-4 text-[#48606A]"
                        aria-hidden="true"
                      />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
