'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  formatMxn,
  type PortfolioAccountDocument,
  type PortfolioOverviewResponse,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { formatDateMx } from '@/components/common/DateInputMx';
import { BUTTON, Badge, DataTable, ExportButton, FilterSelect, Kpis, Toolbar, type Column } from '@/components/suite/kit';

const SOURCE: Record<NonNullable<PortfolioAccountDocument['source']>, string> = {
  cliente: 'Venta a cuenta',
  compra: 'Compra a crédito',
  gasto: 'Gasto sin pagar',
  por_pagar: 'Por pagar',
};
const STATUS: Record<PortfolioAccountDocument['status'], { text: string; tone: 'ok' | 'warn' | 'error' | 'info' }> = {
  abierta: { text: 'Pendiente', tone: 'info' },
  parcial: { text: 'Pago parcial', tone: 'warn' },
  vencida: { text: 'Vencida', tone: 'error' },
  liquidada: { text: 'Pagada', tone: 'ok' },
};

const COLUMNS: Array<Column<PortfolioAccountDocument>> = [
  { label: 'Quién', value: (d) => d.counterpartyName },
  { label: 'Tipo', value: (d) => (d.direction === 'cxc' ? 'Nos deben' : 'Debemos') },
  { label: 'Viene de', value: (d) => (d.source ? SOURCE[d.source] : 'Capturado a mano'), wide: true },
  { label: 'Referencia', value: (d) => d.reference, wide: true },
  { label: 'Vence', value: (d) => formatDateMx(d.dueDate), wide: true },
  {
    label: 'Total',
    value: (d) => d.originalAmountCents / 100,
    render: (d) => formatMxn(d.originalAmountCents),
    right: true,
    wide: true,
  },
  {
    label: 'Falta',
    value: (d) => d.balanceCents / 100,
    render: (d) => <strong>{formatMxn(d.balanceCents)}</strong>,
    right: true,
  },
  {
    label: 'Estado',
    value: (d) => STATUS[d.status].text,
    render: (d) => <Badge tone={STATUS[d.status].tone}>{STATUS[d.status].text}</Badge>,
    wide: true,
  },
];

/** Lo que nos deben y lo que debemos, tomado de Ventas, Compras y Gastos */
export function PortfolioTab({ onError }: { onError: (msg: string) => void }) {
  const [data, setData] = useState<PortfolioOverviewResponse | null>(null);
  const [direction, setDirection] = useState('');

  const refresh = useCallback(async () => {
    try {
      setData(await apiClient.getPortfolioOverview());
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo cargar lo pendiente.');
    }
  }, [onError]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const rows = (data?.documents ?? []).filter((d) => !direction || d.direction === direction);
  return (
    <>
      {data && (
        <Kpis
          items={[
            { label: 'Nos deben', value: formatMxn(data.totalReceivableCents) },
            { label: 'Debemos', value: formatMxn(data.totalPayableCents) },
            ...(data.totalUnappliedCents > 0
              ? [{ label: 'Pagos sin aplicar', value: formatMxn(data.totalUnappliedCents) }]
              : []),
          ]}
        />
      )}
      <Toolbar
        actions={
          <>
            <ExportButton name="por-cobrar-y-pagar" rows={rows} columns={COLUMNS} />
            <Link href="/administracion/finanzas?ver=cobrar" className={BUTTON.plain}>
              Cobrar
            </Link>
            <Link href="/gastos" className={BUTTON.plain}>
              Pagar
            </Link>
          </>
        }
      >
        <FilterSelect
          label="Tipo"
          value={direction}
          onChange={setDirection}
          options={[
            ['cxc', 'Nos deben'],
            ['cxp', 'Debemos'],
          ]}
        />
      </Toolbar>
      <DataTable
        rows={rows}
        columns={COLUMNS}
        rowKey={(d) => d.id}
        loading={!data}
        empty="No hay nada pendiente de cobrar ni de pagar."
      />
    </>
  );
}
