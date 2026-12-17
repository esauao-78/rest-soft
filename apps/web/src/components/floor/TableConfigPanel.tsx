'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Circle,
  Move,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AreaDefinition,
  AreaId,
  DiningTable,
  TableShape,
  TableSize,
} from '@mesa-norte/contracts';

interface TableConfigPanelProps {
  mode: 'create' | 'edit';
  areas: readonly AreaDefinition[];
  initialNumber: number;
  initialAreaId: AreaId;
  initialShape?: TableShape;
  initialSize?: TableSize;
  editingTable?: DiningTable | null;
  gridPosition?: { gridRow: number; gridCol: number } | null;
  isMobileSheet?: boolean;
  onDraftChange?: (draft: { number: string; shape: TableShape }) => void;
  onCancel: () => void;
  onSave: (data: {
    number: number;
    areaId: AreaId;
    shape: TableShape;
    size: TableSize;
  }) => string | null;
  onStartMove?: (tableId: string) => void;
  isMoving?: boolean;
  onDelete?: (tableId: string) => string | null;
}

export function TableConfigPanel({
  mode,
  areas,
  initialNumber,
  initialAreaId,
  initialShape = 'square',
  initialSize = 'mediana',
  editingTable = null,
  gridPosition = null,
  isMobileSheet = false,
  onDraftChange,
  onCancel,
  onSave,
  onStartMove,
  isMoving = false,
  onDelete,
}: TableConfigPanelProps) {
  const [numberInput, setNumberInput] = useState(String(initialNumber));
  const [areaId, setAreaId] = useState<AreaId>(initialAreaId);
  const [shape, setShape] = useState<TableShape>(initialShape);
  const [size, setSize] = useState<TableSize>(initialSize);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNumberInput(String(initialNumber));
    setAreaId(initialAreaId);
    setShape(initialShape);
    setSize(initialSize);
    setError(null);
  }, [initialNumber, initialAreaId, initialShape, initialSize, editingTable?.id, gridPosition?.gridCol, gridPosition?.gridRow]);

  useEffect(() => {
    onDraftChange?.({ number: numberInput, shape });
  }, [numberInput, shape, onDraftChange]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(numberInput, 10);
    if (Number.isNaN(parsed) || parsed <= 0) {
      setError('Ingresa un número de mesa válido mayor a cero.');
      return;
    }

    const err = onSave({
      number: parsed,
      areaId,
      shape,
      size,
    });
    if (err) {
      setError(err);
    } else {
      setError(null);
    }
  };

  const handleDelete = () => {
    if (!editingTable || !onDelete) return;
    const err = onDelete(editingTable.id);
    if (err) {
      setError(err);
    }
  };

  const areaName = areas.find((a) => a.id === areaId)?.name ?? areaId;

  return (
    <div className="flex h-full flex-col bg-white">
      {/* Encabezado */}
      <div className="flex items-center justify-between gap-2 bg-[#103D40] px-4 py-3.5 text-white">
        <div className="flex min-w-0 items-center gap-2">
          {isMobileSheet && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Volver al plano"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold">
              {mode === 'create'
                ? `Nueva mesa ${numberInput ? `#${numberInput}` : ''}`
                : `Mesa ${editingTable?.number ?? ''}`}
            </h2>
            <p className="text-xs text-white/80">
              {areaName}
              {gridPosition
                ? ` · Fila ${gridPosition.gridRow}, Col. ${gridPosition.gridCol}`
                : ''}
            </p>
          </div>
        </div>

        {!isMobileSheet && (
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cerrar configuración de mesa"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white/85 hover:bg-white/15"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Formulario */}
      <form
        id="table-config-form"
        onSubmit={handleSubmit}
        className="flex-1 space-y-4 overflow-y-auto p-4"
      >
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3 text-sm font-medium text-[#9B1C1C]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Vista previa en vivo de la forma */}
        <div className="flex flex-col items-center justify-center rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] py-4">
          <div
            className={`flex flex-col items-center justify-center border-2 border-[#9AD8BC] bg-[#E8F7F0] text-[#0B6640] shadow-xs transition-all ${
              shape === 'round' ? 'rounded-full' : 'rounded-2xl'
            } ${
              size === 'chica'
                ? 'h-20 w-20'
                : size === 'grande'
                  ? 'h-24 w-24'
                  : 'h-[88px] w-[88px]'
            }`}
          >
            <span className="text-xl font-extrabold leading-none tabular-nums">
              {numberInput || '?'}
            </span>
            <span className="mt-1 text-[10px] font-bold">
              {shape === 'round' ? 'Redonda' : 'Cuadrada'}
            </span>
          </div>
          <span className="mt-2 text-xs text-[#48606A]">
            Vista previa en el plano ({size === 'chica' ? '2 pers.' : size === 'grande' ? '6 pers.' : '4 pers.'})
          </span>
        </div>

        {/* Número */}
        <div>
          <label
            htmlFor="config-table-number"
            className="block text-sm font-semibold text-[#162A32]"
          >
            Número <span className="text-[#BD400D]">*</span>
          </label>
          <input
            id="config-table-number"
            type="number"
            min={1}
            max={999}
            required
            value={numberInput}
            onChange={(e) => {
              setNumberInput(e.target.value);
              setError(null);
            }}
            className="mt-1.5 h-11 w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-base font-bold text-[#162A32] tabular-nums"
          />
        </div>

        {/* Sala */}
        <div>
          <label
            htmlFor="config-table-area"
            className="block text-sm font-semibold text-[#162A32]"
          >
            Sala <span className="text-[#BD400D]">*</span>
          </label>
          <select
            id="config-table-area"
            value={areaId}
            disabled={mode === 'create'}
            onChange={(e) => {
              setAreaId(e.target.value as AreaId);
              setError(null);
            }}
            className="mt-1.5 h-11 w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm font-medium text-[#162A32] disabled:bg-[#F6F7F9]"
          >
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>

        {/* Forma: Cuadrada o Redonda */}
        <div>
          <span className="block text-sm font-semibold text-[#162A32]">
            Forma <span className="text-[#BD400D]">*</span>
          </span>
          <div
            role="radiogroup"
            aria-label="Forma de la mesa"
            className="mt-1.5 grid grid-cols-2 gap-2"
          >
            <button
              type="button"
              role="radio"
              aria-checked={shape === 'square'}
              onClick={() => setShape('square')}
              className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors ${
                shape === 'square'
                  ? 'border-[#103D40] bg-[#103D40] text-white'
                  : 'border-[#DFE5E8] bg-white text-[#162A32] hover:bg-[#F6F7F9]'
              }`}
            >
              <Square className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Cuadrada</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={shape === 'round'}
              onClick={() => setShape('round')}
              className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors ${
                shape === 'round'
                  ? 'border-[#103D40] bg-[#103D40] text-white'
                  : 'border-[#DFE5E8] bg-white text-[#162A32] hover:bg-[#F6F7F9]'
              }`}
            >
              <Circle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Redonda</span>
            </button>
          </div>
        </div>

        {/* Tamaño */}
        <div>
          <label
            htmlFor="config-table-size"
            className="block text-sm font-semibold text-[#162A32]"
          >
            Tamaño <span className="text-[#BD400D]">*</span>
          </label>
          <select
            id="config-table-size"
            value={size}
            onChange={(e) => setSize(e.target.value as TableSize)}
            className="mt-1.5 h-11 w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm font-medium text-[#162A32]"
          >
            <option value="chica">Chica (2 personas)</option>
            <option value="mediana">Mediana (4 personas)</option>
            <option value="grande">Grande (6 personas)</option>
          </select>
        </div>

        {/* Mover posición (táctil o teclado) y eliminar mesa */}
        {mode === 'edit' && editingTable && (
          <div className="space-y-2 border-t border-[#DFE5E8] pt-3">
            {onStartMove && (
              <button
                type="button"
                onClick={() => onStartMove(editingTable.id)}
                className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold ${
                  isMoving
                    ? 'border-[#BD400D] bg-[#FFF5F0] text-[#BD400D]'
                    : 'border-[#103D40]/30 bg-[#F0F7F7] text-[#103D40] hover:bg-[#E1EFEF]'
                }`}
              >
                <Move className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isMoving
                    ? 'Toca una casilla vacía en el plano...'
                    : 'Mover de casilla (o usa flechas ↑↓←→)'}
                </span>
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={editingTable.status !== 'libre'}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] px-4 py-2.5 text-sm font-semibold text-[#9B1C1C] hover:bg-[#FEE4E4] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>
                  {editingTable.status === 'libre'
                    ? 'Eliminar mesa del plano'
                    : 'Libera la mesa para poder eliminarla'}
                </span>
              </button>
            )}
          </div>
        )}
      </form>

      {/* Pie fijo con Cancelar y Guardar */}
      <div className="grid grid-cols-2 gap-2.5 border-t border-[#DFE5E8] bg-white p-4">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[48px] rounded-xl border border-[#DFE5E8] bg-white px-4 py-2.5 text-sm font-semibold text-[#162A32] hover:bg-[#F6F7F9]"
        >
          Cancelar
        </button>
        <button
          type="submit"
          form="table-config-form"
          className="min-h-[48px] rounded-xl bg-[#BD400D] px-4 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-[#9F350A]"
        >
          Guardar
        </button>
      </div>
    </div>
  );
}
