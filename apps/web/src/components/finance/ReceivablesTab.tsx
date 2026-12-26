'use client';

import { useState } from 'react';
import { Plus, Settings2 } from 'lucide-react';
import {
  RECEIVABLE_CHANNEL_LABELS,
  formatMxn,
  type PaymentTerms,
  type ReceivableRow,
  type ReceivablesResponse,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { suiteApi } from '@/lib/suite-api';
import {
  dayLabel,
  inRange,
  matchesText,
  newPeriod,
  parseMoney,
  periodRange,
  sumBy,
} from '@/lib/suite';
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

const EMPTY = { status: '', account: '', channel: '' };

export function ReceivablesTab({ branchId, onDone }: FinanceTabProps) {
  const { data, loading, error, reload } = useResource(branchId, () =>
    suiteApi.receivables(branchId),
  );
  const [filters, setFilters] = useState(EMPTY);
  const [period, setPeriod] = useState(() => newPeriod('mes'));
  const [search, setSearch] = useState('');
  const [checked, setChecked] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'settle' | 'terms' | 'new' | 'undo' | null>(null);

  const all = data?.rows ?? [];
  const accountName = (id: string | null) =>
    data?.accounts.find((a) => a.id === id)?.name ?? 'Sin elegir';
  const range = periodRange(period);
  const rows = all.filter(
    (r) =>
      inRange(r.dueDate, range) &&
      (!filters.status || r.status === filters.status) &&
      (!filters.account || r.bankAccountId === filters.account) &&
      (!filters.channel || r.channel === filters.channel) &&
      matchesText(search, r.reference),
  );
  const pending = rows.filter((r) => r.status === 'por_cobrar');
  const collected = rows.filter((r) => r.status === 'cobrada');
  const chosen = all.filter((r) => checked.includes(r.id) && r.status === 'por_cobrar');
  const selected = all.find((r) => r.id === selectedId) ?? null;
  const done = async (message: string) => {
    setChecked([]);
    await reload();
    await onDone(message);
  };
  const toggle = (id: string) =>
    setChecked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const columns: Array<Column<ReceivableRow>> = [
    { label: 'Fecha de pago', value: (r) => dayLabel(r.dueDate) },
    {
      label: 'Procesador',
      value: (r) => RECEIVABLE_CHANNEL_LABELS[r.channel],
      render: (r) => (
        <>
          <span className="block">{RECEIVABLE_CHANNEL_LABELS[r.channel]}</span>
          <span className="block text-xs text-[#48606A]">{r.reference}</span>
        </>
      ),
    },
    {
      label: 'Estado',
      value: (r) => (r.status === 'cobrada' ? 'Cobrada' : 'Por cobrar'),
      render: (r) => (
        <Badge tone={r.status === 'cobrada' ? 'ok' : 'warn'}>
          {r.status === 'cobrada' ? 'Cobrada' : 'Por cobrar'}
        </Badge>
      ),
      wide: true,
    },
    {
      label: 'Importe bruto',
      value: (r) => r.grossCents / 100,
      render: (r) => formatMxn(r.grossCents),
      right: true,
      wide: true,
    },
    {
      label: 'Comisiones',
      value: (r) => r.feeCents / 100,
      render: (r) => formatMxn(r.feeCents),
      right: true,
      wide: true,
    },
    {
      label: 'Importe neto',
      value: (r) => r.netCents / 100,
      render: (r) => formatMxn(r.netCents),
      right: true,
    },
    {
      label: 'Fecha de cobro',
      value: (r) => r.collectedOn && dayLabel(r.collectedOn),
      wide: true,
    },
  ];
  // La casilla no es un dato: se ve en la tabla, no en el archivo exportado
  const tableColumns: Array<Column<ReceivableRow>> = [
    {
      label: '✓',
      value: () => '',
      render: (r) =>
        r.status === 'por_cobrar' ? (
          <label className="-m-3 inline-flex p-3">
            <input
              type="checkbox"
              aria-label={`Elegir ${r.reference}`}
              checked={checked.includes(r.id)}
              onChange={() => toggle(r.id)}
              className="h-5 w-5 accent-[#103D40]"
            />
          </label>
        ) : null,
    },
    ...columns.map((c, index) =>
      index === 0
        ? {
            ...c,
            render: (r: ReceivableRow) => (
              <button
                type="button"
                onClick={() => setSelectedId(r.id)}
                className="min-h-[40px] font-semibold hover:underline"
              >
                {dayLabel(r.dueDate)}
              </button>
            ),
          }
        : c,
    ),
  ];

  return (
    <>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
        <p className="min-w-0 flex-1 basis-64 text-sm text-[#48606A]">
          Las tarjetas y transferencias que cobras aparecen aquí hasta que el dinero llega a tu
          cuenta. Configura plazos y comisiones para que los netos sean correctos.
        </p>
        <button
          type="button"
          disabled={!data}
          onClick={() => setDialog('terms')}
          className={BUTTON.plain}
        >
          <Settings2 className="h-4 w-4" aria-hidden="true" />
          Configurar medios
        </button>
      </div>
      <Toolbar
        search={{ value: search, onChange: setSearch, placeholder: 'Buscar folio o cliente' }}
        onClear={() => {
          setFilters(EMPTY);
          setPeriod(newPeriod('mes'));
          setSearch('');
        }}
        actions={
          <>
            <ExportButton name="cuentas-a-cobrar" rows={rows} columns={columns} />
            <button type="button" onClick={() => setDialog('new')} className={BUTTON.primary}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Nueva cuenta a cobrar
            </button>
          </>
        }
      >
        <PeriodFilter value={period} onChange={setPeriod} />
        <FilterSelect
          label="Estado"
          value={filters.status}
          onChange={(status) => setFilters((p) => ({ ...p, status }))}
          options={[
            ['por_cobrar', 'Por cobrar'],
            ['cobrada', 'Cobradas'],
          ]}
        />
        <FilterSelect
          label="Cuenta bancaria"
          all="Todas"
          value={filters.account}
          onChange={(account) => setFilters((p) => ({ ...p, account }))}
          options={(data?.accounts ?? []).map((a) => [a.id, a.name] as const)}
        />
        <FilterSelect
          label="Procesador"
          value={filters.channel}
          onChange={(channel) => setFilters((p) => ({ ...p, channel }))}
          options={Object.entries(RECEIVABLE_CHANNEL_LABELS)}
        />
      </Toolbar>
      <Kpis
        items={[
          { label: 'Cuentas por cobrar', value: formatMxn(sumBy(pending, (r) => r.grossCents)) },
          { label: 'Comisiones pagadas', value: formatMxn(sumBy(collected, (r) => r.feeCents)) },
          { label: 'Neto por cobrar', value: formatMxn(sumBy(pending, (r) => r.netCents)) },
          { label: 'Neto cobrado', value: formatMxn(sumBy(collected, (r) => r.netCents)) },
        ]}
      />
      {pending.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setChecked(chosen.length === pending.length ? [] : pending.map((r) => r.id))
            }
            className={BUTTON.plain}
          >
            {chosen.length === pending.length ? 'Quitar selección' : 'Elegir todas las pendientes'}
          </button>
          <button
            type="button"
            disabled={chosen.length === 0}
            onClick={() => setDialog('settle')}
            className={BUTTON.dark}
          >
            Registrar cobro
            {chosen.length > 0 && ` (${formatMxn(sumBy(chosen, (r) => r.netCents))})`}
          </button>
        </div>
      )}
      <MasterDetail
        title="Detalle del cobro"
        hint="Toca una fecha para ver el detalle"
        onClose={() => setSelectedId(null)}
        detail={
          selected && (
            <>
              <Facts
                rows={[
                  ['Procesador', RECEIVABLE_CHANNEL_LABELS[selected.channel]],
                  ['Referencia', selected.reference],
                  ['Fecha de la venta', dayLabel(selected.date)],
                  ['Fecha de pago', dayLabel(selected.dueDate)],
                  ['Importe bruto', formatMxn(selected.grossCents)],
                  ['Comisión', formatMxn(-selected.feeCents)],
                  ['Importe neto', formatMxn(selected.netCents)],
                  ['Cuenta', accountName(selected.bankAccountId)],
                  Boolean(selected.collectedOn) && ['Cobrado el', dayLabel(selected.collectedOn!)],
                ]}
              />
              {selected.status === 'por_cobrar' ? (
                <button
                  type="button"
                  onClick={() => {
                    setChecked([selected.id]);
                    setDialog('settle');
                  }}
                  className={`${BUTTON.dark} w-full`}
                >
                  Registrar cobro
                </button>
              ) : (
                selected.settlementId && (
                  <button
                    type="button"
                    onClick={() => setDialog('undo')}
                    className={`${BUTTON.danger} w-full`}
                  >
                    Deshacer cobro
                  </button>
                )
              )}
            </>
          )
        }
      >
        <DataTable
          rows={rows}
          columns={tableColumns}
          rowKey={(r) => r.id}
          loading={loading}
          empty="No hay cuentas a cobrar en este periodo."
        />
      </MasterDetail>

      {data && dialog === 'settle' && chosen.length > 0 && (
        <SettleDialog
          rows={chosen}
          data={data}
          onClose={() => setDialog(null)}
          onSave={async (body) => {
            await suiteApi.settleReceivables(branchId, {
              ids: chosen.map((r) => r.id),
              ...body,
            });
            await done('Cobro registrado en tu cuenta.');
          }}
        />
      )}
      {dialog === 'undo' && selected?.settlementId && (
        <FormDialog
          danger
          title="Deshacer cobro"
          submitLabel="Deshacer cobro"
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            await suiteApi.undoSettlement(branchId, selected.settlementId!);
            await done('Cobro deshecho.');
          }}
        >
          <p className="text-sm">
            El depósito completo sale de {accountName(selected.bankAccountId)} y sus{' '}
            {all.filter((r) => r.settlementId === selected.settlementId).length} ventas vuelven a
            quedar por cobrar.
          </p>
        </FormDialog>
      )}
      {data && dialog === 'terms' && (
        <TermsDialog
          data={data}
          onClose={() => setDialog(null)}
          onSave={async (terms) => {
            await suiteApi.saveTerms(branchId, terms);
            await done('Plazos y comisiones guardados.');
          }}
        />
      )}
      {data && dialog === 'new' && (
        <NewReceivableDialog
          today={data.today}
          onClose={() => setDialog(null)}
          onSave={async (body) => {
            await apiClient.createArAp(branchId, { kind: 'por_cobrar', ...body });
            await done('Cuenta a cobrar guardada.');
          }}
        />
      )}
    </>
  );
}

function SettleDialog({
  rows,
  data,
  onClose,
  onSave,
}: {
  rows: ReceivableRow[];
  data: ReceivablesResponse;
  onClose: () => void;
  onSave: (body: { bankAccountId: string; date: string; depositCents: number }) => Promise<void>;
}) {
  const gross = sumBy(rows, (r) => r.grossCents);
  const net = sumBy(rows, (r) => r.netCents);
  const accounts = data.accounts.filter((a) => a.active !== false);
  const [accountId, setAccountId] = useState(
    rows.find((r) => r.bankAccountId)?.bankAccountId ??
      (accounts.length === 1 ? accounts[0]!.id : ''),
  );
  const [date, setDate] = useState(data.today);
  const [deposit, setDeposit] = useState((net / 100).toFixed(2));
  const cents = parseMoney(deposit);
  return (
    <FormDialog
      title="Registrar cobro"
      submitLabel="Registrar cobro"
      onClose={onClose}
      onSubmit={() =>
        onSave({
          bankAccountId: accountId,
          date,
          depositCents: requireMoney(cents, 'lo que llegó a tu cuenta'),
        })
      }
    >
      <Facts
        rows={[
          ['Cobros elegidos', rows.length],
          ['Importe bruto', formatMxn(gross)],
          cents !== null && ['Comisión', formatMxn(gross - cents)],
        ]}
      />
      <Field
        label="Lo que llegó a tu cuenta"
        hint="Si no coincide con el neto calculado, escribe lo que depositó el banco."
      >
        <MoneyInput value={deposit} onChange={setDeposit} />
      </Field>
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
      <DateField label="Fecha del depósito" value={date} onChange={setDate} />
    </FormDialog>
  );
}

function TermsDialog({
  data,
  onClose,
  onSave,
}: {
  data: ReceivablesResponse;
  onClose: () => void;
  onSave: (terms: PaymentTerms[]) => Promise<void>;
}) {
  const [terms, setTerms] = useState(() =>
    data.terms.map((t) => ({
      channel: t.channel,
      percent: String(t.feePercent),
      fixed: (t.feeFixedCents / 100).toFixed(2),
      days: String(t.daysToSettle),
      bankAccountId: t.bankAccountId ?? '',
    })),
  );
  const patch = (index: number, change: Partial<(typeof terms)[number]>) =>
    setTerms((prev) => prev.map((t, i) => (i === index ? { ...t, ...change } : t)));
  return (
    <FormDialog
      title="Plazos y comisiones"
      submitLabel="Guardar"
      onClose={onClose}
      onSubmit={() =>
        onSave(
          terms.map((t) => ({
            channel: t.channel,
            feePercent: Number(t.percent) || 0,
            feeFixedCents: parseMoney(t.fixed) ?? 0,
            daysToSettle: Number(t.days) || 0,
            bankAccountId: t.bankAccountId || null,
          })),
        )
      }
    >
      <p className="text-sm text-[#48606A]">
        Copia estos datos de tu contrato con el banco o el procesador. Incluye el IVA de la
        comisión.
      </p>
      {terms.map((t, index) => (
        <fieldset key={t.channel} className="rounded-xl border border-[#DFE5E8] p-3">
          <legend className="px-1 text-sm font-bold">{RECEIVABLE_CHANNEL_LABELS[t.channel]}</legend>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Comisión (%)">
              <input
                type="number"
                step="0.01"
                min={0}
                max={100}
                value={t.percent}
                onChange={(e) => patch(index, { percent: e.target.value })}
                className={INPUT}
              />
            </Field>
            <Field label="Más por operación">
              <MoneyInput
                required={false}
                value={t.fixed}
                onChange={(fixed) => patch(index, { fixed })}
              />
            </Field>
            <Field label="Días para depositar">
              <input
                type="number"
                min={0}
                max={90}
                value={t.days}
                onChange={(e) => patch(index, { days: e.target.value })}
                className={INPUT}
              />
            </Field>
            <Field label="Llega a">
              <select
                value={t.bankAccountId}
                onChange={(e) => patch(index, { bankAccountId: e.target.value })}
                className={INPUT}
              >
                <option value="">Sin elegir</option>
                {data.accounts
                  .filter((a) => a.active !== false || a.id === t.bankAccountId)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </Field>
          </div>
        </fieldset>
      ))}
    </FormDialog>
  );
}

function NewReceivableDialog({
  today,
  onClose,
  onSave,
}: {
  today: string;
  onClose: () => void;
  onSave: (body: {
    counterparty: string;
    description: string;
    dueDate: string;
    amountCents: number;
  }) => Promise<void>;
}) {
  const [counterparty, setCounterparty] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState(today);
  const [amount, setAmount] = useState('');
  return (
    <FormDialog
      title="Nueva cuenta a cobrar"
      submitLabel="Guardar"
      onClose={onClose}
      onSubmit={() =>
        onSave({
          counterparty: counterparty.trim(),
          description: description.trim(),
          dueDate,
          amountCents: requireMoney(parseMoney(amount), 'el importe'),
        })
      }
    >
      <p className="text-sm text-[#48606A]">
        Para dinero que te debe un cliente o empresa. Las ventas con tarjeta se agregan solas.
      </p>
      <Field label="Quién te debe">
        <input
          required
          value={counterparty}
          onChange={(e) => setCounterparty(e.target.value)}
          className={INPUT}
        />
      </Field>
      <Field label="Concepto">
        <input
          required
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={INPUT}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Importe">
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <DateField label="Fecha de pago" value={dueDate} onChange={setDueDate} />
      </div>
    </FormDialog>
  );
}
