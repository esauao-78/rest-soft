'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import {
  INVENTORY_MOVEMENT_LABELS,
  formatMxn,
  tracksStock,
  type BranchSummary,
  type InventoryIngredient,
  type InventoryInputUnit,
  type InventoryMovement,
  type InventoryMovementType,
  type InventoryTransferRecord,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import {
  UNITS_OF,
  bigUnit,
  momentLabel,
  parseQuantity,
} from '@/lib/inventory-units';
import { inRange, matchesText, newPeriod, periodRange, sumBy, todayIso } from '@/lib/suite';
import { shortQuantity } from '@/lib/technical-sheet';
import {
  BUTTON,
  DataTable,
  ExportButton,
  Field,
  FilterSelect,
  FormDialog,
  INPUT,
  Kpis,
  PeriodFilter,
  Toolbar,
  type Column,
} from '@/components/suite/kit';

interface TabProps {
  branchId: string;
  items: InventoryIngredient[];
  loading: boolean;
  onDone: (message: string) => Promise<void>;
}

const dayOf = (iso: string) => todayIso(new Date(iso));

/** Los movimientos no guardan la unidad: sale del artículo; si ya se borró, solo el número */
function useAmounts(items: InventoryIngredient[]) {
  const byId = new Map(items.map((i) => [i.id, i]));
  return {
    quantity: (m: InventoryMovement, value = m.deltaOnHandBase) => {
      const item = byId.get(m.ingredientId);
      return item ? shortQuantity(value, item.baseUnit) : value.toLocaleString('es-MX');
    },
    costCents: (m: InventoryMovement) => {
      const pieces = byId.get(m.ingredientId)?.baseUnit === 'pza';
      return Math.round((m.unitCostPerMajorCents * m.deltaOnHandBase) / (pieces ? 1 : 1000));
    },
  };
}

/** Artículo, cantidad y unidad: lo que piden la merma y el traspaso */
function ItemFields({
  items,
  itemId,
  onItem,
  quantity,
  onQuantity,
  unit,
  onUnit,
}: {
  items: InventoryIngredient[];
  itemId: string;
  onItem: (id: string) => void;
  quantity: string;
  onQuantity: (value: string) => void;
  unit: InventoryInputUnit;
  onUnit: (unit: InventoryInputUnit) => void;
}) {
  const item = items.find((i) => i.id === itemId);
  return (
    <>
      <Field
        label="Artículo"
        hint={
          item &&
          `Disponible: ${shortQuantity(item.onHandBaseQty - item.reservedBaseQty, item.baseUnit)}`
        }
      >
        <select
          required
          value={itemId}
          onChange={(e) => {
            const next = items.find((i) => i.id === e.target.value);
            onItem(e.target.value);
            if (next) onUnit(bigUnit(next.baseUnit));
          }}
          className={INPUT}
        >
          <option value="">Elige un artículo</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Cantidad">
          <input
            required
            inputMode="decimal"
            value={quantity}
            onChange={(e) => onQuantity(e.target.value)}
            className={INPUT}
          />
        </Field>
        <Field label="Unidad">
          <select
            value={unit}
            onChange={(e) => onUnit(e.target.value as InventoryInputUnit)}
            className={INPUT}
          >
            {(item ? UNITS_OF[item.baseUnit] : [unit]).map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>
        </Field>
      </div>
    </>
  );
}

function useItemForm() {
  const [itemId, onItem] = useState('');
  const [quantity, onQuantity] = useState('');
  const [unit, onUnit] = useState<InventoryInputUnit>('kg');
  return {
    fields: { itemId, onItem, quantity, onQuantity, unit, onUnit },
    read: () => {
      const amount = parseQuantity(quantity);
      if (!itemId) throw new Error('Elige un artículo.');
      if (!amount) throw new Error('Escribe la cantidad.');
      return { ingredientId: itemId, quantityInput: amount, unit };
    },
  };
}

const WASTE_REASONS = ['Caducó', 'Se echó a perder', 'Se cayó o rompió', 'Error de cocina'];

export function WasteTab({
  branchId,
  items,
  loading,
  onDone,
  movements,
}: TabProps & { movements: InventoryMovement[] }) {
  const [period, setPeriod] = useState(() => newPeriod('mes'));
  const [adding, setAdding] = useState(false);
  const amounts = useAmounts(items);
  const range = periodRange(period);
  const rows = movements.filter(
    (m) =>
      (m.type === 'merma_manual' || m.type === 'merma_cancelacion') &&
      inRange(dayOf(m.createdAt), range),
  );
  const columns: Array<Column<InventoryMovement>> = [
    {
      label: 'Artículo',
      value: (m) => m.ingredientName,
      render: (m) => (
        <>
          <span className="font-semibold">{m.ingredientName}</span>
          <span className="block text-xs text-[#48606A]">{m.reason}</span>
        </>
      ),
    },
    { label: 'Fecha', value: (m) => momentLabel(m.createdAt), wide: true },
    { label: 'Motivo', value: (m) => m.reason, wide: true },
    { label: 'Registró', value: (m) => m.createdBy, wide: true },
    { label: 'Cantidad', value: (m) => amounts.quantity(m, -m.deltaOnHandBase), right: true },
    {
      label: 'Costo',
      value: (m) => -amounts.costCents(m) / 100,
      render: (m) => formatMxn(-amounts.costCents(m)),
      right: true,
    },
  ];
  return (
    <div className="space-y-4">
      <Toolbar
        actions={
          <>
            <ExportButton name="mermas" rows={rows} columns={columns} />
            <button type="button" onClick={() => setAdding(true)} className={BUTTON.primary}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Registrar merma
            </button>
          </>
        }
      >
        <PeriodFilter value={period} onChange={setPeriod} />
      </Toolbar>
      <Kpis
        items={[
          { label: 'Mermas del periodo', value: String(rows.length) },
          {
            label: 'Costo de lo perdido',
            value: formatMxn(sumBy(rows, (m) => -amounts.costCents(m))),
          },
        ]}
      />
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(m) => m.id}
        loading={loading}
        empty="No hay mermas en este periodo. Registra aquí lo que caduca, se rompe o se echa a perder."
      />
      {adding && (
        <WasteDialog
          branchId={branchId}
          items={items}
          onClose={() => setAdding(false)}
          onDone={onDone}
        />
      )}
    </div>
  );
}

function WasteDialog({
  branchId,
  items,
  onClose,
  onDone,
}: Omit<TabProps, 'loading'> & { onClose: () => void }) {
  const form = useItemForm();
  const [reason, setReason] = useState('');
  return (
    <FormDialog
      title="Registrar merma"
      submitLabel="Registrar"
      onClose={onClose}
      onSubmit={async () => {
        await apiClient.recordManualWaste(branchId, { ...form.read(), reason: reason.trim() });
        await onDone('Merma registrada y descontada de tus existencias.');
      }}
    >
      <ItemFields items={items.filter(tracksStock)} {...form.fields} />
      <Field label="Motivo">
        <input
          required
          minLength={3}
          list="motivos-merma"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className={INPUT}
        />
        <datalist id="motivos-merma">
          {WASTE_REASONS.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
      </Field>
    </FormDialog>
  );
}

export function TransfersTab({
  branchId,
  items,
  loading,
  onDone,
  transfers,
  branches,
}: TabProps & { transfers: InventoryTransferRecord[]; branches: BranchSummary[] }) {
  const [adding, setAdding] = useState(false);
  const others = branches.filter((b) => b.id !== branchId);
  const columns: Array<Column<InventoryTransferRecord>> = [
    {
      label: 'Artículo',
      value: (t) => t.ingredientName,
      render: (t) => (
        <>
          <span className="font-semibold">{t.ingredientName}</span>
          <span className="block text-xs text-[#48606A] md:hidden">
            {t.fromBranchName} → {t.toBranchName}
          </span>
        </>
      ),
    },
    { label: 'Fecha', value: (t) => momentLabel(t.createdAt), wide: true },
    { label: 'Sale de', value: (t) => t.fromBranchName, wide: true },
    { label: 'Llega a', value: (t) => t.toBranchName, wide: true },
    { label: 'Motivo', value: (t) => t.reason, wide: true },
    { label: 'Registró', value: (t) => t.createdBy, wide: true },
    { label: 'Cantidad', value: (t) => shortQuantity(t.quantityBase, t.baseUnit), right: true },
  ];
  if (others.length === 0 && transfers.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#C3CDD2] bg-white p-10 text-center text-sm text-[#48606A]">
        Los traspasos mueven existencias entre sucursales. Podrás usarlos cuando tengas más de una.
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <Toolbar
        actions={
          <>
            <ExportButton name="traspasos" rows={transfers} columns={columns} />
            <button
              type="button"
              disabled={others.length === 0}
              onClick={() => setAdding(true)}
              className={BUTTON.primary}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Nuevo traspaso
            </button>
          </>
        }
      />
      <DataTable
        rows={transfers}
        columns={columns}
        rowKey={(t) => t.id}
        loading={loading}
        empty="Todavía no hay traspasos entre tus sucursales."
      />
      {adding && (
        <TransferDialog
          branchId={branchId}
          items={items}
          branches={others}
          onClose={() => setAdding(false)}
          onDone={onDone}
        />
      )}
    </div>
  );
}

function TransferDialog({
  branchId,
  items,
  branches,
  onClose,
  onDone,
}: Omit<TabProps, 'loading'> & { branches: BranchSummary[]; onClose: () => void }) {
  const form = useItemForm();
  const [toBranchId, setToBranchId] = useState(branches[0]?.id ?? '');
  const [reason, setReason] = useState('');
  return (
    <FormDialog
      title="Nuevo traspaso"
      submitLabel="Traspasar"
      onClose={onClose}
      onSubmit={async () => {
        await apiClient.transferInventory(branchId, {
          ...form.read(),
          toBranchId,
          reason: reason.trim() || 'Traspaso entre sucursales',
        });
        await onDone('Traspaso registrado en las dos sucursales.');
      }}
    >
      <ItemFields items={items.filter(tracksStock)} {...form.fields} />
      <Field label="Enviar a">
        <select
          required
          value={toBranchId}
          onChange={(e) => setToBranchId(e.target.value)}
          className={INPUT}
        >
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Motivo (opcional)">
        <input value={reason} onChange={(e) => setReason(e.target.value)} className={INPUT} />
      </Field>
    </FormDialog>
  );
}

export function MovementsTab({
  items,
  movements,
  loading,
}: Pick<TabProps, 'items' | 'loading'> & { movements: InventoryMovement[] }) {
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [period, setPeriod] = useState(() => newPeriod('mes'));
  const amounts = useAmounts(items);
  const range = periodRange(period);
  const rows = movements.filter(
    (m) =>
      matchesText(search, m.ingredientName, m.reference, m.reason, m.createdBy) &&
      (!type || m.type === type) &&
      inRange(dayOf(m.createdAt), range),
  );
  const signed = (m: InventoryMovement) =>
    `${m.deltaOnHandBase > 0 ? '+' : ''}${amounts.quantity(m)}`;
  const columns: Array<Column<InventoryMovement>> = [
    {
      label: 'Artículo',
      value: (m) => m.ingredientName,
      render: (m) => (
        <>
          <span className="font-semibold">{m.ingredientName}</span>
          <span className="block text-xs text-[#48606A] md:hidden">
            {INVENTORY_MOVEMENT_LABELS[m.type]} · {momentLabel(m.createdAt)}
          </span>
        </>
      ),
    },
    { label: 'Fecha', value: (m) => momentLabel(m.createdAt), wide: true },
    { label: 'Movimiento', value: (m) => INVENTORY_MOVEMENT_LABELS[m.type], wide: true },
    {
      label: 'Detalle',
      value: (m) => [m.reference, m.reason].filter(Boolean).join(' · '),
      wide: true,
    },
    { label: 'Registró', value: (m) => m.createdBy, wide: true },
    {
      label: 'Existencia',
      value: signed,
      render: (m) => (
        <span
          className={`font-semibold ${m.deltaOnHandBase < 0 ? 'text-[#9B1C1C]' : m.deltaOnHandBase > 0 ? 'text-[#0B6640]' : ''}`}
        >
          {m.deltaOnHandBase === 0 ? '—' : signed(m)}
        </span>
      ),
      right: true,
    },
    {
      label: 'Apartado',
      value: (m) => (m.deltaReservedBase ? amounts.quantity(m, m.deltaReservedBase) : '—'),
      right: true,
      wide: true,
    },
  ];
  return (
    <div className="space-y-4">
      <Toolbar
        search={{ value: search, onChange: setSearch, placeholder: 'Buscar artículo o folio' }}
        actions={<ExportButton name="movimientos-de-inventario" rows={rows} columns={columns} />}
      >
        <FilterSelect
          label="Movimiento"
          value={type}
          onChange={setType}
          options={(
            Object.entries(INVENTORY_MOVEMENT_LABELS) as Array<[InventoryMovementType, string]>
          ).filter(([key]) => key === type || movements.some((m) => m.type === key))}
        />
        <PeriodFilter value={period} onChange={setPeriod} />
      </Toolbar>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(m) => m.id}
        loading={loading}
        empty="No hay movimientos en este periodo."
      />
    </div>
  );
}
