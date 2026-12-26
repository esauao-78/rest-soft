'use client';

import { useState } from 'react';
import { ArrowRightLeft, Plus, Upload } from 'lucide-react';
import { bankAccountKind, formatMxn, type BankAccountRecord } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { suiteApi, type AccountsResponse } from '@/lib/suite-api';
import { matchesText, parseMoney, sumBy } from '@/lib/suite';
import { useResource } from '@/components/suite/hooks';
import {
  BUTTON,
  Badge,
  DataTable,
  DateField,
  ExportButton,
  Field,
  FormDialog,
  INPUT,
  Kpis,
  MoneyInput,
  Notice,
  Toggle,
  Toolbar,
  requireMoney,
  type Column,
} from '@/components/suite/kit';
import type { FinanceTabProps } from './types';

interface Row {
  id: string;
  name: string;
  bank: string;
  number: string;
  balanceCents: number;
  account: BankAccountRecord | null;
}

export function AccountsTab({ branchId, onDone }: FinanceTabProps) {
  const { data, loading, error, reload } = useResource(branchId, () => suiteApi.accounts(branchId));
  const [search, setSearch] = useState('');
  const [inactive, setInactive] = useState(false);
  const [form, setForm] = useState<{ account: BankAccountRecord | null } | null>(null);
  const [dialog, setDialog] = useState<'transfer' | 'import' | null>(null);
  const done = async (message: string) => {
    await reload();
    await onDone(message);
  };
  const rows: Row[] = [
    ...(inactive
      ? []
      : (data?.drawers ?? []).map((d) => ({
          id: d.id,
          name: d.name,
          bank: 'Caja física',
          number: '',
          balanceCents: d.balanceCents,
          account: null,
        }))),
    ...(data?.accounts ?? [])
      .filter((a) => (a.active === false) === inactive)
      .map((a) => ({
        id: a.id,
        name: a.name,
        bank: bankAccountKind(a) === 'efectivo' ? 'Efectivo' : a.bankName,
        number: a.last4 ? `•••• ${a.last4}` : '',
        balanceCents: a.balanceCents,
        account: a,
      })),
  ].filter((r) => matchesText(search, r.name, r.bank));
  const isBank = (r: Row) => r.account !== null && bankAccountKind(r.account) === 'banco';

  const columns: Array<Column<Row>> = [
    { label: 'Nombre', value: (r) => r.name },
    { label: 'Banco', value: (r) => r.bank, wide: true },
    { label: 'N.º de cuenta', value: (r) => r.number, wide: true },
    {
      label: 'Saldo',
      value: (r) => r.balanceCents / 100,
      render: (r) => formatMxn(r.balanceCents),
      right: true,
    },
    {
      label: 'Se edita en',
      value: (r) => (r.account ? 'Aquí' : 'Arqueos de caja'),
      render: (r) =>
        r.account ? (
          <span className="text-[#134B9A] underline">Editar</span>
        ) : (
          <Badge tone="muted">Automática</Badge>
        ),
      wide: true,
    },
  ];

  return (
    <>
      {error && <Notice kind="error">{error}</Notice>}
      <Toolbar
        search={{ value: search, onChange: setSearch, placeholder: 'Buscar cuenta' }}
        actions={
          <>
            <Toggle label="Cuentas inactivas" checked={inactive} onChange={setInactive} />
            <ExportButton name="cuentas" rows={rows} columns={columns.slice(0, 4)} />
            <button
              type="button"
              disabled={!data}
              onClick={() => setDialog('import')}
              className={BUTTON.plain}
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              Importar movimientos
            </button>
            <button
              type="button"
              disabled={!data}
              onClick={() => setDialog('transfer')}
              className={BUTTON.plain}
            >
              <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
              Nueva transferencia
            </button>
            <button
              type="button"
              disabled={!data}
              onClick={() => setForm({ account: null })}
              className={BUTTON.primary}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Nueva cuenta
            </button>
          </>
        }
      />
      <Kpis
        items={[
          { label: 'Dinero total', value: formatMxn(sumBy(rows, (r) => r.balanceCents)) },
          {
            label: 'En bancos',
            value: formatMxn(sumBy(rows.filter(isBank), (r) => r.balanceCents)),
          },
          {
            label: 'En efectivo',
            value: formatMxn(sumBy(rows.filter((r) => !isBank(r)), (r) => r.balanceCents)),
          },
        ]}
      />
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowLabel={(r) => r.name}
        onSelect={(id) => {
          const account = data?.accounts.find((a) => a.id === id);
          if (account) setForm({ account });
        }}
        loading={loading}
        empty={inactive ? 'No tienes cuentas inactivas.' : 'Agrega tu primera cuenta.'}
      />
      {form && (
        <AccountDialog
          account={form.account}
          onClose={() => setForm(null)}
          onSave={async (body) => {
            await suiteApi.saveAccount(branchId, form.account?.id ?? null, body);
            await done('Cuenta guardada.');
          }}
        />
      )}
      {data && dialog === 'transfer' && (
        <TransferDialog
          data={data}
          onClose={() => setDialog(null)}
          onSave={async (body) => {
            await suiteApi.transfer(branchId, body);
            await done('Transferencia registrada.');
          }}
        />
      )}
      {data && dialog === 'import' && (
        <ImportDialog
          accounts={data.accounts.filter((a) => a.active !== false)}
          onClose={() => setDialog(null)}
          onSave={async (bankAccountId, csvText) => {
            const res = await apiClient.importBankStatement(branchId, { bankAccountId, csvText });
            await done(
              `${res.importedCount} movimientos importados${
                res.duplicatesSkipped ? `, ${res.duplicatesSkipped} ya estaban` : ''
              }.`,
            );
          }}
        />
      )}
    </>
  );
}

function AccountDialog({
  account,
  onClose,
  onSave,
}: {
  account: BankAccountRecord | null;
  onClose: () => void;
  onSave: (body: Parameters<typeof suiteApi.saveAccount>[2]) => Promise<void>;
}) {
  const [kind, setKind] = useState<'banco' | 'efectivo'>(
    account ? bankAccountKind(account) : 'banco',
  );
  const [name, setName] = useState(account?.name ?? '');
  const [bankName, setBankName] = useState(account?.bankName ?? '');
  const [last4, setLast4] = useState(account?.last4 ?? '');
  const [opening, setOpening] = useState('');
  const [active, setActive] = useState(account?.active !== false);
  return (
    <FormDialog
      title={account ? 'Editar cuenta' : 'Nueva cuenta'}
      submitLabel="Guardar"
      onClose={onClose}
      onSubmit={async () => {
        const openingBalanceCents = opening.trim() ? parseMoney(opening) : 0;
        if (openingBalanceCents === null) throw new Error('Escribe el saldo inicial.');
        await onSave({
          name: name.trim(),
          kind,
          bankName: kind === 'banco' ? bankName.trim() : 'Efectivo',
          last4: kind === 'banco' ? last4 : '',
          ...(account ? { active } : { openingBalanceCents }),
        });
      }}
    >
      <Field label="Tipo">
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
          className={INPUT}
        >
          <option value="banco">Cuenta de banco</option>
          <option value="efectivo">Efectivo guardado (caja fuerte)</option>
        </select>
      </Field>
      <Field label="Nombre">
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={kind === 'banco' ? 'Cuenta principal' : 'Caja fuerte'}
          className={INPUT}
        />
      </Field>
      {kind === 'banco' && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Banco">
            <input
              required
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className={INPUT}
            />
          </Field>
          <Field label="Últimos 4 dígitos">
            <input
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              value={last4}
              onChange={(e) => setLast4(e.target.value.replace(/\D/g, ''))}
              className={INPUT}
            />
          </Field>
        </div>
      )}
      {account ? (
        <Field label="Estado" hint="Una cuenta inactiva ya no aparece al registrar pagos.">
          <select
            value={active ? 'si' : 'no'}
            onChange={(e) => setActive(e.target.value === 'si')}
            className={INPUT}
          >
            <option value="si">Activa</option>
            <option value="no">Inactiva</option>
          </select>
        </Field>
      ) : (
        <Field label="Saldo inicial" hint="Lo que tiene la cuenta hoy.">
          <MoneyInput value={opening} onChange={setOpening} required={false} />
        </Field>
      )}
    </FormDialog>
  );
}

function TransferDialog({
  data,
  onClose,
  onSave,
}: {
  data: AccountsResponse;
  onClose: () => void;
  onSave: (body: Parameters<typeof suiteApi.transfer>[1]) => Promise<void>;
}) {
  const accounts = data.accounts.filter((a) => a.active !== false);
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(data.today);
  const [description, setDescription] = useState('');
  const select = (label: string, value: string, onChange: (id: string) => void, except: string) => (
    <Field label={label}>
      <select required value={value} onChange={(e) => onChange(e.target.value)} className={INPUT}>
        <option value="">Elige una cuenta</option>
        {accounts
          .filter((a) => a.id !== except)
          .map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({formatMxn(a.balanceCents)})
            </option>
          ))}
      </select>
    </Field>
  );
  return (
    <FormDialog
      title="Nueva transferencia"
      submitLabel="Registrar"
      onClose={onClose}
      onSubmit={() =>
        onSave({
          fromAccountId: fromId,
          toAccountId: toId,
          amountCents: requireMoney(parseMoney(amount), 'el importe'),
          date,
          description: description.trim() || undefined,
        })
      }
    >
      <p className="text-sm text-[#48606A]">
        Registra dinero que ya moviste entre tus cuentas. No cambia tus ganancias. Para sacar
        efectivo de una caja usa «Nuevo movimiento» en Ventas y cajas.
      </p>
      {select('Sale de', fromId, setFromId, toId)}
      {select('Entra a', toId, setToId, fromId)}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Importe">
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <DateField label="Fecha" value={date} onChange={setDate} />
      </div>
      <Field label="Comentario (opcional)">
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={INPUT}
        />
      </Field>
    </FormDialog>
  );
}

function ImportDialog({
  accounts,
  onClose,
  onSave,
}: {
  accounts: BankAccountRecord[];
  onClose: () => void;
  onSave: (bankAccountId: string, csvText: string) => Promise<void>;
}) {
  const [accountId, setAccountId] = useState('');
  const [csv, setCsv] = useState('');
  return (
    <FormDialog
      title="Importar movimientos del banco"
      submitLabel="Importar"
      onClose={onClose}
      onSubmit={async () => {
        if (!csv.trim()) throw new Error('Elige un archivo CSV.');
        await onSave(accountId, csv);
      }}
    >
      <p className="text-sm text-[#48606A]">
        CSV con las columnas fecha, referencia, descripcion y monto_pesos (negativo si salió
        dinero).
      </p>
      <Notice kind="warn">
        Importa solo movimientos que no estén ya en Restia. Los gastos, cobros y transferencias que
        capturaste aquí se sumarían dos veces.
      </Notice>
      <Field label="Cuenta">
        <select
          required
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          className={INPUT}
        >
          <option value="">Elige una cuenta</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Archivo CSV">
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void file.text().then(setCsv);
            else setCsv('');
          }}
          className="block w-full text-sm file:mr-3 file:min-h-[44px] file:rounded-lg file:border file:border-solid file:border-[#C3CDD2] file:bg-white file:px-4 file:font-semibold"
        />
      </Field>
    </FormDialog>
  );
}
