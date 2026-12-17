'use client';

import { Clock, Plus, Trash2, Users } from 'lucide-react';
import {
  calculateOrderTotalCents,
  formatMxn,
  type AreaDefinition,
  type AreaId,
  type DiningTable,
  type TableShape,
} from '@mesa-norte/contracts';
import { TABLE_STATUS_META } from './status-meta';

export interface SelectedEmptyCell {
  areaId: AreaId;
  gridCol: number;
  gridRow: number;
}

interface FloorGridCanvasProps {
  area: AreaDefinition;
  /** Todas las mesas de esta sala (para saber qué casillas están ocupadas) */
  allAreaTables: readonly DiningTable[];
  /** Mesas que cumplen con los filtros actuales de búsqueda/estado */
  visibleTableIds: ReadonlySet<string>;
  selectedTableId: string | null;
  selectedEmptyCell: SelectedEmptyCell | null;
  draftPreview?: {
    number: string;
    shape: TableShape;
  } | null;
  isEditMode: boolean;
  movingTableId?: string | null;
  canDeleteArea?: boolean;
  onSelectTable: (table: DiningTable) => void;
  onSelectEmptyCell: (cell: SelectedEmptyCell) => void;
  onMoveTableByKey?: (table: DiningTable, dCol: number, dRow: number) => void;
  onDeleteArea?: (areaId: AreaId) => void;
}

const GRID_COLS = 6;

export function FloorGridCanvas({
  area,
  allAreaTables,
  visibleTableIds,
  selectedTableId,
  selectedEmptyCell,
  draftPreview,
  isEditMode,
  movingTableId = null,
  canDeleteArea = false,
  onSelectTable,
  onSelectEmptyCell,
  onMoveTableByKey,
  onDeleteArea,
}: FloorGridCanvasProps) {
  const defaultRows = area.id === 'terraza' ? 3 : 4;
  const maxTableRow = allAreaTables.reduce((max, t) => Math.max(max, t.gridRow), 0);
  const rows = Math.max(defaultRows, maxTableRow);

  const cellMap = new Map<string, DiningTable>();
  for (const table of allAreaTables) {
    cellMap.set(`${table.gridRow}-${table.gridCol}`, table);
  }

  const cells: Array<{ row: number; col: number }> = [];
  for (let row = 1; row <= rows; row += 1) {
    for (let col = 1; col <= GRID_COLS; col += 1) {
      cells.push({ row, col });
    }
  }

  return (
    <section
      aria-label={`Plano de ${area.name}`}
      className="rounded-xl border border-[#DFE5E8] bg-white p-2.5 shadow-2xs sm:p-3"
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wide text-[#162A32]">
            {area.name}
          </h2>
          <span className="rounded-md bg-[#F0F3F5] px-2 py-0.5 text-xs font-semibold text-[#48606A] tabular-nums">
            {allAreaTables.length} {allAreaTables.length === 1 ? 'mesa' : 'mesas'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <p className="text-xs text-[#48606A]">
            {isEditMode
              ? 'Modo edición activo: toca cualquier cuadro vacío (+) para crear mesa o una mesa para editarla.'
              : 'Toca una mesa para operar su pedido. Activa «Editar plano» para agregar o mover mesas.'}
          </p>
          {isEditMode && canDeleteArea && onDeleteArea && (
            <button
              type="button"
              onClick={() => onDeleteArea(area.id)}
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-[#F5B5B5] bg-[#FFF2F2] px-2.5 py-1 text-xs font-semibold text-[#9B1C1C] hover:bg-[#FEE4E4]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Eliminar sala</span>
            </button>
          )}
        </div>
      </div>

      {/* Contenedor desplazable internamente en pantallas angostas para no desbordar la página */}
      <div className="overflow-x-auto pb-1">
        <div
          className="grid min-w-[510px] border-l border-t border-[#E6ECEF] bg-[#FAFBFD]"
          style={{
            gridTemplateColumns: `repeat(${GRID_COLS}, minmax(84px, 1fr))`,
          }}
        >
          {cells.map(({ row, col }) => {
            const table = cellMap.get(`${row}-${col}`);
            const isSelectedEmpty =
              selectedEmptyCell?.areaId === area.id &&
              selectedEmptyCell.gridRow === row &&
              selectedEmptyCell.gridCol === col;

            // Casilla ocupada por una mesa
            if (table) {
              const isDimmed = !visibleTableIds.has(table.id);
              const isSelected = selectedTableId === table.id;
              const meta = TABLE_STATUS_META[table.status];
              const StatusIcon = meta.icon;
              const totalCents = calculateOrderTotalCents(table);
              const hasOrder =
                table.status === 'ocupada' || table.status === 'cuenta_solicitada';

              const isRound = table.shape === 'round';
              const sizeClasses =
                table.size === 'chica'
                  ? 'h-[70px] w-[70px]'
                  : table.size === 'grande'
                    ? 'h-[84px] w-[84px]'
                    : 'h-[78px] w-[78px]';

              return (
                <div
                  key={`${row}-${col}`}
                  className="flex min-h-[96px] items-center justify-center border-b border-r border-[#E6ECEF] bg-white p-1.5"
                >
                  <button
                    type="button"
                    onClick={() => onSelectTable(table)}
                    onKeyDown={(e) => {
                      if (!isEditMode || !onMoveTableByKey) return;
                      if (e.key === 'ArrowRight') {
                        e.preventDefault();
                        onMoveTableByKey(table, 1, 0);
                      } else if (e.key === 'ArrowLeft') {
                        e.preventDefault();
                        onMoveTableByKey(table, -1, 0);
                      } else if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        onMoveTableByKey(table, 0, 1);
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        onMoveTableByKey(table, 0, -1);
                      }
                    }}
                    aria-pressed={isSelected}
                    aria-label={`Mesa ${table.number}, ${area.name}, ${meta.label}, forma ${isRound ? 'redonda' : 'cuadrada'}, capacidad ${table.capacity} personas${hasOrder ? `, ${table.guests} ocupando, ${table.elapsedMinutes ?? 0} minutos, total ${formatMxn(totalCents)}` : ''}`}
                    className={`group relative flex flex-col items-center justify-center border-2 transition-all ${sizeClasses} ${
                      isRound ? 'rounded-full' : 'rounded-xl'
                    } ${
                      isSelected
                        ? 'scale-[1.03] border-[#103D40] shadow-md ring-4 ring-[#103D40]/20'
                        : `${meta.cardBorder} hover:scale-[1.02] hover:border-[#103D40] hover:shadow-sm`
                    } ${meta.badgeBg} ${isDimmed ? 'opacity-30' : 'opacity-100'}`}
                  >
                    {/* Badge superior de tiempo en mesas activas */}
                    {hasOrder && table.elapsedMinutes !== null && (
                      <span className="absolute -right-1.5 -top-1.5 inline-flex items-center gap-0.5 rounded-full border border-[#DFE5E8] bg-white px-1.5 py-0.5 text-[9px] font-bold text-[#162A32] shadow-2xs tabular-nums">
                        <Clock className="h-2.5 w-2.5 text-[#48606A]" aria-hidden="true" />
                        {table.elapsedMinutes}m
                      </span>
                    )}

                    {/* Número grande de mesa */}
                    <span
                      className={`text-lg font-extrabold leading-none tabular-nums ${meta.badgeText}`}
                    >
                      {table.number}
                    </span>

                    {/* Icono + texto de estado */}
                    <span
                      className={`mt-0.5 inline-flex items-center gap-0.5 text-[9px] font-bold leading-none ${meta.badgeText}`}
                    >
                      <StatusIcon className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                      <span>{meta.shortLabel}</span>
                    </span>

                    {/* Dato secundario: total / personas / hora de reserva */}
                    {hasOrder ? (
                      <span className="mt-0.5 rounded bg-white/85 px-1 py-0.5 text-[9px] font-bold leading-none text-[#162A32] tabular-nums">
                        {formatMxn(totalCents, { showDecimalsWhenWhole: false })}
                      </span>
                    ) : table.status === 'reservada' && table.reservation ? (
                      <span className="mt-0.5 rounded bg-white/85 px-1 py-0.5 text-[9px] font-bold leading-none text-[#5B21B6] tabular-nums">
                        {table.reservation.timeLabel}
                      </span>
                    ) : (
                      <span className="mt-0.5 inline-flex items-center gap-0.5 text-[9px] font-semibold leading-none text-[#48606A] tabular-nums">
                        <Users className="h-2.5 w-2.5" aria-hidden="true" />
                        {table.capacity}
                      </span>
                    )}
                  </button>
                </div>
              );
            }

            // Casilla vacía: bloqueada en operación normal; interactiva (+) únicamente en modo Editar plano
            if (!isEditMode) {
              return (
                <div
                  key={`${row}-${col}`}
                  aria-hidden="true"
                  className="min-h-[96px] border-b border-r border-[#E6ECEF] bg-[#FAFBFD]/60 p-1.5"
                />
              );
            }

            return (
              <div
                key={`${row}-${col}`}
                className="flex min-h-[96px] items-center justify-center border-b border-r border-[#E6ECEF] p-1.5"
              >
                <button
                  type="button"
                  onClick={() =>
                    onSelectEmptyCell({
                      areaId: area.id,
                      gridCol: col,
                      gridRow: row,
                    })
                  }
                  aria-pressed={isSelectedEmpty}
                  aria-label={`Crear mesa en ${area.name}, fila ${row}, columna ${col}`}
                  className={`group flex h-[70px] w-[70px] flex-col items-center justify-center border-2 border-dashed transition-all ${
                    isSelectedEmpty
                      ? `${
                          draftPreview?.shape === 'round'
                            ? 'rounded-full'
                            : 'rounded-xl'
                        } border-[#BD400D] bg-[#FFF5F0] text-[#BD400D] shadow-xs ring-4 ring-[#BD400D]/15`
                      : 'rounded-xl border-[#C5D1D6] bg-white text-[#48606A] hover:border-[#103D40] hover:bg-[#F0F7F7] hover:text-[#103D40]'
                  }`}
                >
                  {isSelectedEmpty ? (
                    <>
                      <span className="text-lg font-extrabold leading-none tabular-nums">
                        {draftPreview?.number || '+'}
                      </span>
                      <span className="mt-1 text-[10px] font-bold uppercase">
                        Nueva
                      </span>
                    </>
                  ) : movingTableId ? (
                    <span className="text-[10px] font-bold text-[#BD400D]">
                      Mover aquí
                    </span>
                  ) : (
                    <>
                      <Plus className="h-5 w-5" aria-hidden="true" />
                      <span className="mt-0.5 text-[10px] font-semibold">
                        Mesa
                      </span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
