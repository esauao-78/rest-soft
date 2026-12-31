'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  INVOICE_STATUS_LABELS,
  formatMxn,
  type InvoiceMatch,
  type IssuedInvoiceRow,
  type ReceivedInvoiceRow,
} from '@mesa-norte/contracts';
import { dayLabel } from '@/lib/suite';
import { suiteApi } from '@/lib/suite-api';
import { useResource } from '@/components/suite/hooks';
import {
  BUTTON,
  Badge,
  DataTable,
  ExportButton,
  Facts,
  Field,
  FilterSelect,
  FormDialog,
  INPUT,
  Kpis,
  MasterDetail,
  Notice,
  Tabs,
  Toolbar,
  type Column,
} from '@/components/suite/kit';
import { currentMonth, recentMonths } from './months';

const KIND: Record<InvoiceMatch['kind'], string> = { compra: 'Compra', gasto: 'Gasto' };

function linkState(r: ReceivedInvoiceRow) {
  if (r.cancelled) return { text: 'Cancelada', tone: 'muted' } as const;
  if (r.linked) return { text: 'Ligada', tone: 'ok' } as const;
  return r.suggestions.length > 0
    ? ({ text: 'Por ligar', tone: 'warn' } as const)
    : ({ text: 'Sin compra ni gasto', tone: 'error' } as const);
}

const RECEIVED: Array<Column<ReceivedInvoiceRow>> = [
  { label: 'Proveedor', value: (r) => r.issuerName || r.issuerRfc },
  { label: 'Fecha', value: (r) => dayLabel(r.issuedOn), wide: true },
  { label: 'IVA', value: (r) => r.taxCents / 100, render: (r) => formatMxn(r.taxCents), right: true, wide: true },
  { label: 'Total', value: (r) => r.totalCents / 100, render: (r) => formatMxn(r.totalCents), right: true },
  {
    label: 'Estado',
    value: (r) => linkState(r).text,
    render: (r) => <Badge tone={linkState(r).tone}>{linkState(r).text}</Badge>,
  },
];

const ISSUED: Array<Column<IssuedInvoiceRow>> = [
  { label: 'Folio', value: (r) => r.folio },
  { label: 'Fecha', value: (r) => dayLabel(r.issuedOn), wide: true },
  { label: 'Cliente', value: (r) => (r.isGlobal ? 'Público en general (global)' : r.recipientName) },
  { label: 'Pólizas de sus ventas', value: (r) => r.entryFolios.join(', ') || '—', wide: true },
  { label: 'IVA', value: (r) => r.taxCents / 100, render: (r) => formatMxn(r.taxCents), right: true, wide: true },
  { label: 'Total', value: (r) => r.totalCents / 100, render: (r) => formatMxn(r.totalCents), right: true },
  {
    label: 'Estado',
    value: (r) => INVOICE_STATUS_LABELS[r.status],
    render: (r) => (
      <Badge tone={r.status === 'vigente' ? 'ok' : r.status === 'cancelada' ? 'muted' : 'warn'}>
        {INVOICE_STATUS_LABELS[r.status]}
      </Badge>
    ),
    wide: true,
  },
];

export function InvoicesTab({
  branchId,
  onDone,
}: {
  branchId: string;
  onDone: (message: string) => Promise<void>;
}) {
  const [month, setMonth] = useState(currentMonth);
  const [side, setSide] = useState<'recibidas' | 'emitidas'>('recibidas');
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invoices = useResource(month, () => suiteApi.accountingInvoices(month));
  const data = invoices.data;
  const current = data?.received.find((r) => r.id === selected) ?? null;

  const act = async (work: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await Promise.all([invoices.reload(), onDone(message)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar.');
    } finally {
      setBusy(false);
    }
  };

  const filters = (
    <FilterSelect
      label="Mes"
      value={month}
      onChange={(next) => {
        setMonth(next);
        setSelected(null);
      }}
      options={recentMonths()}
      all={null}
    />
  );

  return (
    <>
      {(error ?? invoices.error) && <Notice kind="error">{error ?? invoices.error}</Notice>}
      {data && (
        <Kpis
          items={[
            { label: 'Ventas cobradas', value: formatMxn(data.salesCents), hint: 'Con IVA, sin propinas' },
            { label: 'Facturado a clientes', value: formatMxn(data.invoicedCents) },
            {
              label: 'Facturas de proveedores por ligar',
              value: String(data.received.filter((r) => !r.cancelled && !r.linked).length),
            },
          ]}
        />
      )}
      <Tabs
        small
        label="Facturas"
        tabs={[
          ['recibidas', 'De proveedores'],
          ['emitidas', 'A clientes'],
        ]}
        value={side}
        onChange={setSide}
      />
      {side === 'emitidas' ? (
        <>
          <p className="text-sm text-[#48606A]">
            La venta entra a la contabilidad cuando se cobra. La factura es su comprobante y no suma
            el ingreso otra vez.
          </p>
          <Toolbar
            actions={<ExportButton name={`facturas-emitidas-${month}`} rows={data?.issued ?? []} columns={ISSUED} />}
          >
            {filters}
          </Toolbar>
          <DataTable
            rows={data?.issued ?? []}
            columns={ISSUED}
            rowKey={(r) => r.id}
            loading={invoices.loading}
            empty="No hay facturas a clientes en este mes."
          />
        </>
      ) : (
        <MasterDetail
          title="Factura del proveedor"
          hint="Selecciona una factura para ligarla a su compra o gasto."
          onClose={() => setSelected(null)}
          detail={
            current && (
              <>
                <Facts
                  rows={[
                    ['Proveedor', current.issuerName],
                    ['RFC', current.issuerRfc],
                    ['Fecha', dayLabel(current.issuedOn)],
                    ['Folio fiscal', <span key="uuid" className="break-all">{current.uuid}</span>],
                    ['IVA', formatMxn(current.taxCents)],
                    ['Total', formatMxn(current.totalCents)],
                    current.linked && [`${KIND[current.linked.kind]} ligada`, current.linked.label],
                  ]}
                />
                {current.linked ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void act(
                        () => suiteApi.unlinkInvoice(current.id),
                        'La factura quedó separada; su IVA ya no se acredita.',
                      )
                    }
                    className={BUTTON.danger}
                  >
                    Separar
                  </button>
                ) : current.cancelled ? (
                  <Notice kind="warn">Está cancelada: no ampara ninguna compra ni gasto.</Notice>
                ) : (
                  <div className="space-y-2">
                    {current.suggestions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void act(
                            () => suiteApi.linkInvoice(current.id, s),
                            `Factura ligada a ${s.label}. Su IVA ya está en la contabilidad.`,
                          )
                        }
                        className={`${BUTTON.plain} w-full !justify-between py-2 text-left`}
                      >
                        <span className="min-w-0">
                          <span className="block truncate">{s.label}</span>
                          <span className="block text-xs font-normal text-[#48606A]">
                            {KIND[s.kind]} · {dayLabel(s.date)} · {formatMxn(s.totalCents)}
                          </span>
                        </span>
                        <span className="shrink-0 font-bold text-[#BD400D]">Ligar</span>
                      </button>
                    ))}
                    {current.suggestions.length === 0 && (
                      <p className="text-sm text-[#48606A]">
                        No hay una compra ni un gasto con este total cerca de esa fecha.
                      </p>
                    )}
                    <button type="button" disabled={busy} onClick={() => setCreating(true)} className={BUTTON.plain}>
                      Registrar como gasto
                    </button>
                  </div>
                )}
              </>
            )
          }
        >
          <Toolbar
            actions={
              <>
                <ExportButton name={`facturas-recibidas-${month}`} rows={data?.received ?? []} columns={RECEIVED} />
                <Link href="/administracion/facturacion?ver=recibidas" className={BUTTON.primary}>
                  Subir XML
                </Link>
              </>
            }
          >
            {filters}
          </Toolbar>
          <DataTable
            rows={data?.received ?? []}
            columns={RECEIVED}
            rowKey={(r) => r.id}
            rowLabel={(r) => `factura de ${r.issuerName || r.issuerRfc}`}
            selected={selected}
            onSelect={setSelected}
            loading={invoices.loading}
            empty="No hay facturas de proveedores en este mes. Sube su XML para ligarlas."
          />
        </MasterDetail>
      )}
      {creating && current && (
        <CreateExpense
          branchId={branchId}
          invoice={current}
          onClose={() => setCreating(false)}
          onDone={async () => {
            await Promise.all([
              invoices.reload(),
              onDone('Gasto creado con su factura. Queda pendiente de pago en Gastos.'),
            ]);
          }}
        />
      )}
    </>
  );
}

function CreateExpense({
  branchId,
  invoice,
  onClose,
  onDone,
}: {
  branchId: string;
  invoice: ReceivedInvoiceRow;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const expenses = useResource(branchId, () => suiteApi.expenses(branchId));
  const [categoryId, setCategoryId] = useState('');
  return (
    <FormDialog
      title="Registrar como gasto"
      submitLabel="Crear gasto"
      onClose={onClose}
      onSubmit={async () => {
        await suiteApi.createInvoiceExpense(invoice.id, categoryId);
        await onDone();
      }}
    >
      <p className="text-sm">
        {invoice.issuerName} · <strong>{formatMxn(invoice.totalCents)}</strong>. Si compraste insumos
        de inventario, regístralos en Proveedores → Compras y después liga la factura.
      </p>
      {expenses.error && <Notice kind="error">{expenses.error}</Notice>}
      <Field label="Categoría">
        <select required value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={INPUT}>
          <option value="">Elige una categoría</option>
          {(expenses.data?.categories ?? [])
            .filter((c) => c.active)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </select>
      </Field>
    </FormDialog>
  );
}
