'use client';

import { useState } from 'react';
import {
  CAMPAIGN_CHANNEL_LABELS,
  CAMPAIGN_SALE_DAYS,
  formatMxn,
  REPORT_DAYS,
  type CampaignReportRow,
  type CampaignSales,
  type ReportDays,
} from '@mesa-norte/contracts';
import { DataTable, ExportButton, FilterSelect, Kpis, Notice, Toolbar, type Column } from '@/components/suite/kit';
import { useResource } from '@/components/suite/hooks';
import { suiteApi } from '@/lib/suite-api';

const KIND: Record<CampaignReportRow['kind'], string> = {
  ...CAMPAIGN_CHANNEL_LABELS,
  correo: 'Correo',
  enlace: 'Enlace',
};
const orders = (n: number) => `${n} ${n === 1 ? 'venta' : 'ventas'}`;
function Sales({ value }: { value: CampaignSales }) {
  const { cents, orders: count } = value;
  return count === 0 ? (
    <span className="text-[#48606A]">—</span>
  ) : (
    <>
      <span className="block font-semibold">{formatMxn(cents)}</span>
      <span className="block text-xs text-[#48606A]">{orders(count)}</span>
    </>
  );
}

const COLUMNS: Array<Column<CampaignReportRow>> = [
  {
    label: 'Campaña',
    value: (r) => r.name,
    render: (r) => (
      <>
        <span className="block break-words font-semibold">{r.name}</span>
        <span className="block text-xs text-[#48606A]">
          {KIND[r.kind]} · {new Date(r.at).toLocaleDateString('es-MX')}
        </span>
      </>
    ),
  },
  { label: 'Canal', value: (r) => KIND[r.kind], wide: true },
  { label: 'Enviados', value: (r) => r.sent ?? '', render: (r) => r.sent ?? '—', right: true, wide: true },
  { label: 'Visitas', value: (r) => r.visits ?? '', render: (r) => r.visits ?? '—', right: true, wide: true },
  { label: 'Reservas', value: (r) => r.reservations, right: true, wide: true },
  { label: 'Ventas directas', value: (r) => r.direct.cents / 100, render: (r) => <Sales value={r.direct} />, right: true },
  {
    label: 'Compraron después',
    value: (r) => r.after.cents / 100,
    render: (r) => <Sales value={r.after} />,
    right: true,
  },
];

export function ReportTab({ branchId }: { branchId: string }) {
  const [days, setDays] = useState<ReportDays>(30);
  const { data, error, loading } = useResource(`${branchId}:${days}`, () =>
    suiteApi.campaignReport(branchId, days),
  );
  const rows = data?.rows ?? [];
  const share =
    data && data.branchCents > 0 ? Math.round((data.direct.cents / data.branchCents) * 100) : 0;
  return (
    <div className="space-y-4">
      <Toolbar actions={<ExportButton name="ventas-por-campana" rows={rows} columns={COLUMNS} />}>
        <FilterSelect
          label="Período"
          all={null}
          value={String(days)}
          onChange={(value) => setDays(Number(value) as ReportDays)}
          options={REPORT_DAYS.map((d) => [String(d), `Últimos ${d} días`] as const)}
        />
      </Toolbar>
      {error && <Notice kind="error">{error}</Notice>}
      {data && (
        <Kpis
          items={[
            {
              label: 'Ventas directas',
              value: formatMxn(data.direct.cents),
              hint: `${orders(data.direct.orders)}, ${share}% de la sucursal`,
            },
            {
              label: 'Compraron después',
              value: formatMxn(data.after.cents),
              hint: orders(data.after.orders),
            },
            { label: 'Ventas de la sucursal', value: formatMxn(data.branchCents), hint: `Últimos ${days} días` },
          ]}
        />
      )}
      <DataTable
        rows={rows}
        columns={COLUMNS}
        rowKey={(r) => r.id}
        loading={loading}
        empty="Todavía no hay campañas ni enlaces en este período."
      />
      <div className="space-y-2 text-sm text-[#48606A]">
        <p>
          <strong className="text-[#162A32]">Ventas directas:</strong> pidieron desde el enlace, llegaron
          con una reserva hecha ahí o usaron el cupón del enlace.
        </p>
        <p>
          <strong className="text-[#162A32]">Compraron después:</strong> clientes que recibieron el
          WhatsApp o correo y compraron en los siguientes {CAMPAIGN_SALE_DAYS} días. Algunos habrían
          venido de todos modos. En Instagram y Messenger solo se miden las ventas del enlace.
        </p>
        <p>Cada venta cuenta una sola vez, cuando ya está cobrada y sin reembolsos.</p>
      </div>
    </div>
  );
}
