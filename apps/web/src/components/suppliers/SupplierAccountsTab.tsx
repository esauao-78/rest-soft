'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import {
  SUPPLIER_ENTRY_LABELS,
  formatMxn,
  type SupplierAccount,
  type SupplierEntry,
  type SuppliersResponse,
} from '@mesa-norte/contracts';
import { suiteApi } from '@/lib/suite-api';
import { dayLabel, inRange, matchesText, parseMoney, sumBy } from '@/lib/suite';
import { useResource } from '@/components/suite/hooks';
import {
  BUTTON,
  Badge,
  DataTable,
  DateField,
  ExportButton,
  Facts,
  Field,
  FilterDate,
  FilterSelect,
  FormDialog,
  INPUT,
  Kpis,
  MasterDetail,
  MoneyInput,
  Notice,
  Tabs,
  Toolbar,
  requireMoney,
  type Column,
} from '@/components/suite/kit';

const KIND_TONE = {
  compra: 'info',
  gasto: 'info',
  cargo: 'warn',
  devolucion: 'muted',
  pago: 'ok',
} as const;

export function SupplierAccountsTab({
  branchId,
  data,
  loading,
  supplierId,
  onSupplier,
  onDone,
}: {
  branchId: string;
  data: SuppliersResponse | null;
  loading: boolean;
  supplierId: string;
  onSupplier: (supplierId: string) => void;
  onDone: (message: string) => Promise<void>;
}) {
  const [kind, setKind] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'new' | 'delete' | null>(null);

  const suppliers = data?.suppliers ?? [];
  const nameOf = (entry: SupplierEntry) =>
    suppliers.find((s) => s.id === entry.supplierId)?.name ?? 'Proveedor';
  const supplier = suppliers.find((s) => s.id === supplierId) ?? null;
  const rows = (data?.entries ?? [])
    .filter((e) => !supplierId || e.supplierId === supplierId)
    .filter((e) => !kind || e.kind === kind)
    .filter((e) => inRange(e.date, { from: from || '0000', to: to || '9999' }))
    .filter((e) => matchesText(search, nameOf(e), e.description, e.reference));
  // Con un proveedor elegido el orden ya cuadra con el saldo renglón por renglón
  if (!supplierId) {
    rows.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }
  const current = data?.entries.find((e) => e.id === selected) ?? null;
  const shown = supplier ? [supplier] : suppliers;
  const balanceCents = sumBy(shown, (s) => s.balanceCents);
  const overdueCents = sumBy(shown, (s) => s.overdueCents);

  const columns: Array<Column<SupplierEntry>> = [
    { label: 'Proveedor', value: nameOf },
    { label: 'Fecha', value: (e) => dayLabel(e.date) },
    {
      label: 'Movimiento',
      value: (e) => SUPPLIER_ENTRY_LABELS[e.kind],
      render: (e) => <Badge tone={KIND_TONE[e.kind]}>{SUPPLIER_ENTRY_LABELS[e.kind]}</Badge>,
      wide: true,
    },
    { label: 'Concepto', value: (e) => e.description, wide: true },
    {
      label: 'Importe',
      value: (e) => e.amountCents / 100,
      render: (e) => (
        <span className={e.amountCents < 0 ? 'text-[#0B6640]' : ''}>{formatMxn(e.amountCents)}</span>
      ),
      right: true,
    },
    {
      label: 'Saldo',
      value: (e) => e.balanceCents / 100,
      render: (e) => <strong>{formatMxn(e.balanceCents)}</strong>,
      right: true,
      wide: true,
    },
  ];

  return (
    <>
      <MasterDetail
        title="Detalle del movimiento"
        hint="Selecciona un movimiento para ver sus detalles."
        onClose={() => setSelected(null)}
        detail={
          current && (
            <>
              <Facts
                rows={[
                  ['Proveedor', nameOf(current)],
                  ['Movimiento', SUPPLIER_ENTRY_LABELS[current.kind]],
                  ['Fecha', dayLabel(current.date)],
                  ['Concepto', current.description],
                  current.reference ? ['Referencia', current.reference] : null,
                  ['Sucursal', current.branchName],
                  ['Importe', formatMxn(current.amountCents)],
                  ['Saldo después', formatMxn(current.balanceCents)],
                ]}
              />
              {current.removable ? (
                <button type="button" onClick={() => setDialog('delete')} className={BUTTON.danger}>
                  Eliminar {current.kind === 'cargo' ? 'cargo' : 'pago'}
                </button>
              ) : (
                <p className="text-xs text-[#48606A]">
                  {current.kind === 'cargo'
                    ? 'Para eliminar este cargo elimina antes sus pagos.'
                    : 'Este movimiento se cambia donde se capturó: Compras y devoluciones o Gastos.'}
                </p>
              )}
            </>
          )
        }
      >
        <Toolbar
          search={{ value: search, onChange: setSearch, placeholder: 'Buscar movimiento' }}
          onClear={() => {
            setKind('');
            setFrom('');
            setTo('');
            setSearch('');
            onSupplier('');
          }}
          actions={
            <>
              <ExportButton name="cuenta-corriente-proveedores" rows={rows} columns={columns} />
              <button
                type="button"
                disabled={suppliers.length === 0}
                onClick={() => setDialog('new')}
                className={BUTTON.primary}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nueva transacción
              </button>
            </>
          }
        >
          <FilterSelect
            label="Proveedor"
            value={supplierId}
            onChange={onSupplier}
            options={suppliers.map((s) => [s.id, s.name] as const)}
          />
          <FilterSelect
            label="Movimiento"
            value={kind}
            onChange={setKind}
            options={Object.entries(SUPPLIER_ENTRY_LABELS)}
          />
          <FilterDate label="Desde" value={from} onChange={setFrom} optional />
          <FilterDate label="Hasta" value={to} onChange={setTo} optional />
        </Toolbar>
        <Kpis
          items={[
            { label: 'Registros totales', value: String(rows.length) },
            {
              label: 'Saldo',
              value: formatMxn(balanceCents),
              hint: supplier ? `Lo que se le debe a ${supplier.name}` : 'Lo que se debe hoy en total',
            },
            {
              label: 'Vencido',
              value: formatMxn(overdueCents),
              ...(overdueCents > 0 ? { tone: 'error' as const } : {}),
            },
          ]}
        />
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(e) => e.id}
          rowLabel={(e) => `${SUPPLIER_ENTRY_LABELS[e.kind]} de ${nameOf(e)}`}
          selected={selected}
          onSelect={setSelected}
          loading={loading}
          empty="No hay movimientos con estos filtros."
        />
      </MasterDetail>
      {dialog === 'new' && data && (
        <TransactionDialog
          branchId={branchId}
          suppliers={suppliers}
          initialSupplierId={supplierId}
          today={data.today}
          onClose={() => setDialog(null)}
          onDone={onDone}
        />
      )}
      {dialog === 'delete' && current && (
        <FormDialog
          title={current.kind === 'cargo' ? 'Eliminar cargo' : 'Eliminar pago'}
          submitLabel="Eliminar"
          danger
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            await suiteApi.removeSupplierEntry(branchId, current.id);
            setSelected(null);
            await onDone('Movimiento eliminado. El saldo del proveedor ya se actualizó.');
          }}
        >
          <p className="text-sm">
            Se eliminará {current.kind === 'cargo' ? 'el cargo' : 'el pago'} de{' '}
            <strong>{formatMxn(Math.abs(current.amountCents))}</strong> de {nameOf(current)}
            {current.kind === 'pago' && ', y el dinero vuelve a la cuenta de la que salió'}.
          </p>
        </FormDialog>
      )}
    </>
  );
}

function TransactionDialog({
  branchId,
  suppliers,
  initialSupplierId,
  today,
  onClose,
  onDone,
}: {
  branchId: string;
  suppliers: SupplierAccount[];
  initialSupplierId: string;
  today: string;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const [type, setType] = useState<'pago' | 'cargo'>('pago');
  const [supplierId, setSupplierId] = useState(initialSupplierId);
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(today);
  const accounts = useResource(branchId, () => suiteApi.accounts(branchId));
  const supplier = suppliers.find((s) => s.id === supplierId);
  const active = suppliers.filter((s) => s.active || s.id === supplierId || s.balanceCents > 0);
  return (
    <FormDialog
      title="Nueva transacción"
      submitLabel={type === 'pago' ? 'Registrar pago' : 'Registrar cargo'}
      onClose={onClose}
      onSubmit={async () => {
        const amountCents = requireMoney(parseMoney(amount), 'el importe');
        if (type === 'pago') {
          await suiteApi.paySupplier(branchId, supplierId, {
            amountCents,
            bankAccountId: accountId,
            paidOn: date,
          });
        } else {
          await suiteApi.chargeSupplier(branchId, supplierId, {
            amountCents,
            description: description.trim(),
            dueDate: date,
          });
        }
        await onDone(
          type === 'pago'
            ? `Pago de ${formatMxn(amountCents)} registrado.`
            : `Cargo de ${formatMxn(amountCents)} registrado.`,
        );
      }}
    >
      <Tabs
        small
        label="Tipo de transacción"
        tabs={[
          ['pago', 'Pago al proveedor'],
          ['cargo', 'Cargo (le debo)'],
        ]}
        value={type}
        onChange={setType}
      />
      <Field label="Proveedor">
        <select
          required
          value={supplierId}
          onChange={(e) => setSupplierId(e.target.value)}
          className={INPUT}
        >
          <option value="">Elige un proveedor</option>
          {active.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.balanceCents > 0 ? ` · debes ${formatMxn(s.balanceCents)}` : ''}
            </option>
          ))}
        </select>
      </Field>
      {type === 'pago' && supplier && (
        <Notice kind={supplier.payableCents > 0 ? 'ok' : 'warn'}>
          {supplier.payableCents > 0 ? (
            <button
              type="button"
              className="min-h-[24px] text-left font-semibold underline"
              onClick={() => setAmount((supplier.payableCents / 100).toFixed(2))}
            >
              Pagar todo: {formatMxn(supplier.payableCents)}
            </button>
          ) : (
            'No hay compras ni cargos por pagar de este proveedor.'
          )}
          {supplier.pendingExpensesCents > 0 && (
            <p className="mt-1">
              Además hay {formatMxn(supplier.pendingExpensesCents)} en gastos pendientes; esos se
              pagan desde Gastos.
            </p>
          )}
        </Notice>
      )}
      <MoneyField value={amount} onChange={setAmount} />
      {type === 'pago' ? (
        <>
          <Field label="¿De qué cuenta salió el dinero?">
            <select
              required
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className={INPUT}
            >
              <option value="">{accounts.loading ? 'Cargando cuentas…' : 'Elige una cuenta'}</option>
              {accounts.data?.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          {accounts.error && <Notice kind="error">{accounts.error}</Notice>}
        </>
      ) : (
        <Field label="Concepto">
          <input
            required
            minLength={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Factura 125, servicio de limpieza…"
            className={INPUT}
          />
        </Field>
      )}
      <DateField
        label={type === 'pago' ? 'Fecha de pago' : 'Vence el'}
        value={date}
        onChange={setDate}
      />
    </FormDialog>
  );
}

const MoneyField = ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
  <Field label="Importe">
    <MoneyInput label="Importe" value={value} onChange={onChange} />
  </Field>
);
