'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight, Download } from 'lucide-react';
import { formatMxn, type StatementCostMode, type StatementRow } from '@mesa-norte/contracts';
import { suiteApi } from '@/lib/suite-api';
import { downloadCsv, monthLabel, todayIso } from '@/lib/suite';
import { useResource } from '@/components/suite/hooks';
import { BUTTON, FilterSelect, Kpis, Notice, Tabs, Toggle, Toolbar } from '@/components/suite/kit';
import type { FinanceTabProps } from './types';

const share = (cents: number, base: number) =>
  base > 0 ? `${((cents / base) * 100).toFixed(1)}%` : '—';

export function StatementTab({ branchId }: FinanceTabProps) {
  const thisMonth = todayIso().slice(0, 7);
  const [cost, setCost] = useState<StatementCostMode>('vendida');
  const [months, setMonths] = useState('3');
  const [end, setEnd] = useState(thisMonth);
  const [tips, setTips] = useState(false);
  const [scope, setScope] = useState<'sucursal' | 'empresa'>('empresa');
  const [open, setOpen] = useState<string[]>([]);
  const { data, loading, error } = useResource(
    [branchId, cost, months, end, tips, scope].join('|'),
    () => suiteApi.statement(branchId, { end, months: Number(months), cost, tips, scope }),
  );
  const rows = data?.rows ?? [];
  const find = (key: string) => rows.find((r) => r.key === key);
  const total = (key: string) => find(key)?.totalCents ?? 0;
  const net = find('ventas_netas');
  const childrenOf = (key: string) => rows.filter((r) => r.parentKey === key);

  const line = (row: StatementRow, children: StatementRow[]) => {
    const expanded = open.includes(row.key);
    const strong = row.kind === 'total';
    const cell = (cents: number, base: number) => (
      <>
        <span className="block">{formatMxn(row.kind === 'resta' && cents ? -cents : cents)}</span>
        <span className="block text-xs font-normal text-[#48606A]">{share(cents, base)}</span>
      </>
    );
    return (
      <tr
        key={row.key}
        className={`border-b border-[#EDF1F3] last:border-0 ${strong ? 'bg-[#F6F7F9] font-bold' : ''}`}
      >
        <th
          scope="row"
          className={`sticky left-0 z-10 min-w-[11rem] px-3 py-2 text-left ${
            strong ? 'bg-[#F6F7F9] font-bold' : 'bg-white font-semibold'
          } ${row.parentKey ? '!pl-12 !font-normal' : ''}`}
        >
          {children.length > 0 ? (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() =>
                setOpen((prev) =>
                  expanded ? prev.filter((k) => k !== row.key) : [...prev, row.key],
                )
              }
              className="flex min-h-[40px] items-center gap-1.5 text-left"
            >
              {expanded ? (
                <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              {row.label}
            </button>
          ) : (
            <span className={row.parentKey ? '' : 'pl-[22px]'}>{row.label}</span>
          )}
        </th>
        {row.valuesCents.map((cents, index) => (
          <td
            key={data!.months[index]}
            className="whitespace-nowrap px-3 py-2 text-right tabular-nums"
          >
            {cell(cents, net?.valuesCents[index] ?? 0)}
          </td>
        ))}
        <td className="whitespace-nowrap border-l border-[#DFE5E8] px-3 py-2 text-right font-bold tabular-nums">
          {cell(row.totalCents, net?.totalCents ?? 0)}
        </td>
      </tr>
    );
  };

  return (
    <>
      {error && <Notice kind="error">{error}</Notice>}
      <Tabs
        small
        label="Cómo se cuenta el costo"
        tabs={[
          ['vendida', 'Costo de mercadería vendida'],
          ['comprada', 'Costo de mercadería comprada'],
        ]}
        value={cost}
        onChange={setCost}
      />
      <Toolbar
        onClear={() => {
          setMonths('3');
          setEnd(thisMonth);
          setTips(false);
          setScope('empresa');
        }}
        actions={
          <button
            type="button"
            disabled={rows.length === 0}
            onClick={() =>
              downloadCsv(
                'estado-de-resultados',
                ['Concepto', ...data!.months.map((m) => monthLabel(m)), 'Total'],
                rows.map((r) => [
                  r.parentKey ? `   ${r.label}` : r.label,
                  ...[...r.valuesCents, r.totalCents].map((c) =>
                    r.kind === 'resta' && c ? -c / 100 : c / 100,
                  ),
                ]),
              )
            }
            className={BUTTON.plain}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Exportar
          </button>
        }
      >
        <FilterSelect
          label="Período"
          all={null}
          value={months}
          onChange={setMonths}
          options={[
            ['1', 'Un mes'],
            ['3', '3 meses'],
            ['6', '6 meses'],
            ['12', '12 meses'],
          ]}
        />
        <label className="block text-xs font-semibold text-[#48606A] sm:w-44">
          Hasta el mes
          <input
            type="month"
            max={thisMonth}
            value={end}
            onChange={(e) => e.target.value && setEnd(e.target.value)}
            className="mt-1 h-11 w-full rounded-lg border border-[#C3CDD2] bg-white px-2 text-sm font-normal text-[#162A32]"
          />
        </label>
        <FilterSelect
          label="Alcance"
          all={null}
          value={scope}
          onChange={(value) => setScope(value as typeof scope)}
          options={[
            ['empresa', 'Todo el negocio'],
            ['sucursal', 'Esta sucursal'],
          ]}
        />
        <Toggle label="Incluir propinas" checked={tips} onChange={setTips} />
      </Toolbar>
      <Kpis
        items={[
          { label: 'Ventas brutas', value: formatMxn(total('ventas_brutas')) },
          {
            label: cost === 'vendida' ? 'Costo de lo vendido' : 'Costo de lo comprado',
            value: formatMxn(total('costo')),
            hint: `${share(total('costo'), total('ventas_netas'))} de las ventas netas`,
          },
          {
            label: 'Ganancia bruta',
            value: formatMxn(total('ganancia_bruta')),
            hint: share(total('ganancia_bruta'), total('ventas_netas')),
          },
          {
            label: 'Ganancia neta',
            value: formatMxn(total('ganancia_neta')),
            hint: share(total('ganancia_neta'), total('ventas_netas')),
            tone: total('ganancia_neta') < 0 ? 'error' : 'ok',
          },
        ]}
      />
      <div
        className={`overflow-x-auto rounded-xl border border-[#DFE5E8] bg-white ${loading ? 'opacity-60' : ''}`}
      >
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-[#DFE5E8] text-xs text-[#48606A]">
              <th scope="col" className="sticky left-0 z-10 bg-white px-3 py-2.5 text-left font-semibold">
                Concepto
              </th>
              {(data?.months ?? []).map((m) => (
                <th key={m} scope="col" className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                  {monthLabel(m, true)}
                </th>
              ))}
              <th scope="col" className="border-l border-[#DFE5E8] px-3 py-2.5 text-right font-semibold">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((r) => !r.parentKey)
              .flatMap((row) => {
                const children = childrenOf(row.key);
                return [
                  line(row, children),
                  ...(open.includes(row.key) ? children.map((c) => line(c, [])) : []),
                ];
              })}
          </tbody>
        </table>
        {!data && loading && (
          <p className="p-8 text-center text-sm text-[#48606A]">Cargando…</p>
        )}
      </div>
      <p className="text-xs text-[#48606A]">
        Los porcentajes son sobre las ventas netas. Los importes no incluyen IVA.
      </p>
    </>
  );
}
