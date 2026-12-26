'use client';

import { useState, type ReactNode } from 'react';
import { formatMxn, type FinancePeriodFilter } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { useResource } from '@/components/suite/hooks';
import { Facts, FilterSelect, Kpis, Notice, Toolbar } from '@/components/suite/kit';
import type { FinanceTabProps } from './types';

const PERIODS: ReadonlyArray<readonly [FinancePeriodFilter, string]> = [
  ['dia', 'Últimas 24 horas'],
  ['semana', 'Últimos 7 días'],
  ['quincena', 'Últimos 15 días'],
  ['mensual', 'Últimos 30 días'],
  ['anual', 'Últimos 12 meses'],
];

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
      <h2 className="text-sm font-bold">{title}</h2>
      {children}
    </section>
  );
}

const list = (rows: Array<readonly [string, number]>) =>
  rows.length > 0 ? (
    <Facts rows={rows.slice(0, 10).map(([label, cents]) => [label, formatMxn(cents)] as const)} />
  ) : (
    <p className="py-3 text-sm text-[#48606A]">Sin datos en este periodo.</p>
  );

export function ReportsTab({ branchId }: FinanceTabProps) {
  const [period, setPeriod] = useState<FinancePeriodFilter>('mensual');
  const { data, loading, error } = useResource(`${branchId}|${period}`, () =>
    apiClient.getFinanceOverview(branchId, period),
  );
  const reports = data?.reports;
  return (
    <>
      {error && <Notice kind="error">{error}</Notice>}
      <Toolbar>
        <FilterSelect
          label="Período"
          all={null}
          value={period}
          onChange={(value) => setPeriod(value as FinancePeriodFilter)}
          options={PERIODS}
        />
      </Toolbar>
      {!reports ? (
        loading && <p className="p-8 text-center text-sm text-[#48606A]">Cargando…</p>
      ) : (
        <div className={`space-y-4 ${loading ? 'opacity-60' : ''}`}>
          <Kpis
            items={[
              { label: 'Descuentos dados', value: formatMxn(reports.discountsTotalCents) },
              {
                label: 'Valor del inventario',
                value: formatMxn(reports.inventorySummary.inventoryValueCents),
                hint: `${reports.inventorySummary.lowStockCount} insumos con poca existencia`,
              },
              {
                label: 'Comandas',
                value: String(reports.kitchenSummary.totalTickets),
                hint: `${reports.kitchenSummary.canceled} canceladas`,
              },
            ]}
          />
          <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
            <Card title="Ventas por canal">
              {list(
                reports.byChannel.map((c) => [`${c.channel} (${c.ordersCount})`, c.salesCents]),
              )}
            </Card>
            <Card title="Ventas por mesero">
              {list(
                reports.byWaiter.map((w) => [`${w.waiterName} (${w.ordersCount})`, w.salesCents]),
              )}
            </Card>
            <Card title="Productos más vendidos (antes de descuentos)">
              {list(
                reports.byProduct.map((p) => [`${p.quantity} × ${p.productName}`, p.salesCents]),
              )}
            </Card>
            <Card title="Ventas por sucursal">
              {list(reports.byBranch.map((b) => [b.branchName, b.salesCents]))}
            </Card>
            <Card title="Ventas por turno de caja">
              {list(
                reports.byShiftOrRegister
                  .filter((s) => s.salesCents > 0)
                  .map((s) => [s.label, s.salesCents]),
              )}
            </Card>
            <Card title="Compras por categoría">
              {list(
                (reports.purchasesByCategory ?? []).map((c) => [
                  `${c.category} (${c.count})`,
                  c.totalCents,
                ]),
              )}
            </Card>
          </div>
          <Card title="Ventas por mesa">
            <p className="text-xs text-[#48606A]">Más oscuro, más vendido.</p>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
              {(reports.tableHeatmap ?? []).map((t) => (
                <div
                  key={t.tableLabel}
                  className={`rounded-lg border border-[#DFE5E8] p-2 text-center text-sm ${
                    t.intensity >= 60 ? 'text-white' : 'text-[#162A32]'
                  }`}
                  style={{
                    background: `color-mix(in srgb, #103D40 ${Math.round(t.intensity)}%, white)`,
                  }}
                >
                  <span className="block font-bold">{t.tableLabel}</span>
                  <span className="block tabular-nums">{formatMxn(t.salesCents)}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
