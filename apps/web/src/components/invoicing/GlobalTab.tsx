'use client';

import { useState } from 'react';
import {
  GLOBAL_PERIOD_LABELS,
  addDays,
  formatMxn,
  type GlobalInvoicePreview,
  type GlobalPeriod,
} from '@mesa-norte/contracts';
import { useResource } from '@/components/suite/hooks';
import {
  BUTTON,
  DataTable,
  FilterDate,
  FilterSelect,
  FormDialog,
  Kpis,
  Notice,
  Toolbar,
  type Column,
} from '@/components/suite/kit';
import { invoicingApi } from '@/lib/invoicing-api';
import { dayLabel, todayIso } from '@/lib/suite';

const COLUMNS: Column<GlobalInvoicePreview['sales'][number]>[] = [
  { label: 'Venta', value: (s) => s.folio },
  { label: 'Cobrada', value: (s) => dayLabel(s.paidOn) },
  { label: 'Total', value: (s) => s.totalCents / 100, render: (s) => formatMxn(s.totalCents), right: true },
];

export function GlobalTab({
  branchId,
  onDone,
}: {
  branchId: string;
  onDone: (message: string) => Promise<void>;
}) {
  const [period, setPeriod] = useState<GlobalPeriod>('dia');
  const [date, setDate] = useState(() => addDays(todayIso(), -1));
  const [confirming, setConfirming] = useState(false);
  const preview = useResource(`${branchId}${period}${date}`, () =>
    invoicingApi.previewGlobal(branchId, period, date),
  );
  const data = preview.data;
  const range =
    data && (data.from === data.to ? dayLabel(data.from) : `${dayLabel(data.from)} al ${dayLabel(data.to)}`);
  const running = Boolean(data && data.to > todayIso());

  return (
    <div className="space-y-4">
      <p className="text-sm text-[#48606A]">
        Junta en una sola factura a público en general las ventas que nadie facturó.
      </p>
      <Toolbar
        actions={
          <button
            type="button"
            disabled={!data || data.sales.length === 0 || preview.loading || running}
            onClick={() => setConfirming(true)}
            className={BUTTON.primary}
          >
            Emitir factura global
          </button>
        }
      >
        <FilterSelect
          label="Periodo"
          all={null}
          value={period}
          onChange={(value) => setPeriod(value as GlobalPeriod)}
          options={Object.entries(GLOBAL_PERIOD_LABELS)}
        />
        <FilterDate label="Fecha" value={date} onChange={setDate} />
      </Toolbar>
      {preview.error && <Notice kind="error">{preview.error}</Notice>}
      {data && (
        <>
          {running && <Notice kind="warn">El periodo termina el {dayLabel(data.to)}.</Notice>}
          {data.onCredit > 0 && (
            <Notice kind="warn">
              {data.onCredit} {data.onCredit === 1 ? 'venta quedó' : 'ventas quedaron'} a cuenta de
              clientes y no se incluyen: necesitan otro tipo de factura.
            </Notice>
          )}
          <Kpis
            items={[
              { label: 'Periodo', value: range ?? '' },
              { label: 'Ventas incluidas', value: String(data.sales.length) },
              { label: 'Ya facturadas', value: String(data.alreadyInvoiced) },
              { label: 'Total', value: formatMxn(data.totalCents) },
            ]}
          />
          <DataTable
            rows={data.sales}
            columns={COLUMNS}
            rowKey={(s) => s.orderId}
            loading={preview.loading}
            empty="No hay ventas por facturar en ese periodo."
          />
        </>
      )}
      {confirming && data && (
        <FormDialog
          title="Emitir factura global"
          submitLabel={`Facturar ${formatMxn(data.totalCents)}`}
          onClose={() => setConfirming(false)}
          onSubmit={async () => {
            const invoice = await invoicingApi.issueGlobal(branchId, {
              period,
              date,
              totalCents: data.totalCents,
            });
            await Promise.all([
              onDone(
                invoice.status === 'por_confirmar' ? invoice.detail : 'Factura global emitida.',
              ),
              preview.reload(),
            ]);
          }}
        >
          <p className="text-sm">
            {data.sales.length} {data.sales.length === 1 ? 'venta' : 'ventas'} de {range}. Después,
            esos tickets ya no se pueden facturar por separado sin cancelar la global.
          </p>
        </FormDialog>
      )}
    </div>
  );
}
