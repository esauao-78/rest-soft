'use client';

import { useState } from 'react';
import {
  addDays,
  formatMxn,
  type CashFlowFrequency,
  type CashFlowPoint,
  type CashFlowResponse,
} from '@mesa-norte/contracts';
import { suiteApi } from '@/lib/suite-api';
import { dayLabel, monthLabel, newPeriod, periodRange, todayIso } from '@/lib/suite';
import { useResource } from '@/components/suite/hooks';
import {
  DataTable,
  ExportButton,
  Facts,
  FilterDate,
  FilterSelect,
  Kpis,
  Notice,
  Tabs,
  Toolbar,
  type Column,
} from '@/components/suite/kit';
import { CashFlowChart } from './CashFlowChart';
import type { FinanceTabProps } from './types';

type Mode = CashFlowResponse['mode'];

const money = (
  label: string,
  pick: (p: CashFlowPoint) => number,
  wide = false,
): Column<CashFlowPoint> => ({
  label,
  value: (p) => pick(p) / 100,
  render: (p) => formatMxn(pick(p)),
  right: true,
  wide,
});
const COLUMNS: Array<Column<CashFlowPoint>> = [
  { label: 'Fecha', value: (p) => p.label },
  money('Ingresos', (p) => p.inflowCents),
  money('Egresos', (p) => p.outflowCents),
  money('Transferencias', (p) => p.transferCents, true),
  money('Saldo', (p) => p.balanceCents),
];

/** Realizado mira hacia atrás; previsto, los próximos 30 días */
const defaults = (mode: Mode) => {
  const today = todayIso();
  return mode === 'previsto'
    ? { from: today, to: addDays(today, 30) }
    : { from: periodRange(newPeriod('mes')).from, to: today };
};

export function CashFlowTab({ branchId }: FinanceTabProps) {
  const [mode, setMode] = useState<Mode>('realizado');
  const [range, setRange] = useState(() => defaults('realizado'));
  const [frequency, setFrequency] = useState<CashFlowFrequency>('dia');
  const [account, setAccount] = useState('');
  const { data, loading, error } = useResource(
    [branchId, mode, range.from, range.to, frequency, account].join('|'),
    async () => {
      const flow = await suiteApi.cashFlow(branchId, { mode, ...range, frequency, account });
      const name = (from: string) =>
        frequency === 'mes'
          ? monthLabel(from, true)
          : `${frequency === 'semana' ? 'Semana del ' : ''}${dayLabel(from)}`;
      return { ...flow, points: flow.points.map((p) => ({ ...p, label: name(p.from) })) };
    },
  );
  return (
    <>
      <Tabs
        small
        label="Tipo de flujo"
        tabs={[
          ['realizado', 'Realizado'],
          ['previsto', 'Previsto'],
        ]}
        value={mode}
        onChange={(next) => {
          setMode(next);
          setRange(defaults(next));
        }}
      />
      {error && <Notice kind="error">{error}</Notice>}
      <Toolbar
        onClear={() => {
          setRange(defaults(mode));
          setFrequency('dia');
          setAccount('');
        }}
        actions={<ExportButton name="flujo-de-caja" rows={data?.points ?? []} columns={COLUMNS} />}
      >
        <FilterSelect
          label="Frecuencia"
          all={null}
          value={frequency}
          onChange={(value) => setFrequency(value as CashFlowFrequency)}
          options={[
            ['dia', 'Por día'],
            ['semana', 'Por semana'],
            ['mes', 'Por mes'],
          ]}
        />
        <FilterDate
          label="Desde"
          value={range.from}
          onChange={(from) => setRange((p) => ({ from, to: p.to < from ? from : p.to }))}
        />
        <FilterDate
          label="Hasta"
          value={range.to}
          onChange={(to) => setRange((p) => ({ from: p.from > to ? to : p.from, to }))}
        />
        <FilterSelect
          label="Cuenta"
          all="Todas"
          value={account}
          onChange={setAccount}
          options={(data?.accounts ?? []).map((a) => [a.id, a.name] as const)}
        />
      </Toolbar>
      {mode === 'previsto' && (
        <p className="text-sm text-[#48606A]">
          Parte del dinero que tienes hoy y suma lo que está por cobrar y por pagar en esas fechas.
        </p>
      )}
      <Kpis
        items={[
          { label: 'Saldo inicial', value: formatMxn(data?.openingCents ?? 0) },
          { label: 'Ingresos', value: formatMxn(data?.inflowCents ?? 0) },
          { label: 'Egresos', value: formatMxn(data?.outflowCents ?? 0) },
          {
            label: 'Saldo final',
            value: formatMxn(data?.closingCents ?? 0),
            hint: data?.transferCents
              ? `Incluye ${formatMxn(data.transferCents)} de transferencias`
              : undefined,
            tone: (data?.closingCents ?? 0) < 0 ? 'error' : undefined,
          },
        ]}
      />
      {data && <CashFlowChart points={data.points} openingCents={data.openingCents} />}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <DataTable
          rows={data?.points ?? []}
          columns={COLUMNS}
          rowKey={(p) => p.from}
          loading={loading}
          empty="No hay movimientos en estas fechas."
        />
        {data && data.lines.length > 0 && (
          <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
            <h2 className="text-sm font-bold">De dónde viene y a dónde va</h2>
            <Facts
              rows={data.lines.map(
                (l) => [l.label, formatMxn(l.inflowCents - l.outflowCents)] as const,
              )}
            />
          </section>
        )}
      </div>
    </>
  );
}
