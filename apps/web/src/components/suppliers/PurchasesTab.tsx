'use client';

import { useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  formatMxn,
  type InventoryIngredient,
  type InventoryInputUnit,
  type PurchaseRecord,
  type SupplierAccount,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { dayLabel, matchesText, parseMoney, sumBy, todayIso } from '@/lib/suite';
import { useResource } from '@/components/suite/hooks';
import {
  BUTTON,
  Badge,
  DataTable,
  DateField,
  ExportButton,
  Facts,
  Field,
  FilterSelect,
  FormDialog,
  INPUT,
  MasterDetail,
  Notice,
  Tabs,
  Toolbar,
  requireMoney,
  type Column,
} from '@/components/suite/kit';

const localDay = (iso: string) => dayLabel(new Date(iso).toLocaleDateString('en-CA'));
const pendingOf = (p: PurchaseRecord) =>
  p.type === 'compra' ? Math.max(0, p.totalCents - p.paidCents) : 0;

const COLUMNS: Array<Column<PurchaseRecord>> = [
  { label: 'Proveedor', value: (p) => p.supplierName },
  { label: 'Fecha', value: (p) => localDay(p.createdAt), wide: true },
  {
    label: 'Tipo',
    value: (p) => (p.type === 'compra' ? 'Compra' : 'Devolución'),
    render: (p) => (
      <Badge tone={p.type === 'compra' ? 'info' : 'muted'}>
        {p.type === 'compra' ? 'Compra' : 'Devolución'}
      </Badge>
    ),
    wide: true,
  },
  { label: 'Factura o nota', value: (p) => p.invoiceRef, wide: true },
  {
    label: 'Por pagar',
    value: (p) => pendingOf(p) / 100,
    render: (p) => (pendingOf(p) > 0 ? formatMxn(pendingOf(p)) : '—'),
    right: true,
    wide: true,
  },
  {
    label: 'Total',
    value: (p) => p.totalCents / 100,
    render: (p) => <strong>{formatMxn(p.totalCents)}</strong>,
    right: true,
  },
];

export function PurchasesTab({
  branchId,
  suppliers,
  onDone,
}: {
  branchId: string;
  suppliers: SupplierAccount[];
  onDone: (message: string) => Promise<void>;
}) {
  const inventory = useResource(branchId, () => apiClient.getBranchInventory(branchId));
  const [search, setSearch] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [type, setType] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'new' | 'delete' | null>(null);

  const purchases = inventory.data?.purchases ?? [];
  const rows = purchases
    .filter((p) => !supplierId || p.supplierId === supplierId)
    .filter((p) => !type || p.type === type)
    .filter((p) =>
      matchesText(search, p.supplierName, p.invoiceRef, ...p.items.map((i) => i.ingredientName)),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const current = purchases.find((p) => p.id === selected) ?? null;
  const done = async (message: string) => {
    await Promise.all([inventory.reload(), onDone(message)]);
  };

  return (
    <>
      {inventory.error && <Notice kind="error">{inventory.error}</Notice>}
      <MasterDetail
        title={current?.type === 'devolucion' ? 'Devolución' : 'Compra'}
        hint="Selecciona una compra para ver lo que se recibió."
        onClose={() => setSelected(null)}
        detail={
          current && (
            <>
              <Facts
                rows={[
                  ['Proveedor', current.supplierName],
                  ['Fecha', localDay(current.createdAt)],
                  ['Factura o nota', current.invoiceRef],
                  ...current.items.map(
                    (item) =>
                      [
                        `${item.ingredientName} · ${item.quantityInput} ${item.unit}`,
                        formatMxn(item.lineTotalCents),
                      ] as const,
                  ),
                  (current.taxCents ?? 0) > 0 && ['IVA', formatMxn(current.taxCents ?? 0)],
                  ['Total', formatMxn(current.totalCents)],
                  current.cfdiUuid ? ['Folio fiscal', current.cfdiUuid] : null,
                  current.type === 'compra' && ['Por pagar', formatMxn(pendingOf(current))],
                ]}
              />
              <button type="button" onClick={() => setDialog('delete')} className={BUTTON.danger}>
                Eliminar {current.type === 'compra' ? 'compra' : 'devolución'}
              </button>
            </>
          )
        }
      >
        <Toolbar
          search={{ value: search, onChange: setSearch, placeholder: 'Buscar compra o insumo' }}
          onClear={() => {
            setSearch('');
            setSupplierId('');
            setType('');
          }}
          actions={
            <>
              <ExportButton name="compras" rows={rows} columns={COLUMNS} />
              <button
                type="button"
                disabled={!inventory.data}
                onClick={() => setDialog('new')}
                className={BUTTON.primary}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nueva compra
              </button>
            </>
          }
        >
          <FilterSelect
            label="Proveedor"
            value={supplierId}
            onChange={setSupplierId}
            options={suppliers.map((s) => [s.id, s.name] as const)}
          />
          <FilterSelect
            label="Tipo"
            value={type}
            onChange={setType}
            options={[
              ['compra', 'Compras'],
              ['devolucion', 'Devoluciones'],
            ]}
          />
        </Toolbar>
        <DataTable
          rows={rows}
          columns={COLUMNS}
          rowKey={(p) => p.id}
          rowLabel={(p) => `${p.type} ${p.invoiceRef} de ${p.supplierName}`}
          selected={selected}
          onSelect={setSelected}
          loading={inventory.loading}
          empty={
            purchases.length === 0
              ? 'Aún no hay compras en esta sucursal.'
              : 'Ninguna compra coincide con los filtros.'
          }
        />
      </MasterDetail>
      {dialog === 'new' && inventory.data && (
        <PurchaseDialog
          branchId={branchId}
          suppliers={suppliers.filter((s) => s.active)}
          ingredients={inventory.data.ingredients}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {dialog === 'delete' && current && (
        <FormDialog
          title={current.type === 'compra' ? 'Eliminar compra' : 'Eliminar devolución'}
          submitLabel="Eliminar"
          danger
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            await apiClient.deletePurchase(branchId, current.id);
            setSelected(null);
            await done('Se eliminó y se ajustaron existencias, saldo del proveedor y cuentas.');
          }}
        >
          <p className="text-sm">
            Se eliminará {current.invoiceRef} de <strong>{current.supplierName}</strong> por{' '}
            {formatMxn(current.totalCents)}. Las existencias, el saldo del proveedor y sus pagos
            vuelven a como estaban.
          </p>
        </FormDialog>
      )}
    </>
  );
}

interface DraftLine {
  key: number;
  ingredientId: string;
  quantity: string;
  unit: InventoryInputUnit;
  cost: string;
}

const UNITS: Record<InventoryIngredient['baseUnit'], InventoryInputUnit[]> = {
  g: ['kg', 'g'],
  ml: ['L', 'ml'],
  pza: ['pza'],
};
const MAJOR = { g: 'kg', ml: 'L', pza: 'pza' } as const;

function PurchaseDialog({
  branchId,
  suppliers,
  ingredients,
  onClose,
  onDone,
}: {
  branchId: string;
  suppliers: SupplierAccount[];
  ingredients: InventoryIngredient[];
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const nextKey = useRef(1);
  const attemptKey = useRef(`pur-${crypto.randomUUID()}`);
  const [type, setType] = useState<'compra' | 'devolucion'>('compra');
  const [supplierId, setSupplierId] = useState('');
  const [invoice, setInvoice] = useState('');
  const [mode, setMode] = useState<'contado' | 'credito'>('contado');
  const [dueDate, setDueDate] = useState(() => todayIso(new Date(Date.now() + 15 * 86_400_000)));
  const [lines, setLines] = useState<DraftLine[]>([
    { key: 0, ingredientId: '', quantity: '', unit: 'kg', cost: '' },
  ]);
  const [tax, setTax] = useState('');
  const byId = new Map(ingredients.map((i) => [i.id, i]));
  const patch = (key: number, change: Partial<DraftLine>) =>
    setLines(lines.map((l) => (l.key === key ? { ...l, ...change } : l)));
  const lineTotal = (line: DraftLine) => {
    const quantity = Number(line.quantity.replace(',', '.')) || 0;
    const inMajor = line.unit === 'g' || line.unit === 'ml' ? quantity / 1000 : quantity;
    return Math.round(inMajor * (parseMoney(line.cost) ?? 0));
  };
  const subtotal = sumBy(lines, lineTotal);
  const taxCents = tax.trim() ? parseMoney(tax) : 0;
  const sorted = [...ingredients].sort((a, b) => a.name.localeCompare(b.name, 'es'));

  return (
    <FormDialog
      title={type === 'compra' ? 'Nueva compra' : 'Nueva devolución'}
      submitLabel={type === 'compra' ? 'Guardar compra' : 'Guardar devolución'}
      onClose={onClose}
      onSubmit={async () => {
        const items = lines.map((line) => {
          const name = byId.get(line.ingredientId)?.name ?? 'cada insumo';
          const quantityInput = Number(line.quantity.replace(',', '.'));
          if (!(quantityInput > 0)) throw new Error(`Escribe la cantidad de ${name}.`);
          return {
            ingredientId: line.ingredientId,
            quantityInput,
            unit: line.unit,
            unitCostPerMajorCents: requireMoney(parseMoney(line.cost), `el costo de ${name}`),
          };
        });
        if (taxCents === null) throw new Error('Escribe el IVA de la factura.');
        const { purchase } = await apiClient.recordPurchase(
          branchId,
          {
            type,
            supplierId,
            invoiceRef: invoice.trim() || 'S/F',
            ...(type === 'compra' ? { paymentMode: mode } : {}),
            ...(type === 'compra' && mode === 'credito' ? { dueDate } : {}),
            ...(taxCents > 0 ? { taxCents } : {}),
            items,
          },
          attemptKey.current,
        );
        await onDone(
          type === 'compra'
            ? `Compra de ${formatMxn(purchase.totalCents)} guardada; las existencias ya subieron.`
            : `Devolución de ${formatMxn(purchase.totalCents)} guardada.`,
        );
      }}
    >
      <Tabs
        small
        label="Tipo de operación"
        tabs={[
          ['compra', 'Compra'],
          ['devolucion', 'Devolución'],
        ]}
        value={type}
        onChange={setType}
      />
      {suppliers.length === 0 && (
        <Notice kind="warn">Primero agrega un proveedor en Proveedores → Listado.</Notice>
      )}
      {ingredients.length === 0 && (
        <Notice kind="warn">Primero agrega tus insumos en Inventario.</Notice>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Proveedor">
          <select
            required
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            className={INPUT}
          >
            <option value="">Elige un proveedor</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Factura o nota (opcional)">
          <input value={invoice} onChange={(e) => setInvoice(e.target.value)} className={INPUT} />
        </Field>
      </div>
      <div className="space-y-3">
        {lines.map((line, index) => {
          const ingredient = byId.get(line.ingredientId);
          const major = ingredient ? MAJOR[ingredient.baseUnit] : 'kg';
          return (
            <fieldset key={line.key} className="space-y-3 rounded-xl border border-[#DFE5E8] p-3">
              <legend className="px-1 text-xs font-semibold text-[#48606A]">
                Insumo {index + 1}
              </legend>
              <div className="flex gap-2">
                <select
                  required
                  aria-label={`Insumo ${index + 1}`}
                  value={line.ingredientId}
                  onChange={(e) => {
                    const next = byId.get(e.target.value);
                    patch(line.key, {
                      ingredientId: e.target.value,
                      ...(next
                        ? {
                            unit: MAJOR[next.baseUnit],
                            cost: next.avgCostPerMajorUnitCents
                              ? (next.avgCostPerMajorUnitCents / 100).toFixed(2)
                              : '',
                          }
                        : {}),
                    });
                  }}
                  className={INPUT}
                >
                  <option value="">Elige un insumo</option>
                  {sorted.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
                </select>
                {lines.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Quitar insumo ${index + 1}`}
                    onClick={() => setLines(lines.filter((l) => l.key !== line.key))}
                    className={`${BUTTON.danger} !px-3`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Cantidad">
                  <input
                    required
                    inputMode="decimal"
                    value={line.quantity}
                    onChange={(e) => patch(line.key, { quantity: e.target.value })}
                    className={INPUT}
                  />
                </Field>
                <Field label="Unidad">
                  <select
                    value={line.unit}
                    onChange={(e) => patch(line.key, { unit: e.target.value as InventoryInputUnit })}
                    className={INPUT}
                  >
                    {UNITS[ingredient?.baseUnit ?? 'g'].map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </Field>
                <Field label={`$ por ${major}`}>
                  <input
                    required
                    inputMode="decimal"
                    value={line.cost}
                    onChange={(e) => patch(line.key, { cost: e.target.value })}
                    className={INPUT}
                  />
                </Field>
              </div>
            </fieldset>
          );
        })}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() =>
              setLines([
                ...lines,
                { key: nextKey.current++, ingredientId: '', quantity: '', unit: 'kg', cost: '' },
              ])
            }
            className={BUTTON.plain}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Otro insumo
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-48">
          <Field
            label="IVA de la factura (opcional)"
            hint="Si lo escribes, los costos de arriba van sin IVA. Casi todos los alimentos no llevan."
          >
            <input
              inputMode="decimal"
              value={tax}
              onChange={(e) => setTax(e.target.value)}
              placeholder="0.00"
              className={INPUT}
            />
          </Field>
        </div>
        <button
          type="button"
          disabled={subtotal === 0}
          onClick={() => setTax((Math.round(subtotal * 0.16) / 100).toFixed(2))}
          className={BUTTON.plain}
        >
          Calcular 16 %
        </button>
        <p className="ml-auto text-base font-bold">Total {formatMxn(subtotal + (taxCents ?? 0))}</p>
      </div>
      {type === 'compra' && (
        <>
          <Field
            label="¿Cómo se paga?"
            hint={
              mode === 'contado'
                ? 'Sale de tu cuenta bancaria principal.'
                : 'Queda en la cuenta corriente del proveedor.'
            }
          >
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as typeof mode)}
              className={INPUT}
            >
              <option value="contado">Ya se pagó</option>
              <option value="credito">A crédito</option>
            </select>
          </Field>
          {mode === 'credito' && <DateField label="Vence el" value={dueDate} onChange={setDueDate} />}
        </>
      )}
    </FormDialog>
  );
}
