'use client';

import { useState } from 'react';
import { ArrowLeft, Plus } from 'lucide-react';
import { formatMxn, type AccountReconciliation } from '@mesa-norte/contracts';
import { suiteApi } from '@/lib/suite-api';
import { dayLabel, newPeriod, parseMoney, periodRange, sumBy, todayIso } from '@/lib/suite';
import { useResource } from '@/components/suite/hooks';
import {
  BUTTON,
  Badge,
  DataTable,
  DateField,
  Field,
  FilterSelect,
  FormDialog,
  INPUT,
  Kpis,
  MoneyInput,
  Notice,
  Toolbar,
  type Column,
} from '@/components/suite/kit';
import type { FinanceTabProps } from './types';

export function ReconciliationsTab({ branchId, onDone }: FinanceTabProps) {
  const { data, loading, error, reload } = useResource(branchId, async () => {
    const [list, accounts] = await Promise.all([
      suiteApi.reconciliations(branchId),
      suiteApi.accounts(branchId),
    ]);
    return { rows: list.reconciliations, accounts: accounts.accounts };
  });
  const [account, setAccount] = useState('');
  const [status, setStatus] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const accountOf = (id: string) => data?.accounts.find((a) => a.id === id);

  if (openId) {
    return (
      <ReconciliationDetailView
        branchId={branchId}
        id={openId}
        accountName={(id) => accountOf(id)?.name ?? 'Cuenta'}
        onBack={async (message) => {
          setOpenId(null);
          await reload();
          if (message) await onDone(message);
        }}
      />
    );
  }

  const rows = (data?.rows ?? []).filter(
    (r) => (!account || r.bankAccountId === account) && (!status || r.status === status),
  );
  const columns: Array<Column<AccountReconciliation>> = [
    { label: 'Período', value: (r) => `${dayLabel(r.from)} al ${dayLabel(r.to)}` },
    { label: 'Cuenta', value: (r) => accountOf(r.bankAccountId)?.name },
    { label: 'Banco', value: (r) => accountOf(r.bankAccountId)?.bankName, wide: true },
    {
      label: 'Estado',
      value: (r) => r.status,
      render: (r) => (
        <Badge tone={r.status === 'conciliada' ? 'ok' : 'warn'}>
          {r.status === 'conciliada' ? 'Conciliada' : 'En proceso'}
        </Badge>
      ),
    },
  ];
  const newButton = (label: string) => (
    <button
      type="button"
      disabled={!data}
      onClick={() => setCreating(true)}
      className={BUTTON.primary}
    >
      <Plus className="h-4 w-4" aria-hidden="true" />
      {label}
    </button>
  );
  return (
    <>
      {error && <Notice kind="error">{error}</Notice>}
      <Toolbar
        onClear={() => {
          setAccount('');
          setStatus('');
        }}
        actions={newButton('Nueva conciliación')}
      >
        <FilterSelect
          label="Cuenta bancaria"
          all="Todas"
          value={account}
          onChange={setAccount}
          options={(data?.accounts ?? []).map((a) => [a.id, a.name] as const)}
        />
        <FilterSelect
          label="Estado"
          value={status}
          onChange={setStatus}
          options={[
            ['en_proceso', 'En proceso'],
            ['conciliada', 'Conciliadas'],
          ]}
        />
      </Toolbar>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowLabel={(r) => `conciliación del ${dayLabel(r.from)}`}
        onSelect={setOpenId}
        loading={loading}
        empty={
          data?.rows.length ? (
            'No hay conciliaciones con estos filtros.'
          ) : (
            <div className="space-y-3">
              <p className="text-base font-bold text-[#162A32]">Sin conciliaciones todavía</p>
              <p>Compara tu estado de cuenta con lo registrado en Restia para encontrar faltantes.</p>
              {newButton('Crear primera conciliación')}
            </div>
          )
        }
      />
      {creating && data && (
        <NewReconciliationDialog
          accounts={data.accounts.filter((a) => a.active !== false)}
          onClose={() => setCreating(false)}
          onSave={async (body) => {
            const { reconciliation } = await suiteApi.createReconciliation(branchId, body);
            await reload();
            setOpenId(reconciliation.id);
          }}
        />
      )}
    </>
  );
}

function NewReconciliationDialog({
  accounts,
  onClose,
  onSave,
}: {
  accounts: Array<{ id: string; name: string }>;
  onClose: () => void;
  onSave: (body: Parameters<typeof suiteApi.createReconciliation>[1]) => Promise<void>;
}) {
  const [bankAccountId, setAccountId] = useState('');
  const [range, setRange] = useState(() => ({
    from: periodRange(newPeriod('mes')).from,
    to: todayIso(),
  }));
  const [balance, setBalance] = useState('');
  return (
    <FormDialog
      title="Nueva conciliación"
      submitLabel="Empezar"
      onClose={onClose}
      onSubmit={async () => {
        const statementBalanceCents = parseMoney(balance);
        if (statementBalanceCents === null) throw new Error('Escribe el saldo final.');
        await onSave({ bankAccountId, ...range, statementBalanceCents });
      }}
    >
      <Field label="Cuenta">
        <select
          required
          value={bankAccountId}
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
      <div className="grid grid-cols-2 gap-3">
        <DateField
          label="Desde"
          value={range.from}
          onChange={(from) => setRange((p) => ({ ...p, from }))}
        />
        <DateField
          label="Hasta"
          value={range.to}
          onChange={(to) => setRange((p) => ({ ...p, to }))}
        />
      </div>
      <Field label="Saldo final" hint="El que dice tu estado de cuenta al último día.">
        <MoneyInput value={balance} onChange={setBalance} />
      </Field>
    </FormDialog>
  );
}

function ReconciliationDetailView({
  branchId,
  id,
  accountName,
  onBack,
}: {
  branchId: string;
  id: string;
  accountName: (id: string) => string;
  onBack: (message?: string) => Promise<void>;
}) {
  const { data, error, reload } = useResource(`${branchId}|${id}`, () =>
    suiteApi.reconciliation(branchId, id),
  );
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const run = async (action: () => Promise<unknown>, after?: () => Promise<void>) => {
    setBusy(true);
    setFailure(null);
    try {
      await action();
      await (after ?? reload)();
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'No se pudo guardar.');
    } finally {
      setBusy(false);
    }
  };
  const record = data?.reconciliation;
  const locked = record?.status === 'conciliada';
  const checkedIds = (data?.movements ?? []).filter((m) => m.checked).map((m) => m.id);
  const allChecked = data !== null && checkedIds.length === data.movements.length;
  const save = (checkedMovementIds: string[]) =>
    void run(() => suiteApi.updateReconciliation(branchId, id, { checkedMovementIds }));

  return (
    <>
      <button type="button" onClick={() => void onBack()} className={BUTTON.plain}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Conciliaciones
      </button>
      {(error ?? failure) && <Notice kind="error">{error ?? failure}</Notice>}
      {data && record && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-bold">
              {accountName(record.bankAccountId)}, {dayLabel(record.from)} al {dayLabel(record.to)}
            </h2>
            <Badge tone={locked ? 'ok' : 'warn'}>{locked ? 'Conciliada' : 'En proceso'}</Badge>
          </div>
          <Kpis
            items={[
              {
                label: 'Saldo del estado de cuenta',
                value: formatMxn(record.statementBalanceCents),
              },
              { label: 'Saldo en Restia', value: formatMxn(data.bookBalanceCents) },
              {
                label: 'Sin aparecer en el banco',
                value: formatMxn(data.outstandingCents),
                hint: `${data.movements.length - checkedIds.length} movimientos sin marcar`,
              },
              {
                label: 'Diferencia',
                value: formatMxn(data.differenceCents),
                tone: data.differenceCents === 0 ? 'ok' : 'error',
              },
            ]}
          />
          <p className="text-sm text-[#48606A]">
            Marca cada movimiento que veas en tu estado de cuenta. Cuando la diferencia sea cero, la
            cuenta concilia.
          </p>
          <div className="flex flex-wrap gap-2">
            {locked ? (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(() =>
                    suiteApi.updateReconciliation(branchId, id, { status: 'en_proceso' }),
                  )
                }
                className={BUTTON.plain}
              >
                Volver a abrir
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busy || data.differenceCents !== 0}
                  onClick={() =>
                    void run(
                      () => suiteApi.updateReconciliation(branchId, id, { status: 'conciliada' }),
                      () => onBack('Cuenta conciliada.'),
                    )
                  }
                  className={BUTTON.primary}
                >
                  Terminar conciliación
                </button>
                <button
                  type="button"
                  disabled={busy || data.movements.length === 0}
                  onClick={() => save(allChecked ? [] : data.movements.map((m) => m.id))}
                  className={BUTTON.plain}
                >
                  {allChecked ? 'Desmarcar todos' : 'Marcar todos'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setEditing(true)}
                  className={BUTTON.plain}
                >
                  Corregir saldo
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm('¿Eliminar esta conciliación? Tus movimientos no cambian.')) {
                      void run(
                        () => suiteApi.deleteReconciliation(branchId, id),
                        () => onBack('Conciliación eliminada.'),
                      );
                    }
                  }}
                  className={BUTTON.danger}
                >
                  Eliminar
                </button>
              </>
            )}
          </div>
          <DataTable
            rows={data.movements}
            rowKey={(m) => m.id}
            columns={[
              {
                label: 'En el banco',
                value: (m) => (m.checked ? 'Sí' : 'No'),
                render: (m) => (
                  <label className="-m-3 inline-flex p-3">
                    <input
                      type="checkbox"
                      aria-label={`${m.description} aparece en el banco`}
                      checked={m.checked}
                      disabled={locked || busy}
                      onChange={() =>
                        save(
                          m.checked
                            ? checkedIds.filter((x) => x !== m.id)
                            : [...checkedIds, m.id],
                        )
                      }
                      className="h-5 w-5 accent-[#103D40]"
                    />
                  </label>
                ),
              },
              { label: 'Fecha', value: (m) => dayLabel(m.date) },
              { label: 'Descripción', value: (m) => m.description },
              {
                label: 'Importe',
                value: (m) => m.amountCents / 100,
                render: (m) => formatMxn(m.amountCents),
                right: true,
              },
            ]}
            empty="La cuenta no tiene movimientos en estas fechas."
          />
          <p className="text-sm text-[#48606A]">
            Entradas {formatMxn(sumBy(data.movements, (m) => Math.max(0, m.amountCents)))} · Salidas{' '}
            {formatMxn(sumBy(data.movements, (m) => Math.min(0, m.amountCents)))}
          </p>
          {editing && (
            <BalanceDialog
              cents={record.statementBalanceCents}
              onClose={() => setEditing(false)}
              onSave={async (statementBalanceCents) => {
                await suiteApi.updateReconciliation(branchId, id, { statementBalanceCents });
                await reload();
              }}
            />
          )}
        </>
      )}
    </>
  );
}

function BalanceDialog({
  cents,
  onClose,
  onSave,
}: {
  cents: number;
  onClose: () => void;
  onSave: (cents: number) => Promise<void>;
}) {
  const [balance, setBalance] = useState((cents / 100).toFixed(2));
  return (
    <FormDialog
      title="Corregir saldo"
      submitLabel="Guardar"
      onClose={onClose}
      onSubmit={async () => {
        const next = parseMoney(balance);
        if (next === null) throw new Error('Escribe el saldo final.');
        await onSave(next);
      }}
    >
      <Field label="Saldo final del estado de cuenta">
        <MoneyInput value={balance} onChange={setBalance} />
      </Field>
    </FormDialog>
  );
}
