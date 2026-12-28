'use client';

import { useState } from 'react';
import {
  STOCK_LEVEL_LABELS,
  formatMxn,
  getIngredientAvailableBaseQty,
  stockLevelOf,
  tracksStock,
  type InventoryIngredient,
  type InventoryInputUnit,
  type StockLevel,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { UNITS_OF, bigUnit, inUnit, parseQuantity, stockValueCents } from '@/lib/inventory-units';
import { matchesText, sumBy } from '@/lib/suite';
import { shortQuantity } from '@/lib/technical-sheet';
import {
  Badge,
  DataTable,
  ExportButton,
  Field,
  FilterSelect,
  FormDialog,
  INPUT,
  Kpis,
  Toolbar,
  type Column,
} from '@/components/suite/kit';
import { categoriesOf, categoryOf } from './IngredientsTab';

export const KIND_OPTIONS = [
  ['producto', 'Productos'],
  ['ingrediente', 'Ingredientes'],
] as const;
export const isKind = (item: InventoryIngredient, kind: string) =>
  !kind || (kind === 'producto') === Boolean(item.productId);

const TONES: Record<StockLevel, 'ok' | 'warn' | 'error' | 'muted'> = {
  agotado: 'error',
  bajo: 'warn',
  suficiente: 'ok',
  sin_control: 'muted',
};

export function StockTab({
  branchId,
  items,
  loading,
  onDone,
}: {
  branchId: string;
  items: InventoryIngredient[];
  loading: boolean;
  onDone: (message: string) => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [category, setCategory] = useState('');
  const [level, setLevel] = useState('');
  const [editing, setEditing] = useState<InventoryIngredient | null>(null);

  const tracked = items.filter(tracksStock);
  const rows = tracked.filter(
    (i) =>
      matchesText(search, i.name, i.sku) &&
      isKind(i, kind) &&
      (!category || categoryOf(i) === category) &&
      (!level || stockLevelOf(i) === level),
  );
  const count = (wanted: StockLevel) =>
    tracked.filter((i) => stockLevelOf(i) === wanted).length;
  const available = (i: InventoryIngredient) =>
    shortQuantity(getIngredientAvailableBaseQty(i), i.baseUnit);

  const columns: Array<Column<InventoryIngredient>> = [
    {
      label: 'Artículo',
      value: (i) => i.name,
      render: (i) => (
        <>
          {i.name}
          <span className="block text-xs font-normal text-[#48606A]">
            {i.productId ? 'Producto' : 'Ingrediente'} · {categoryOf(i)}
          </span>
        </>
      ),
    },
    { label: 'Disponible', value: available, right: true },
    {
      label: 'Apartado',
      value: (i) => shortQuantity(i.reservedBaseQty, i.baseUnit),
      right: true,
      wide: true,
    },
    {
      label: 'Mínimo',
      value: (i) => shortQuantity(i.minStockBaseQty, i.baseUnit),
      right: true,
      wide: true,
    },
    {
      label: 'Valor',
      value: (i) => stockValueCents(i) / 100,
      render: (i) => formatMxn(stockValueCents(i)),
      right: true,
      wide: true,
    },
    {
      label: 'Estado',
      value: (i) => STOCK_LEVEL_LABELS[stockLevelOf(i)],
      render: (i) => (
        <Badge tone={TONES[stockLevelOf(i)]}>{STOCK_LEVEL_LABELS[stockLevelOf(i)]}</Badge>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <Kpis
        items={[
          { label: 'Artículos con control', value: String(tracked.length) },
          {
            label: 'Agotados',
            value: String(count('agotado')),
            tone: count('agotado') ? 'error' : undefined,
          },
          { label: 'Con stock bajo', value: String(count('bajo')) },
          {
            label: 'Valor del inventario',
            value: formatMxn(sumBy(tracked, (i) => Math.max(0, stockValueCents(i)))),
            hint: 'A costo promedio',
          },
        ]}
      />
      <Toolbar
        search={{ value: search, onChange: setSearch, placeholder: 'Buscar artículo' }}
        onClear={
          kind || category || level
            ? () => {
                setKind('');
                setCategory('');
                setLevel('');
              }
            : undefined
        }
        actions={<ExportButton name="control-de-stock" rows={rows} columns={columns} />}
      >
        <FilterSelect label="Tipo" value={kind} onChange={setKind} options={KIND_OPTIONS} />
        <FilterSelect
          label="Categoría"
          all="Todas"
          value={category}
          onChange={setCategory}
          options={categoriesOf(tracked).map((c) => [c, c] as const)}
        />
        <FilterSelect
          label="Estado"
          value={level}
          onChange={setLevel}
          options={(['agotado', 'bajo', 'suficiente'] as const).map(
            (l) => [l, STOCK_LEVEL_LABELS[l]] as const,
          )}
        />
      </Toolbar>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(i) => i.id}
        rowLabel={(i) => i.name}
        onSelect={(key) => setEditing(items.find((i) => i.id === key) ?? null)}
        loading={loading}
        empty={
          tracked.length === 0
            ? 'Activa «Controlar inventario» en un ingrediente o producto para verlo aquí.'
            : 'Nada coincide con esos filtros.'
        }
      />
      {editing && (
        <AdjustDialog
          branchId={branchId}
          item={editing}
          onClose={() => setEditing(null)}
          onDone={onDone}
        />
      )}
    </div>
  );
}

function AdjustDialog({
  branchId,
  item,
  onClose,
  onDone,
}: {
  branchId: string;
  item: InventoryIngredient;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const [unit, setUnit] = useState<InventoryInputUnit>(bigUnit(item.baseUnit));
  const [counted, setCounted] = useState(String(inUnit(item.onHandBaseQty, unit)));
  const [reason, setReason] = useState('');
  return (
    <FormDialog
      title={`Corregir existencia de ${item.name}`}
      submitLabel="Guardar"
      onClose={onClose}
      onSubmit={async () => {
        const quantity = parseQuantity(counted);
        if (quantity === null) throw new Error('Escribe cuánto hay en realidad.');
        await apiClient.recordStockCount(branchId, {
          ingredientId: item.id,
          countedInput: quantity,
          unit,
          reason: reason.trim() || 'Corrección de existencia',
        });
        await onDone(`Se corrigió la existencia de ${item.name}.`);
      }}
    >
      <p className="text-sm text-[#48606A]">
        El sistema tiene {shortQuantity(item.onHandBaseQty, item.baseUnit)}. El cambio queda en los
        movimientos.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Hay en realidad">
          <input
            required
            inputMode="decimal"
            value={counted}
            onChange={(e) => setCounted(e.target.value)}
            className={INPUT}
          />
        </Field>
        <Field label="Unidad">
          <select
            value={unit}
            onChange={(e) => setUnit(e.target.value as InventoryInputUnit)}
            className={INPUT}
          >
            {UNITS_OF[item.baseUnit].map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Motivo (opcional)">
        <input value={reason} onChange={(e) => setReason(e.target.value)} className={INPUT} />
      </Field>
    </FormDialog>
  );
}
