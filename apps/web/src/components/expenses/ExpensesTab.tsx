'use client';

import { useState } from 'react';
import { Plus, Upload } from 'lucide-react';
import {
  EXPENSE_DOCUMENT_LABELS,
  EXPENSE_SOURCE_LABELS,
  PAYMENT_METHOD_LABELS,
  formatMxn,
  type ExpenseRow,
  type ExpenseRowStatus,
  type ExpensesResponse,
} from '@mesa-norte/contracts';
import { suiteApi } from '@/lib/suite-api';
import { dayLabel, inRange, matchesText, newPeriod, periodRange, sumBy } from '@/lib/suite';
import {
  BUTTON,
  Badge,
  DataTable,
  ExportButton,
  Facts,
  FilterSelect,
  FormDialog,
  Kpis,
  MasterDetail,
  PeriodFilter,
  Toggle,
  Toolbar,
  type Column,
} from '@/components/suite/kit';
import { CategoryOptions } from './CategoryOptions';
import { ExpenseDialog, ImportExpensesDialog, PayExpenseDialog } from './ExpenseDialogs';

const STATUS: Record<ExpenseRowStatus, { label: string; tone: 'ok' | 'warn' | 'error' }> = {
  pagado: { label: 'Pagado', tone: 'ok' },
  pendiente: { label: 'A vencer', tone: 'warn' },
  vencido: { label: 'Vencido', tone: 'error' },
};
type DateKind = 'date' | 'dueDate' | 'paidOn';
const EMPTY = {
  dateKind: 'date' as DateKind,
  status: '',
  supplier: '',
  category: '',
  method: '',
  register: '',
  document: '',
};

export function ExpensesTab({
  branchId,
  data,
  loading,
  onDone,
}: {
  branchId: string;
  data: ExpensesResponse | null;
  loading: boolean;
  onDone: (message: string) => Promise<void>;
}) {
  const [filters, setFilters] = useState(EMPTY);
  const [period, setPeriod] = useState(() => newPeriod('mes'));
  const [search, setSearch] = useState('');
  const [drawerOnly, setDrawerOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'new' | 'edit' | 'pay' | 'import' | 'delete' | null>(null);
  const set = (key: keyof typeof EMPTY) => (value: string) =>
    setFilters((prev) => ({ ...prev, [key]: value }));

  const all = data?.rows ?? [];
  const categories = data?.categories ?? [];
  const categoryOf = (id: string) => categories.find((c) => c.id === id);
  const categoryName = (id: string) => {
    const category = categoryOf(id);
    const parent = category?.parentId ? categoryOf(category.parentId) : undefined;
    return parent ? `${parent.name} › ${category!.name}` : (category?.name ?? 'Sin categoría');
  };
  const range = periodRange(period);
  const rows = all.filter(
    (r) =>
      inRange(r[filters.dateKind], range) &&
      (!drawerOnly || r.cashSessionId !== null) &&
      (!filters.status || r.status === filters.status) &&
      (!filters.supplier || r.supplierName === filters.supplier) &&
      (!filters.category ||
        r.categoryId === filters.category ||
        categoryOf(r.categoryId)?.parentId === filters.category) &&
      (!filters.method || r.paymentMethod === filters.method) &&
      (!filters.register || r.registerName === filters.register) &&
      (!filters.document || r.documentType === filters.document) &&
      matchesText(search, r.description, r.supplierName, r.documentRef),
  );
  const names = (pick: (row: ExpenseRow) => string | null) =>
    [...new Set(all.map(pick).filter((v): v is string => Boolean(v)))]
      .sort((a, b) => a.localeCompare(b, 'es'))
      .map((v) => [v, v] as const);
  const owed = (r: ExpenseRow) => (r.status === 'pagado' ? 0 : r.amountCents - r.paidCents);
  const selected = all.find((r) => r.id === selectedId) ?? null;

  const columns: Array<Column<ExpenseRow>> = [
    { label: 'Fecha', value: (r) => dayLabel(r.date) },
    { label: 'Vencimiento', value: (r) => dayLabel(r.dueDate), wide: true },
    { label: 'Proveedor', value: (r) => r.supplierName, wide: true },
    { label: 'Categoría', value: (r) => categoryName(r.categoryId), wide: true },
    { label: 'Comentario', value: (r) => r.description },
    {
      label: 'Estado del pago',
      value: (r) => STATUS[r.status].label,
      render: (r) => <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>,
      wide: true,
    },
    {
      label: 'Importe',
      value: (r) => r.amountCents / 100,
      render: (r) => (
        <>
          <span className="block">{formatMxn(r.amountCents)}</span>
          <span className="md:hidden">
            <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
          </span>
        </>
      ),
      right: true,
    },
  ];
  const close = () => setDialog(null);

  return (
    <>
      <Toolbar
        search={{ value: search, onChange: setSearch, placeholder: 'Buscar gasto o proveedor' }}
        onClear={() => {
          setFilters(EMPTY);
          setPeriod(newPeriod('mes'));
          setSearch('');
          setDrawerOnly(false);
        }}
        actions={
          <>
            <ExportButton name="gastos" rows={rows} columns={columns} />
            <button
              type="button"
              disabled={!data}
              onClick={() => setDialog('import')}
              className={BUTTON.plain}
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              Importar
            </button>
            <button
              type="button"
              disabled={!data}
              onClick={() => setDialog('new')}
              className={BUTTON.primary}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Nuevo gasto
            </button>
          </>
        }
      >
        <FilterSelect
          label="Tipo de fecha"
          all={null}
          value={filters.dateKind}
          onChange={set('dateKind')}
          options={[
            ['date', 'Fecha del gasto'],
            ['dueDate', 'Vencimiento'],
            ['paidOn', 'Fecha de pago'],
          ]}
        />
        <PeriodFilter value={period} onChange={setPeriod} />
        <FilterSelect
          label="Estado"
          value={filters.status}
          onChange={set('status')}
          options={Object.entries(STATUS).map(([key, s]) => [key, s.label] as const)}
        />
        <FilterSelect
          label="Proveedor"
          value={filters.supplier}
          onChange={set('supplier')}
          options={names((r) => r.supplierName)}
        />
        <label className="block min-w-0 text-xs font-semibold text-[#48606A] sm:w-40">
          Categoría
          <select
            value={filters.category}
            onChange={(e) => set('category')(e.target.value)}
            className="mt-1 h-11 w-full rounded-lg border border-[#C3CDD2] bg-white px-2 text-sm font-normal text-[#162A32]"
          >
            <option value="">Todas</option>
            <CategoryOptions categories={categories.map((c) => ({ ...c, active: true }))} />
          </select>
        </label>
        <FilterSelect
          label="Medio de pago"
          value={filters.method}
          onChange={set('method')}
          options={Object.entries(PAYMENT_METHOD_LABELS)}
        />
        <FilterSelect
          label="Caja"
          all="Todas"
          value={filters.register}
          onChange={set('register')}
          options={names((r) => r.registerName)}
        />
        <FilterSelect
          label="Comprobante"
          value={filters.document}
          onChange={set('document')}
          options={Object.entries(EXPENSE_DOCUMENT_LABELS)}
        />
        <Toggle label="Solo pagados desde caja" checked={drawerOnly} onChange={setDrawerOnly} />
      </Toolbar>
      <Kpis
        items={[
          { label: 'A vencer', value: String(rows.filter((r) => r.status === 'pendiente').length) },
          {
            label: 'Vencidos',
            value: String(rows.filter((r) => r.status === 'vencido').length),
            tone: rows.some((r) => r.status === 'vencido') ? 'error' : undefined,
          },
          { label: 'A pagar', value: formatMxn(sumBy(rows, owed)) },
          { label: 'Total pagado', value: formatMxn(sumBy(rows, (r) => r.amountCents - owed(r))) },
        ]}
      />
      <MasterDetail
        title="Detalle del gasto"
        hint="Selecciona un gasto para ver su detalle"
        onClose={() => setSelectedId(null)}
        detail={
          selected && (
            <>
              <div className="flex items-start justify-between gap-2">
                <p className="text-lg font-bold">{selected.description}</p>
                <Badge tone={STATUS[selected.status].tone}>{STATUS[selected.status].label}</Badge>
              </div>
              <Facts
                rows={[
                  ['Importe', formatMxn(selected.amountCents)],
                  selected.taxCents > 0 && ['IVA incluido', formatMxn(selected.taxCents)],
                  selected.paidCents > 0 &&
                    selected.status !== 'pagado' && ['Abonado', formatMxn(selected.paidCents)],
                  ['Fecha', dayLabel(selected.date)],
                  selected.status !== 'pagado' && ['Vence', dayLabel(selected.dueDate)],
                  ['Categoría', categoryName(selected.categoryId)],
                  Boolean(selected.supplierName) && ['Proveedor', selected.supplierName],
                  [
                    'Comprobante',
                    [EXPENSE_DOCUMENT_LABELS[selected.documentType], selected.documentRef]
                      .filter(Boolean)
                      .join(' '),
                  ],
                  Boolean(selected.paidOn) && ['Pagado el', dayLabel(selected.paidOn!)],
                  selected.status === 'pagado' && ['Pagado con', selected.paidFrom ?? 'Sin indicar'],
                  selected.isRecurring && ['Se repite', 'Sí'],
                  ['Origen', EXPENSE_SOURCE_LABELS[selected.source]],
                  ['Registró', selected.createdBy],
                ]}
              />
              <div className="space-y-2">
                {selected.status !== 'pagado' && (
                  <button
                    type="button"
                    onClick={() => setDialog('pay')}
                    className={`${BUTTON.primary} w-full`}
                  >
                    Registrar pago
                  </button>
                )}
                {selected.editable ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDialog('edit')}
                      className={BUTTON.plain}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => setDialog('delete')}
                      className={BUTTON.danger}
                    >
                      Eliminar
                    </button>
                  </div>
                ) : (
                  <p className="text-sm text-[#48606A]">
                    Se corrige donde se registró: {EXPENSE_SOURCE_LABELS[selected.source].toLowerCase()}.
                  </p>
                )}
              </div>
            </>
          )
        }
      >
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(r) => r.id}
          rowLabel={(r) => `gasto ${r.description}`}
          selected={selectedId}
          onSelect={setSelectedId}
          loading={loading}
          empty={
            all.length
              ? 'No hay gastos con estos filtros.'
              : 'Todavía no hay gastos. Captura el primero con «Nuevo gasto».'
          }
        />
      </MasterDetail>

      {data && (dialog === 'new' || (dialog === 'edit' && selected)) && (
        <ExpenseDialog
          branchId={branchId}
          data={data}
          row={dialog === 'edit' ? selected : null}
          onClose={close}
          onDone={onDone}
        />
      )}
      {data && dialog === 'pay' && selected && (
        <PayExpenseDialog
          branchId={branchId}
          data={data}
          row={selected}
          onClose={close}
          onDone={onDone}
        />
      )}
      {data && dialog === 'import' && (
        <ImportExpensesDialog branchId={branchId} data={data} onClose={close} onDone={onDone} />
      )}
      {dialog === 'delete' && selected && (
        <FormDialog
          danger
          title="Eliminar gasto"
          submitLabel="Eliminar"
          onClose={close}
          onSubmit={async () => {
            await suiteApi.deleteExpense(branchId, selected.id);
            setSelectedId(null);
            await onDone('Gasto eliminado.');
          }}
        >
          <p className="text-sm">
            Se elimina «{selected.description}» por {formatMxn(selected.amountCents)}
            {selected.status === 'pagado' && ' y el dinero regresa a la caja o cuenta que lo pagó'}.
          </p>
        </FormDialog>
      )}
    </>
  );
}
