'use client';

import { useState } from 'react';
import {
  CANCEL_REASON_LABELS,
  INVOICE_STATUS_LABELS,
  PAYMENT_FORM_LABELS,
  formatMxn,
  type CancelReason,
  type InvoiceFileFormat,
  type InvoiceRecord,
  type InvoiceableSale,
  type InvoicingOverview,
  type PaymentForm,
} from '@mesa-norte/contracts';
import { useResource } from '@/components/suite/hooks';
import {
  BUTTON,
  Badge,
  DataTable,
  ExportButton,
  Facts,
  Field,
  FilterDate,
  FormDialog,
  INPUT,
  MasterDetail,
  Notice,
  Tabs,
  Toolbar,
  type Column,
} from '@/components/suite/kit';
import { downloadInvoiceFile, invoicingApi } from '@/lib/invoicing-api';
import { dayLabel, matchesText, todayIso } from '@/lib/suite';
import { EMPTY_RECEIVER, ReceiverFields } from './ReceiverFields';

const TONE = {
  por_confirmar: 'warn',
  vigente: 'ok',
  cancelacion_pendiente: 'warn',
  cancelada: 'muted',
} as const;

const folioOf = (i: InvoiceRecord) => [i.series, i.folio].filter(Boolean).join(' ');
const moment = (iso: string) =>
  new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });

const INVOICE_COLUMNS: Column<InvoiceRecord>[] = [
  { label: 'Folio', value: folioOf },
  { label: 'Fecha', value: (i) => moment(i.createdAt), wide: true },
  { label: 'Cliente', value: (i) => i.receiver.name },
  { label: 'RFC', value: (i) => i.receiver.rfc, wide: true },
  { label: 'Folio fiscal', value: (i) => i.uuid, render: () => null, wide: true },
  {
    label: 'Estado',
    value: (i) => INVOICE_STATUS_LABELS[i.status],
    render: (i) => <Badge tone={TONE[i.status]}>{INVOICE_STATUS_LABELS[i.status]}</Badge>,
  },
  {
    label: 'Total',
    value: (i) => i.totalCents / 100,
    render: (i) => formatMxn(i.totalCents),
    right: true,
  },
];
/** El folio fiscal es largo: se exporta y se ve en el detalle */
const VISIBLE = INVOICE_COLUMNS.filter((c) => c.label !== 'Folio fiscal');

const SALE_COLUMNS: Column<InvoiceableSale>[] = [
  { label: 'Venta', value: (s) => s.folio },
  { label: 'Cliente', value: (s) => s.customerName ?? 'Sin nombre' },
  { label: 'Forma de pago', value: (s) => PAYMENT_FORM_LABELS[s.paymentForm], wide: true },
  { label: 'Total', value: (s) => s.totalCents / 100, render: (s) => formatMxn(s.totalCents), right: true },
];

function InvoiceDialog({
  title,
  totalCents,
  initial,
  onSubmit,
  onClose,
}: {
  title: string;
  totalCents: number;
  initial: { receiver: InvoiceRecord['receiver']; paymentForm: PaymentForm; email: string };
  onSubmit: (draft: typeof initial) => Promise<unknown>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  return (
    <FormDialog
      title={title}
      submitLabel={`Facturar ${formatMxn(totalCents)}`}
      onSubmit={() => onSubmit(draft)}
      onClose={onClose}
    >
      <ReceiverFields
        value={draft.receiver}
        onChange={(receiver) => setDraft({ ...draft, receiver })}
        email={draft.email}
        onEmail={(email) => setDraft({ ...draft, email })}
      />
      <Field label="Forma de pago">
        <select
          value={draft.paymentForm}
          onChange={(e) => setDraft({ ...draft, paymentForm: e.target.value as PaymentForm })}
          className={INPUT}
        >
          {Object.entries(PAYMENT_FORM_LABELS)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([code, label]) => (
              <option key={code} value={code}>
                {code} · {label}
              </option>
            ))}
        </select>
      </Field>
    </FormDialog>
  );
}

function CancelDialog({
  invoice,
  onSubmit,
  onClose,
}: {
  invoice: InvoiceRecord;
  onSubmit: (reason: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  return (
    <FormDialog
      title={`Cancelar factura ${folioOf(invoice)}`}
      submitLabel="Cancelar factura"
      dismissLabel="Volver"
      danger
      onSubmit={() => onSubmit(reason)}
      onClose={onClose}
    >
      <p className="text-sm">
        {invoice.receiver.name} · {formatMxn(invoice.totalCents)}. Una factura cancelada ante el SAT
        no se puede recuperar.
      </p>
      {invoice.replacedById ? (
        <p className="text-sm">Se cancela porque ya la corrigió otra factura.</p>
      ) : (
        <Field label="Motivo">
          <select required value={reason} onChange={(e) => setReason(e.target.value)} className={INPUT}>
            <option value="">Elige el motivo</option>
            {(Object.keys(CANCEL_REASON_LABELS) as CancelReason[])
              .filter((key) => key !== '04' || invoice.kind === 'global')
              .sort()
              .map((key) => (
                <option key={key} value={key}>
                  {CANCEL_REASON_LABELS[key]}
                </option>
              ))}
          </select>
        </Field>
      )}
    </FormDialog>
  );
}

function EmailDialog({
  invoice,
  onSubmit,
  onClose,
}: {
  invoice: InvoiceRecord;
  onSubmit: (email: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [email, setEmail] = useState(invoice.email ?? '');
  return (
    <FormDialog
      title="Enviar por correo"
      submitLabel="Enviar"
      onSubmit={() => onSubmit(email)}
      onClose={onClose}
    >
      <Field label="Correo">
        <input
          required
          type="email"
          maxLength={150}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={INPUT}
        />
      </Field>
    </FormDialog>
  );
}

type Dialog = 'cancel' | 'substitute' | 'email' | null;

export function InvoicesTab({
  branchId,
  data,
  loading,
  onDone,
}: {
  branchId: string;
  data: InvoicingOverview;
  loading: boolean;
  onDone: (message: string) => Promise<void>;
}) {
  const [view, setView] = useState<'ventas' | 'facturas'>('ventas');
  const [date, setDate] = useState(todayIso);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [selling, setSelling] = useState<InvoiceableSale | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = data.missing.length === 0;
  const sales = useResource(ready ? `${branchId}${date}` : null, () =>
    invoicingApi.sales(branchId, date),
  );

  const invoice = data.invoices.find((i) => i.id === selected) ?? null;
  const invoices = data.invoices.filter((i) =>
    matchesText(search, folioOf(i), i.receiver.name, i.receiver.rfc, i.uuid, ...i.orderFolios),
  );
  const pending = (sales.data?.sales ?? []).filter((s) =>
    matchesText(search, s.folio, s.customerName, s.totalCents / 100),
  );

  const finish = async (result: InvoiceRecord, message: string) => {
    setView('facturas');
    setSelected(result.id);
    await Promise.all([
      onDone(result.status === 'por_confirmar' ? result.detail : message),
      sales.reload(),
    ]);
  };
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar.');
    } finally {
      setBusy(false);
    }
  };
  const download = (format: InvoiceFileFormat) =>
    run(async () => downloadInvoiceFile(await invoicingApi.file(branchId, invoice!.id, format)));

  const detail = invoice && (
    <>
      <Badge tone={TONE[invoice.status]}>{INVOICE_STATUS_LABELS[invoice.status]}</Badge>
      {invoice.detail && <Notice kind="warn">{invoice.detail}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      <Facts
        rows={[
          ['Cliente', invoice.receiver.name],
          ['RFC', invoice.receiver.rfc],
          ['Fecha', moment(invoice.createdAt)],
          invoice.period
            ? [
                'Periodo',
                invoice.period.from === invoice.period.to
                  ? dayLabel(invoice.period.from)
                  : `${dayLabel(invoice.period.from)} al ${dayLabel(invoice.period.to)}`,
              ]
            : null,
          [
            invoice.kind === 'global' ? 'Ventas' : 'Venta',
            invoice.kind === 'global' ? invoice.orderIds.length : invoice.orderFolios[0],
          ],
          ['Forma de pago', PAYMENT_FORM_LABELS[invoice.paymentForm]],
          ['Subtotal', formatMxn(invoice.subtotalCents)],
          ['IVA', formatMxn(invoice.vatCents)],
          ['Total', formatMxn(invoice.totalCents)],
          invoice.uuid ? ['Folio fiscal', <span key="u" className="break-all">{invoice.uuid}</span>] : null,
          invoice.emailSent ? ['Enviada a', <span key="e" className="break-all">{invoice.email}</span>] : null,
          ['Emitió', invoice.createdBy],
        ]}
      />
      <div className="flex flex-wrap gap-2">
        {invoice.uuid ? (
          <>
            <button type="button" disabled={busy} onClick={() => void download('pdf')} className={BUTTON.dark}>
              Descargar PDF
            </button>
            <button type="button" disabled={busy} onClick={() => void download('xml')} className={BUTTON.plain}>
              Descargar XML
            </button>
            {invoice.status === 'vigente' && (
              <button type="button" onClick={() => setDialog('email')} className={BUTTON.plain}>
                Enviar por correo
              </button>
            )}
          </>
        ) : null}
        {(invoice.status === 'por_confirmar' || invoice.status === 'cancelacion_pendiente') && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                try {
                  await invoicingApi.refresh(branchId, invoice.id);
                } finally {
                  await onDone('Consultamos el estado de la factura.');
                }
              })
            }
            className={BUTTON.plain}
          >
            Revisar ahora
          </button>
        )}
        {data.canManage && invoice.status === 'vigente' && (
          <>
            {invoice.kind === 'individual' && !invoice.replacedById && (
              <button type="button" onClick={() => setDialog('substitute')} className={BUTTON.plain}>
                Corregir datos
              </button>
            )}
            <button type="button" onClick={() => setDialog('cancel')} className={BUTTON.danger}>
              Cancelar factura
            </button>
          </>
        )}
      </div>
    </>
  );

  return (
    <MasterDetail
      title={invoice ? `Factura ${folioOf(invoice)}` : 'Factura'}
      hint={view === 'ventas' ? 'Elige una venta para facturarla.' : 'Elige una factura para ver su detalle.'}
      onClose={() => setSelected(null)}
      detail={view === 'facturas' ? detail : null}
    >
      <Tabs
        small
        label="Ventas o facturas"
        tabs={[
          ['ventas', 'Ventas por facturar'],
          ['facturas', 'Facturas emitidas'],
        ]}
        value={view}
        onChange={(next) => {
          setView(next);
          setSelected(null);
          setSearch('');
        }}
      />
      {view === 'ventas' ? (
        <>
          <Toolbar
            search={{ value: search, onChange: setSearch, placeholder: 'Buscar folio, cliente o importe' }}
          >
            <FilterDate label="Día del cobro" value={date} onChange={setDate} />
          </Toolbar>
          {sales.error && <Notice kind="error">{sales.error}</Notice>}
          <DataTable
            rows={pending}
            columns={SALE_COLUMNS}
            rowKey={(s) => s.orderId}
            rowLabel={(s) => `venta ${s.folio}`}
            onSelect={(id) => setSelling(pending.find((s) => s.orderId === id) ?? null)}
            loading={ready && sales.loading}
            empty={ready ? 'No hay ventas por facturar ese día.' : 'Termina la configuración para facturar.'}
          />
        </>
      ) : (
        <>
          <Toolbar
            search={{ value: search, onChange: setSearch, placeholder: 'Buscar folio, cliente o RFC' }}
            actions={<ExportButton name="facturas" rows={invoices} columns={INVOICE_COLUMNS} />}
          />
          <DataTable
            rows={invoices}
            columns={VISIBLE}
            rowKey={(i) => i.id}
            rowLabel={(i) => `factura ${folioOf(i)}`}
            selected={selected}
            onSelect={(id) => {
              setError(null);
              setSelected(id);
            }}
            loading={loading}
            empty="Todavía no hay facturas."
          />
        </>
      )}

      {selling && (
        <InvoiceDialog
          title={`Facturar venta ${selling.folio}`}
          totalCents={selling.totalCents}
          initial={{ receiver: EMPTY_RECEIVER, paymentForm: selling.paymentForm, email: '' }}
          onClose={() => setSelling(null)}
          onSubmit={async (draft) =>
            finish(await invoicingApi.issue(branchId, selling.orderId, draft), 'Factura emitida.')
          }
        />
      )}
      {invoice && dialog === 'substitute' && (
        <InvoiceDialog
          title={`Corregir factura ${folioOf(invoice)}`}
          totalCents={invoice.totalCents}
          initial={{
            receiver: invoice.receiver,
            paymentForm: invoice.paymentForm,
            email: invoice.email ?? '',
          }}
          onClose={() => setDialog(null)}
          onSubmit={async (draft) =>
            finish(
              await invoicingApi.substitute(branchId, invoice.id, draft),
              'Factura nueva emitida. La anterior se cancela ante el SAT.',
            )
          }
        />
      )}
      {invoice && dialog === 'cancel' && (
        <CancelDialog
          invoice={invoice}
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            const result = await invoicingApi.cancel(branchId, invoice.id, reason);
            await finish(
              result,
              result.status === 'cancelada' ? 'Factura cancelada.' : 'Cancelación solicitada al SAT.',
            );
          }}
        />
      )}
      {invoice && dialog === 'email' && (
        <EmailDialog
          invoice={invoice}
          onClose={() => setDialog(null)}
          onSubmit={async (email) => {
            await invoicingApi.email(branchId, invoice.id, email);
            await onDone(`Factura enviada a ${email}.`);
          }}
        />
      )}
    </MasterDetail>
  );
}
