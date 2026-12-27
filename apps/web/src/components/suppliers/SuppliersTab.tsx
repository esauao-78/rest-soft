'use client';

import { useId, useState } from 'react';
import { Plus } from 'lucide-react';
import { formatMxn, type SupplierAccount } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { matchesText } from '@/lib/suite';
import {
  BUTTON,
  Badge,
  DataTable,
  ExportButton,
  Facts,
  Field,
  FilterSelect,
  FormDialog,
  INPUT,
  MasterDetail,
  Notice,
  Toggle,
  Toolbar,
  type Column,
} from '@/components/suite/kit';

const COLUMNS: Array<Column<SupplierAccount>> = [
  {
    label: 'Nombre',
    value: (s) => s.name,
    render: (s) => (
      <span className="flex flex-wrap items-center gap-2">
        {s.name}
        {!s.active && <Badge tone="muted">Inactivo</Badge>}
      </span>
    ),
  },
  { label: 'Categoría', value: (s) => s.category || 'General', wide: true },
  { label: 'Email', value: (s) => s.email || '—', wide: true },
  { label: 'Teléfono', value: (s) => s.phone || '—', wide: true },
  { label: 'Dirección', value: (s) => s.address || '—', wide: true },
  {
    label: 'Saldo',
    value: (s) => s.balanceCents / 100,
    render: (s) => (
      <span className={s.balanceCents > 0 ? 'font-bold text-[#9B1C1C]' : ''}>
        {formatMxn(s.balanceCents)}
      </span>
    ),
    right: true,
  },
];

const BALANCE_FILTERS = [
  ['deuda', 'Con saldo por pagar'],
  ['vencido', 'Con saldo vencido'],
  ['cero', 'Sin saldo'],
  ['favor', 'Con saldo a favor'],
] as const;

const matchesBalance = (s: SupplierAccount, filter: string) =>
  filter === 'deuda'
    ? s.balanceCents > 0
    : filter === 'vencido'
      ? s.overdueCents > 0
      : filter === 'cero'
        ? s.balanceCents === 0
        : filter === 'favor'
          ? s.balanceCents < 0
          : true;

export function SuppliersTab({
  branchId,
  suppliers,
  loading,
  onDone,
  onOpenAccount,
}: {
  branchId: string;
  suppliers: SupplierAccount[];
  loading: boolean;
  onDone: (message: string) => Promise<void>;
  onOpenAccount: (supplierId: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [balance, setBalance] = useState('');
  const [category, setCategory] = useState('');
  const [inactive, setInactive] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'new' | 'edit' | 'delete' | null>(null);

  const categories = [...new Set(suppliers.map((s) => s.category || 'General'))].sort((a, b) =>
    a.localeCompare(b, 'es'),
  );
  const rows = suppliers
    .filter((s) => s.active !== inactive)
    .filter((s) => !category || (s.category || 'General') === category)
    .filter((s) => matchesBalance(s, balance))
    .filter((s) => matchesText(search, s.name, s.email, s.phone, s.address, s.rfc))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const current = suppliers.find((s) => s.id === selected) ?? null;

  return (
    <>
      {error && <Notice kind="error">{error}</Notice>}
      <MasterDetail
        title={current?.name ?? 'Proveedor'}
        hint="Selecciona un proveedor para ver sus detalles."
        onClose={() => setSelected(null)}
        detail={
          current && (
            <>
              <Facts
                rows={[
                  ['Estado', current.active ? 'Activo' : 'Inactivo'],
                  ['Categoría', current.category || 'General'],
                  ['Teléfono', current.phone || '—'],
                  ['Email', current.email || '—'],
                  ['Dirección', current.address || '—'],
                  ['RFC', current.rfc || '—'],
                  ['Saldo', formatMxn(current.balanceCents)],
                  current.overdueCents > 0 && [
                    'Vencido',
                    <span key="v" className="text-[#9B1C1C]">
                      {formatMxn(current.overdueCents)}
                    </span>,
                  ],
                ]}
              />
              <div className="grid gap-2">
                <button
                  type="button"
                  onClick={() => onOpenAccount(current.id)}
                  className={BUTTON.dark}
                >
                  Ver cuenta corriente
                </button>
                <button type="button" onClick={() => setDialog('edit')} className={BUTTON.plain}>
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => void toggleActive(current)}
                  className={BUTTON.plain}
                >
                  {current.active ? 'Desactivar' : 'Activar'}
                </button>
                <button type="button" onClick={() => setDialog('delete')} className={BUTTON.danger}>
                  Eliminar
                </button>
              </div>
            </>
          )
        }
      >
        <Toolbar
          search={{
            value: search,
            onChange: setSearch,
            placeholder: 'Buscar proveedor',
          }}
          onClear={() => {
            setSearch('');
            setBalance('');
            setCategory('');
            setInactive(false);
          }}
          actions={
            <>
              <ExportButton name="proveedores" rows={rows} columns={COLUMNS} />
              <button type="button" onClick={() => setDialog('new')} className={BUTTON.primary}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nuevo proveedor
              </button>
            </>
          }
        >
          <FilterSelect
            label="Saldo de cuenta"
            value={balance}
            onChange={setBalance}
            options={BALANCE_FILTERS}
          />
          <FilterSelect
            label="Categoría"
            all="Todas"
            value={category}
            onChange={setCategory}
            options={categories.map((c) => [c, c] as const)}
          />
          <Toggle label="Proveedores inactivos" checked={inactive} onChange={setInactive} />
        </Toolbar>
        <DataTable
          rows={rows}
          columns={COLUMNS}
          rowKey={(s) => s.id}
          rowLabel={(s) => s.name}
          selected={selected}
          onSelect={setSelected}
          loading={loading}
          empty={
            suppliers.length === 0
              ? 'Aún no hay proveedores. Agrega el primero con «Nuevo proveedor».'
              : 'Ningún proveedor coincide con los filtros.'
          }
        />
      </MasterDetail>
      {(dialog === 'new' || (dialog === 'edit' && current)) && (
        <SupplierDialog
          branchId={branchId}
          supplier={dialog === 'edit' ? current : null}
          categories={categories}
          onClose={() => setDialog(null)}
          onDone={onDone}
        />
      )}
      {dialog === 'delete' && current && (
        <FormDialog
          title="Eliminar proveedor"
          submitLabel="Eliminar"
          danger
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            await apiClient.deleteSupplier(branchId, current.id);
            setSelected(null);
            await onDone(`Se eliminó a ${current.name}.`);
          }}
        >
          <p className="text-sm">
            ¿Eliminar a <strong>{current.name}</strong>? Si ya tiene compras, gastos o pagos no se
            puede eliminar; en ese caso desactívalo y conservas su historial.
          </p>
        </FormDialog>
      )}
    </>
  );

  async function toggleActive(supplier: SupplierAccount) {
    setError(null);
    try {
      await apiClient.updateSupplier(branchId, supplier.id, {
        name: supplier.name,
        active: !supplier.active,
      });
      setSelected(null);
      await onDone(`${supplier.name} quedó ${supplier.active ? 'inactivo' : 'activo'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar el proveedor.');
    }
  }
}

function SupplierDialog({
  branchId,
  supplier,
  categories,
  onClose,
  onDone,
}: {
  branchId: string;
  supplier: SupplierAccount | null;
  categories: string[];
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const listId = useId();
  const [form, setForm] = useState({
    name: supplier?.name ?? '',
    category: supplier?.category ?? '',
    phone: supplier?.phone ?? '',
    email: supplier?.email ?? '',
    address: supplier?.address ?? '',
    rfc: supplier?.rfc ?? '',
  });
  const input = (key: keyof typeof form, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input
      type="text"
      {...props}
      value={form[key]}
      onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      className={INPUT}
    />
  );
  return (
    <FormDialog
      title={supplier ? 'Editar proveedor' : 'Nuevo proveedor'}
      submitLabel="Guardar"
      onClose={onClose}
      onSubmit={async () => {
        const body = { ...form, category: form.category.trim() || 'General' };
        if (supplier) await apiClient.updateSupplier(branchId, supplier.id, body);
        else await apiClient.createSupplier(branchId, body);
        await onDone(supplier ? 'Proveedor actualizado.' : `Se agregó a ${form.name.trim()}.`);
      }}
    >
      <Field label="Nombre">{input('name', { required: true, autoFocus: true })}</Field>
      <Field label="Categoría" hint="Elige una de la lista o escribe una nueva.">
        {input('category', { list: listId, placeholder: 'Bebidas, Mariscos, Empaques…' })}
      </Field>
      <datalist id={listId}>
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Teléfono">{input('phone', { type: 'tel' })}</Field>
        <Field label="Email">{input('email', { type: 'email' })}</Field>
      </div>
      <Field label="Dirección">{input('address')}</Field>
      <Field label="RFC (opcional)">{input('rfc', { maxLength: 13 })}</Field>
    </FormDialog>
  );
}
