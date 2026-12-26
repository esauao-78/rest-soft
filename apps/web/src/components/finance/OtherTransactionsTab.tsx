'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import {
  OTHER_TRANSACTION_CATEGORIES,
  formatMxn,
  type OtherTransactionCategory,
  type OtherTransactionRecord,
} from '@mesa-norte/contracts';
import { suiteApi, type AccountsResponse } from '@/lib/suite-api';
import { dayLabel, inRange, newPeriod, parseMoney, periodRange, sumBy } from '@/lib/suite';
import { useResource } from '@/components/suite/hooks';
import {
  BUTTON,
  DataTable,
  DateField,
  ExportButton,
  Facts,
  Field,
  FilterSelect,
  FormDialog,
  INPUT,
  Kpis,
  MasterDetail,
  MoneyInput,
  Notice,
  PeriodFilter,
  Toolbar,
  requireMoney,
  type Column,
} from '@/components/suite/kit';
import type { FinanceTabProps } from './types';

const CATEGORIES = Object.entries(OTHER_TRANSACTION_CATEGORIES) as Array<
  [OtherTransactionCategory, (typeof OTHER_TRANSACTION_CATEGORIES)[OtherTransactionCategory]]
>;

export function OtherTransactionsTab({ branchId, onDone }: FinanceTabProps) {
  const { data, loading, error, reload } = useResource(branchId, async () => {
    const [list, accounts] = await Promise.all([
      suiteApi.otherTransactions(branchId),
      suiteApi.accounts(branchId),
    ]);
    return { rows: list.transactions, accounts };
  });
  const [period, setPeriod] = useState(() => newPeriod('mes'));
  const [category, setCategory] = useState('');
  const [account, setAccount] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'new' | 'delete' | null>(null);
  const accountName = (id: string) =>
    data?.accounts.accounts.find((a) => a.id === id)?.name ?? 'Cuenta';
  const range = periodRange(period);
  const rows = (data?.rows ?? []).filter(
    (t) =>
      inRange(t.date, range) &&
      (!category || t.category === category) &&
      (!account || t.bankAccountId === account),
  );
  const selected = data?.rows.find((t) => t.id === selectedId) ?? null;
  const done = async (message: string) => {
    await reload();
    await onDone(message);
  };
  const columns: Array<Column<OtherTransactionRecord>> = [
    { label: 'Fecha', value: (t) => dayLabel(t.date) },
    { label: 'Categoría', value: (t) => OTHER_TRANSACTION_CATEGORIES[t.category].label },
    { label: 'Descripción', value: (t) => t.description, wide: true },
    { label: 'Cuenta', value: (t) => accountName(t.bankAccountId), wide: true },
    {
      label: 'Valor',
      value: (t) => t.amountCents / 100,
      render: (t) => formatMxn(t.amountCents),
      right: true,
    },
  ];
  return (
    <>
      {error && <Notice kind="error">{error}</Notice>}
      <p className="text-sm text-[#48606A]">
        Dinero que entra o sale y no viene de ventas ni de gastos: aportaciones de socios,
        préstamos, impuestos, compra de equipo.
      </p>
      <Toolbar
        onClear={() => {
          setPeriod(newPeriod('mes'));
          setCategory('');
          setAccount('');
        }}
        actions={
          <>
            <ExportButton name="otras-transacciones" rows={rows} columns={columns} />
            <button
              type="button"
              disabled={!data}
              onClick={() => setDialog('new')}
              className={BUTTON.primary}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Nueva transacción
            </button>
          </>
        }
      >
        <PeriodFilter value={period} onChange={setPeriod} />
        <FilterSelect
          label="Categoría"
          all="Todas"
          value={category}
          onChange={setCategory}
          options={CATEGORIES.map(([key, c]) => [key, c.label] as const)}
        />
        <FilterSelect
          label="Cuenta"
          all="Todas"
          value={account}
          onChange={setAccount}
          options={(data?.accounts.accounts ?? []).map((a) => [a.id, a.name] as const)}
        />
      </Toolbar>
      <Kpis
        items={[
          { label: 'Registros', value: String(rows.length) },
          { label: 'Entradas', value: formatMxn(sumBy(rows, (t) => Math.max(0, t.amountCents))) },
          { label: 'Salidas', value: formatMxn(sumBy(rows, (t) => Math.min(0, t.amountCents))) },
        ]}
      />
      <MasterDetail
        title="Detalle de la transacción"
        hint="Selecciona una transacción para ver su detalle"
        onClose={() => setSelectedId(null)}
        detail={
          selected && (
            <>
              <Facts
                rows={[
                  ['Fecha', dayLabel(selected.date)],
                  ['Categoría', OTHER_TRANSACTION_CATEGORIES[selected.category].label],
                  ['Descripción', selected.description],
                  ['Cuenta', accountName(selected.bankAccountId)],
                  ['Valor', formatMxn(selected.amountCents)],
                  ['Registró', selected.createdBy],
                ]}
              />
              <button
                type="button"
                onClick={() => setDialog('delete')}
                className={`${BUTTON.danger} w-full`}
              >
                Eliminar
              </button>
            </>
          )
        }
      >
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(t) => t.id}
          rowLabel={(t) => t.description}
          selected={selectedId}
          onSelect={setSelectedId}
          loading={loading}
          empty="No hay otras transacciones en este periodo."
        />
      </MasterDetail>
      {dialog === 'new' && data && (
        <NewTransactionDialog
          accounts={data.accounts}
          onClose={() => setDialog(null)}
          onSave={async (body) => {
            await suiteApi.createOtherTransaction(branchId, body);
            await done('Transacción guardada.');
          }}
        />
      )}
      {dialog === 'delete' && selected && (
        <FormDialog
          danger
          title="Eliminar transacción"
          submitLabel="Eliminar"
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            await suiteApi.deleteOtherTransaction(branchId, selected.id);
            setSelectedId(null);
            await done('Transacción eliminada.');
          }}
        >
          <p className="text-sm">
            Se elimina «{selected.description}» y se corrige el saldo de{' '}
            {accountName(selected.bankAccountId)}.
          </p>
        </FormDialog>
      )}
    </>
  );
}

function NewTransactionDialog({
  accounts,
  onClose,
  onSave,
}: {
  accounts: AccountsResponse;
  onClose: () => void;
  onSave: (body: Parameters<typeof suiteApi.createOtherTransaction>[1]) => Promise<void>;
}) {
  const [category, setCategory] = useState<OtherTransactionCategory | ''>('');
  const [description, setDescription] = useState('');
  const [bankAccountId, setAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(accounts.today);
  const group = (sign: 1 | -1) =>
    CATEGORIES.filter(([, c]) => c.sign === sign).map(([key, c]) => (
      <option key={key} value={key}>
        {c.label}
      </option>
    ));
  return (
    <FormDialog
      title="Nueva transacción"
      submitLabel="Guardar"
      onClose={onClose}
      onSubmit={async () => {
        if (!category) throw new Error('Elige una categoría.');
        await onSave({
          category,
          description: description.trim(),
          bankAccountId,
          date,
          amountCents: requireMoney(parseMoney(amount), 'el importe'),
        });
      }}
    >
      <Field label="Categoría">
        <select
          required
          value={category}
          onChange={(e) => setCategory(e.target.value as OtherTransactionCategory)}
          className={INPUT}
        >
          <option value="">Elige una categoría</option>
          <optgroup label="Entra dinero">{group(1)}</optgroup>
          <optgroup label="Sale dinero">{group(-1)}</optgroup>
        </select>
      </Field>
      <Field label="Descripción">
        <input
          required
          minLength={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={INPUT}
        />
      </Field>
      <Field label="Cuenta">
        <select
          required
          value={bankAccountId}
          onChange={(e) => setAccountId(e.target.value)}
          className={INPUT}
        >
          <option value="">Elige una cuenta</option>
          {accounts.accounts
            .filter((a) => a.active !== false)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Importe">
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <DateField label="Fecha" value={date} onChange={setDate} />
      </div>
    </FormDialog>
  );
}
