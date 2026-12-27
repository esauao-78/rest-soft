'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Plus, Trash2 } from 'lucide-react';
import {
  CASH_MOVEMENT_LABELS,
  DAY_SHIFT_LABELS,
  ORDER_CHANNEL_LABELS,
  PAYMENT_METHOD_LABELS,
  SALE_STATUS_LABELS,
  dayShiftOf,
  formatMxn,
  type CashMovementRow,
  type DiscountReasonRecord,
  type SaleRow,
  type SaleStatus,
  type SalesHistoryResponse,
  type TipRow,
} from '@mesa-norte/contracts';
import { suiteApi } from '@/lib/suite-api';
import { RemoveOrdersDialog } from '@/components/orders/RemoveOrdersDialog';
import { dayLabel, inRange, matchesText, parseMoney, periodRange, sumBy, type Period } from '@/lib/suite';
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
  MoneyInput,
  Notice,
  PeriodFilter,
  Toolbar,
  requireMoney,
  type Column,
} from '@/components/suite/kit';

export interface SalesTabProps {
  data: SalesHistoryResponse | null;
  loading: boolean;
  period: Period;
  onPeriod: (period: Period) => void;
  onClearPeriod: () => void;
}

const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });
const SHIFTS = Object.entries(DAY_SHIFT_LABELS);
const METHODS = Object.entries(PAYMENT_METHOD_LABELS);
const CHANNELS = Object.entries(ORDER_CHANNEL_LABELS);
const optionsOf = (values: Array<string | null>) =>
  [...new Set(values.filter((v): v is string => Boolean(v)))]
    .sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
    .map((v) => [v, v] as const);
const placeOf = (row: { channel: SaleRow['channel']; tableNumber: number | null }) =>
  row.tableNumber ? `Mesa ${row.tableNumber}` : ORDER_CHANNEL_LABELS[row.channel];

const SALE_TONES: Record<SaleStatus, 'ok' | 'info' | 'muted' | 'warn'> = {
  abierta: 'info',
  cerrada: 'ok',
  cancelada: 'muted',
  reembolsada: 'warn',
};

/** Filtros guardados por nombre, con un solo «Limpiar» */
function useFilters() {
  const [values, setValues] = useState<Record<string, string>>({});
  return {
    get: (key: string) => values[key] ?? '',
    bind: (key: string) => ({
      value: values[key] ?? '',
      onChange: (value: string) => setValues((prev) => ({ ...prev, [key]: value })),
    }),
    /** Sin filtro elegido, todo pasa */
    pass: (key: string, value: string | null) => !values[key] || values[key] === value,
    clear: () => setValues({}),
  };
}

// ---------- Historial de ventas ----------

/** Cancelada sin cobros: el dueño o gerente puede quitarla del historial */
const removable = (s: SaleRow) =>
  s.status === 'cancelada' && s.paidCents === 0 && s.refundedCents === 0;

export function SalesTab({
  data,
  loading,
  period,
  onPeriod,
  onClearPeriod,
  branchId,
  canRemove,
  onDone,
}: SalesTabProps & {
  branchId: string;
  canRemove: boolean;
  onDone: (message: string) => Promise<void>;
}) {
  const [removing, setRemoving] = useState<SaleRow[] | null>(null);
  const f = useFilters();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const byClose = f.get('hora') === 'cierre';
  const all = useMemo(() => data?.sales ?? [], [data]);
  const range = periodRange(period);
  const rows = all.filter(
    (s) =>
      inRange(byClose ? s.closedOn : s.openedOn, range) &&
      (!f.get('turno') ||
        dayShiftOf((byClose ? s.closedHour : null) ?? s.openedHour) === f.get('turno')) &&
      f.pass('estado', s.status) &&
      f.pass('tipo', s.channel) &&
      f.pass('mesero', s.attendedBy) &&
      f.pass('cliente', s.customerName) &&
      (!f.get('medio') || s.methods.some((m) => m === f.get('medio'))) &&
      f.pass('mesa', s.tableNumber === null ? null : String(s.tableNumber)) &&
      f.pass('factura', s.invoiced ? 'si' : 'no') &&
      matchesText(f.get('buscar'), s.folio, s.customerName, s.attendedBy, placeOf(s)),
  );
  // Las cuentas sin cobrar no son ventas todavía, salvo que se pidan
  const counted = f.get('estado')
    ? rows
    : rows.filter((s) => s.status === 'cerrada' || s.status === 'reembolsada');
  const net = (s: SaleRow) => s.totalCents - s.refundedCents;
  const total = sumBy(counted, net);
  const guests = sumBy(counted, (s) => s.guests);
  const open = rows.filter((s) => s.status === 'abierta').length;
  const selected = all.find((s) => s.orderId === selectedId) ?? null;
  const canceled = canRemove ? rows.filter(removable) : [];

  const columns: Array<Column<SaleRow>> = [
    {
      label: 'Fecha',
      value: (s) =>
        byClose && s.closedAt
          ? `${dayLabel(s.closedOn ?? s.openedOn)} ${timeOf(s.closedAt)}`
          : `${dayLabel(s.openedOn)} ${timeOf(s.openedAt)}`,
    },
    { label: 'Folio', value: (s) => s.folio, wide: true },
    { label: 'Venta', value: placeOf },
    { label: 'Atendió', value: (s) => s.attendedBy, wide: true },
    { label: 'Cliente', value: (s) => s.customerName, wide: true },
    {
      label: 'Estado',
      value: (s) => SALE_STATUS_LABELS[s.status],
      render: (s) => <Badge tone={SALE_TONES[s.status]}>{SALE_STATUS_LABELS[s.status]}</Badge>,
      wide: true,
    },
    {
      label: 'Medio de pago',
      value: (s) => s.methods.map((m) => PAYMENT_METHOD_LABELS[m]).join(' + '),
      wide: true,
    },
    { label: 'Total', value: (s) => net(s) / 100, render: (s) => formatMxn(net(s)), right: true },
  ];

  return (
    <>
      <Toolbar
        search={{ ...f.bind('buscar'), placeholder: 'Buscar folio, cliente o mesero' }}
        onClear={() => {
          f.clear();
          onClearPeriod();
        }}
        actions={
          <>
            <ExportButton name="ventas" rows={rows} columns={columns} />
            {canceled.length > 0 && (
              <button
                type="button"
                onClick={() => setRemoving(canceled)}
                className={`${BUTTON.plain} text-[#9B1C1C]`}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Eliminar canceladas ({canceled.length})
              </button>
            )}
          </>
        }
      >
        <PeriodFilter value={period} onChange={onPeriod} />
        <FilterSelect
          label="Contar por"
          all={null}
          value={f.get('hora') || 'inicio'}
          onChange={f.bind('hora').onChange}
          options={[
            ['inicio', 'Hora de inicio'],
            ['cierre', 'Hora de cierre'],
          ]}
        />
        <FilterSelect label="Turno" {...f.bind('turno')} options={SHIFTS} />
        <FilterSelect
          label="Estado de venta"
          {...f.bind('estado')}
          options={Object.entries(SALE_STATUS_LABELS)}
        />
        <FilterSelect label="Tipo de venta" {...f.bind('tipo')} options={CHANNELS} />
        <FilterSelect
          label="Mesero o repartidor"
          {...f.bind('mesero')}
          options={optionsOf(all.map((s) => s.attendedBy))}
        />
        <FilterSelect
          label="Cliente"
          {...f.bind('cliente')}
          options={optionsOf(all.map((s) => s.customerName))}
        />
        <FilterSelect label="Medio de pago" {...f.bind('medio')} options={METHODS} />
        <FilterSelect
          label="Mesa"
          all="Todas"
          {...f.bind('mesa')}
          options={optionsOf(all.map((s) => (s.tableNumber ? String(s.tableNumber) : null)))}
        />
        <FilterSelect
          label="Facturación"
          {...f.bind('factura')}
          options={[
            ['si', 'Con factura'],
            ['no', 'Sin factura'],
          ]}
        />
      </Toolbar>
      <Kpis
        items={[
          {
            label: 'Ventas',
            value: formatMxn(total),
            hint: `${counted.length} ${counted.length === 1 ? 'venta' : 'ventas'}${
              open && !f.get('estado') ? ` · ${open} sin cobrar aparte` : ''
            }`,
          },
          {
            label: 'Promedio por venta',
            value: formatMxn(counted.length ? Math.round(total / counted.length) : 0),
          },
          { label: 'Personas', value: String(guests) },
          {
            label: 'Promedio por persona',
            value: formatMxn(guests ? Math.round(total / guests) : 0),
          },
        ]}
      />
      <MasterDetail
        title={selected ? `Venta ${selected.folio}` : 'Detalle de la venta'}
        hint="Selecciona una venta para ver su detalle"
        onClose={() => setSelectedId(null)}
        detail={
          selected && (
            <>
              <Facts
                rows={[
                  [
                    'Estado',
                    <Badge key="estado" tone={SALE_TONES[selected.status]}>
                      {SALE_STATUS_LABELS[selected.status]}
                    </Badge>,
                  ],
                  ['Venta', placeOf(selected)],
                  ['Abrió', `${dayLabel(selected.openedOn)} ${timeOf(selected.openedAt)}`],
                  Boolean(selected.closedAt) && [
                    'Cerró',
                    `${dayLabel(selected.closedOn!)} ${timeOf(selected.closedAt!)}`,
                  ],
                  ['Atendió', selected.attendedBy],
                  Boolean(selected.customerName) && ['Cliente', selected.customerName],
                  ['Personas', selected.guests],
                  selected.methods.length > 0 && [
                    'Medio de pago',
                    selected.methods.map((m) => PAYMENT_METHOD_LABELS[m]).join(' + '),
                  ],
                  selected.registerNames.length > 0 && ['Caja', selected.registerNames.join(', ')],
                  ['Factura', selected.invoiced ? 'Sí' : 'No'],
                ]}
              />
              <div>
                <h3 className="text-sm font-bold">Productos</h3>
                <Facts
                  rows={selected.items.map(
                    (i) => [`${i.quantity} × ${i.name}`, formatMxn(i.totalCents)] as const,
                  )}
                />
              </div>
              <Facts
                rows={[
                  ['Subtotal', formatMxn(selected.subtotalCents)],
                  selected.discountCents > 0 && [
                    selected.discountName ? `Descuento: ${selected.discountName}` : 'Descuento',
                    formatMxn(-selected.discountCents),
                  ],
                  selected.deliveryFeeCents > 0 && ['Envío', formatMxn(selected.deliveryFeeCents)],
                  ['Total', formatMxn(selected.totalCents)],
                  ['Pagado', formatMxn(selected.paidCents)],
                  selected.refundedCents > 0 && ['Devuelto', formatMxn(-selected.refundedCents)],
                  selected.tipCents > 0 && ['Propina', formatMxn(selected.tipCents)],
                ]}
              />
              {canRemove && removable(selected) && (
                <button
                  type="button"
                  onClick={() => setRemoving([selected])}
                  className={`${BUTTON.plain} w-full text-[#9B1C1C]`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Eliminar del historial
                </button>
              )}
              {selected.status !== 'cancelada' && (
                <Link href="/operacion/caja" className={`${BUTTON.plain} w-full`}>
                  {selected.status === 'abierta' ? 'Cobrar en caja' : 'Ticket y devoluciones en caja'}
                </Link>
              )}
            </>
          )
        }
      >
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(s) => s.orderId}
          rowLabel={(s) => `venta ${s.folio}`}
          selected={selectedId}
          onSelect={setSelectedId}
          loading={loading}
          empty="No hay ventas con estos filtros."
        />
      </MasterDetail>
      {removing && (
        <RemoveOrdersDialog
          branchId={branchId}
          orders={removing.map((s) => ({ id: s.orderId, folio: s.folio }))}
          onClose={() => setRemoving(null)}
          onDone={async (message) => {
            setSelectedId(null);
            await onDone(message);
          }}
        />
      )}
    </>
  );
}

// ---------- Movimientos de caja ----------

const MOVEMENT_LABELS = { ...CASH_MOVEMENT_LABELS, ajuste: 'Ajuste de corte' };

export function MovementsTab({
  data,
  loading,
  period,
  onPeriod,
  onClearPeriod,
  onNew,
  branchId,
  canRemove,
  onDone,
}: SalesTabProps & {
  onNew: (() => void) | null;
  branchId: string;
  canRemove: boolean;
  onDone: (message: string) => Promise<void>;
}) {
  const f = useFilters();
  const [removing, setRemoving] = useState<CashMovementRow | null>(null);
  const [reason, setReason] = useState('');
  const [locked, setLocked] = useState<string | null>(null);
  const all = data?.movements ?? [];
  const rows = all.filter(
    (m) =>
      (!f.get('turno') || dayShiftOf(m.hour) === f.get('turno')) &&
      f.pass('tipo', m.type) &&
      f.pass('caja', m.registerName) &&
      f.pass('cuenta', m.accountName),
  );
  const columns: Array<Column<CashMovementRow>> = [
    { label: 'Fecha', value: (m) => `${dayLabel(m.on)} ${timeOf(m.at)}` },
    { label: 'Caja', value: (m) => m.registerName, wide: true },
    {
      label: 'Monto',
      value: (m) => m.amountCents / 100,
      render: (m) => formatMxn(m.amountCents),
      right: true,
    },
    { label: 'Tipo', value: (m) => MOVEMENT_LABELS[m.type] },
    { label: 'Cuenta', value: (m) => m.accountName, wide: true },
    { label: 'Comentario', value: (m) => m.comment },
    { label: 'Registró', value: (m) => m.createdBy, wide: true },
  ];
  const actions: Column<CashMovementRow> = {
    label: 'Eliminar',
    value: () => '',
    right: true,
    render: (m) => (
      <button
        type="button"
        title="Eliminar"
        aria-label={`Eliminar ${MOVEMENT_LABELS[m.type]} de ${formatMxn(m.amountCents)}: ${m.comment}`}
        onClick={() => {
          setLocked(m.lockedReason ?? null);
          if (m.lockedReason) return;
          setReason('');
          setRemoving(m);
        }}
        className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#9B1C1C] hover:bg-[#FBEAEA]"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
    ),
  };
  return (
    <>
      <Toolbar
        onClear={() => {
          f.clear();
          onClearPeriod();
        }}
        actions={
          <>
            <ExportButton name="movimientos-de-caja" rows={rows} columns={columns} />
            {onNew && (
              <button type="button" onClick={onNew} className={BUTTON.primary}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nuevo movimiento
              </button>
            )}
          </>
        }
      >
        <PeriodFilter value={period} onChange={onPeriod} />
        <FilterSelect label="Turno" {...f.bind('turno')} options={SHIFTS} />
        <FilterSelect label="Tipo" {...f.bind('tipo')} options={Object.entries(MOVEMENT_LABELS)} />
        <FilterSelect
          label="Caja"
          all="Todas"
          {...f.bind('caja')}
          options={optionsOf(all.map((m) => m.registerName))}
        />
        <FilterSelect
          label="Cuenta"
          all="Todas"
          {...f.bind('cuenta')}
          options={optionsOf(all.map((m) => m.accountName))}
        />
      </Toolbar>
      <Kpis
        items={[
          { label: 'Registros', value: String(rows.length) },
          {
            label: 'Entradas',
            value: formatMxn(sumBy(rows, (m) => Math.max(0, m.amountCents))),
          },
          { label: 'Salidas', value: formatMxn(sumBy(rows, (m) => Math.min(0, m.amountCents))) },
          { label: 'Total', value: formatMxn(sumBy(rows, (m) => m.amountCents)) },
        ]}
      />
      {locked && (
        <Notice kind="warn" onClose={() => setLocked(null)}>
          {locked}
        </Notice>
      )}
      <DataTable
        rows={rows}
        columns={canRemove ? [...columns, actions] : columns}
        rowKey={(m) => m.id}
        loading={loading}
        empty="No hay movimientos de caja con estos filtros."
      />
      {removing && (
        <FormDialog
          title="Eliminar movimiento"
          submitLabel="Eliminar"
          danger
          onClose={() => setRemoving(null)}
          onSubmit={async () => {
            await suiteApi.removeMovement(branchId, removing.sessionId, removing.id, reason.trim());
            await onDone('Movimiento eliminado. El corte se recalculó.');
          }}
        >
          <Facts
            rows={[
              ['Tipo', MOVEMENT_LABELS[removing.type]],
              ['Monto', formatMxn(removing.amountCents)],
              ['Caja', removing.registerName],
              ['Comentario', removing.comment],
            ]}
          />
          <p className="text-sm text-[#48606A]">
            {removing.accountName
              ? `También se quita de la cuenta ${removing.accountName}. `
              : ''}
            No se puede recuperar. Queda en la auditoría quién lo eliminó y por qué.
          </p>
          <Field label="Motivo">
            <input
              required
              minLength={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej. fue una prueba"
              className={INPUT}
            />
          </Field>
        </FormDialog>
      )}
    </>
  );
}

// ---------- Propinas ----------

export function TipsTab({ data, loading, period, onPeriod, onClearPeriod }: SalesTabProps) {
  const f = useFilters();
  const all = data?.tips ?? [];
  const rows = all.filter(
    (t) =>
      (!f.get('turno') || dayShiftOf(t.hour) === f.get('turno')) &&
      f.pass('mesero', t.attendedBy) &&
      f.pass('tipo', t.channel) &&
      f.pass('cliente', t.customerName) &&
      f.pass('medio', t.method),
  );
  const perWaiter = Object.entries(
    rows.reduce<Record<string, number>>((acc, t) => {
      acc[t.attendedBy] = (acc[t.attendedBy] ?? 0) + t.tipCents;
      return acc;
    }, {}),
  ).sort((a, b) => b[1] - a[1]);
  const columns: Array<Column<TipRow>> = [
    { label: 'Fecha', value: (t) => `${dayLabel(t.on)} ${timeOf(t.at)}` },
    { label: 'Mesa', value: placeOf, wide: true },
    { label: 'Mesero o repartidor', value: (t) => t.attendedBy },
    { label: 'Cliente', value: (t) => t.customerName, wide: true },
    { label: 'Medio de pago', value: (t) => PAYMENT_METHOD_LABELS[t.method], wide: true },
    {
      label: 'Total de venta',
      value: (t) => t.saleTotalCents / 100,
      render: (t) => formatMxn(t.saleTotalCents),
      right: true,
      wide: true,
    },
    {
      label: 'Propina',
      value: (t) => t.tipCents / 100,
      render: (t) => formatMxn(t.tipCents),
      right: true,
    },
  ];
  return (
    <>
      <Toolbar
        onClear={() => {
          f.clear();
          onClearPeriod();
        }}
        actions={<ExportButton name="propinas" rows={rows} columns={columns} />}
      >
        <PeriodFilter value={period} onChange={onPeriod} />
        <FilterSelect label="Turno" {...f.bind('turno')} options={SHIFTS} />
        <FilterSelect
          label="Mesero o repartidor"
          {...f.bind('mesero')}
          options={optionsOf(all.map((t) => t.attendedBy))}
        />
        <FilterSelect label="Tipo de venta" {...f.bind('tipo')} options={CHANNELS} />
        <FilterSelect
          label="Cliente"
          {...f.bind('cliente')}
          options={optionsOf(all.map((t) => t.customerName))}
        />
        <FilterSelect label="Medio de pago" {...f.bind('medio')} options={METHODS} />
      </Toolbar>
      <Kpis
        items={[
          { label: 'Registros', value: String(rows.length) },
          { label: 'Total', value: formatMxn(sumBy(rows, (t) => t.tipCents)) },
        ]}
      />
      {perWaiter.length > 1 && (
        <div className="rounded-xl border border-[#DFE5E8] bg-white px-4 py-2">
          <Facts rows={perWaiter.map(([name, cents]) => [name, formatMxn(cents)] as const)} />
        </div>
      )}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(t) => t.id}
        loading={loading}
        empty="No hay propinas con estos filtros."
      />
    </>
  );
}

// ---------- Descuentos ----------

interface DiscountUse {
  key: string;
  name: string;
  reason: DiscountReasonRecord | null;
  count: number;
  cents: number;
  last: string | null;
}

const reasonAmount = (reason: DiscountReasonRecord | null) => {
  if (!reason) return '';
  if (reason.type === 'porcentaje') return `${reason.value}%`;
  return reason.type === 'monto' ? formatMxn(reason.value) : 'Libre';
};

export function DiscountsTab({
  data,
  loading,
  period,
  onPeriod,
  onClearPeriod,
  branchId,
  canEdit,
  onSaved,
}: SalesTabProps & {
  branchId: string;
  canEdit: boolean;
  onSaved: (message: string) => Promise<void>;
}) {
  const f = useFilters();
  const [form, setForm] = useState<{ record: DiscountReasonRecord | null } | null>(null);
  const range = periodRange(period);
  const used = (data?.sales ?? []).filter(
    (s) =>
      s.discountCents > 0 &&
      (s.status === 'cerrada' || s.status === 'reembolsada') &&
      inRange(s.closedOn, range),
  );
  const reasons = data?.discountReasons ?? [];
  const uses = new Map<string, DiscountUse>(
    reasons.map((r) => [
      r.name.toLowerCase(),
      { key: r.id, name: r.name, reason: r, count: 0, cents: 0, last: null },
    ]),
  );
  for (const sale of used) {
    const name = sale.discountName ?? 'Sin motivo';
    const use = uses.get(name.toLowerCase()) ?? {
      key: name,
      name,
      reason: null,
      count: 0,
      cents: 0,
      last: null,
    };
    use.count += 1;
    use.cents += sale.discountCents;
    if (!use.last || sale.closedOn! > use.last) use.last = sale.closedOn;
    uses.set(name.toLowerCase(), use);
  }
  const rows = [...uses.values()]
    .filter(
      (u) =>
        matchesText(f.get('buscar'), u.name) &&
        (!f.get('estado') || (u.reason && u.reason.active === (f.get('estado') === 'activo'))),
    )
    .sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name, 'es'));
  const columns: Array<Column<DiscountUse>> = [
    { label: 'Nombre', value: (u) => u.name },
    { label: 'Importe', value: (u) => reasonAmount(u.reason), wide: true },
    {
      label: 'Estado',
      value: (u) => (u.reason ? (u.reason.active ? 'Activo' : 'Inactivo') : 'Promoción o suelto'),
      render: (u) => (
        <Badge tone={u.reason?.active ? 'ok' : 'muted'}>
          {u.reason ? (u.reason.active ? 'Activo' : 'Inactivo') : 'Promoción o suelto'}
        </Badge>
      ),
      wide: true,
    },
    { label: 'Veces usado', value: (u) => u.count, right: true },
    {
      label: 'Monto usado',
      value: (u) => u.cents / 100,
      render: (u) => formatMxn(u.cents),
      right: true,
    },
    { label: 'Última vez usado', value: (u) => u.last && dayLabel(u.last), wide: true },
  ];
  return (
    <>
      <Toolbar
        search={{ ...f.bind('buscar'), placeholder: 'Buscar descuento' }}
        onClear={() => {
          f.clear();
          onClearPeriod();
        }}
        actions={
          <>
            <ExportButton name="descuentos" rows={rows} columns={columns} />
            {canEdit && (
              <button
                type="button"
                onClick={() => setForm({ record: null })}
                className={BUTTON.primary}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nuevo descuento
              </button>
            )}
          </>
        }
      >
        <PeriodFilter value={period} onChange={onPeriod} />
        <FilterSelect
          label="Estado"
          {...f.bind('estado')}
          options={[
            ['activo', 'Activos'],
            ['inactivo', 'Inactivos'],
          ]}
        />
      </Toolbar>
      <Kpis
        items={[
          { label: 'Activos', value: String(reasons.filter((r) => r.active).length) },
          { label: 'Inactivos', value: String(reasons.filter((r) => !r.active).length) },
          { label: 'Descuentos aplicados', value: String(sumBy(rows, (u) => u.count)) },
          { label: 'Total descontado', value: formatMxn(sumBy(rows, (u) => u.cents)) },
        ]}
      />
      {canEdit && (
        <p className="text-sm text-[#48606A]">
          Los descuentos activos aparecen en la pantalla de cobro. Toca uno para editarlo o
          desactivarlo.
        </p>
      )}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(u) => u.key}
        rowLabel={(u) => u.name}
        onSelect={
          canEdit
            ? (key) => {
                const record = reasons.find((r) => r.id === key);
                if (record) setForm({ record });
              }
            : undefined
        }
        loading={loading}
        empty="No hay descuentos con estos filtros."
      />
      {form && (
        <DiscountDialog
          record={form.record}
          onClose={() => setForm(null)}
          onSave={async (body) => {
            await suiteApi.saveDiscountReason(branchId, form.record?.id ?? null, body);
            await onSaved('Descuento guardado.');
          }}
        />
      )}
    </>
  );
}

function DiscountDialog({
  record,
  onClose,
  onSave,
}: {
  record: DiscountReasonRecord | null;
  onClose: () => void;
  onSave: (body: Omit<DiscountReasonRecord, 'id' | 'organizationId'>) => Promise<void>;
}) {
  const [name, setName] = useState(record?.name ?? '');
  const [type, setType] = useState(record?.type ?? 'porcentaje');
  const [value, setValue] = useState(
    !record || record.type === 'libre'
      ? ''
      : String(record.type === 'monto' ? record.value / 100 : record.value),
  );
  const [active, setActive] = useState(record?.active ?? true);
  return (
    <FormDialog
      title={record ? 'Editar descuento' : 'Nuevo descuento'}
      submitLabel="Guardar"
      onClose={onClose}
      onSubmit={() =>
        onSave({
          name: name.trim(),
          type,
          value:
            type === 'libre'
              ? 0
              : type === 'monto'
                ? requireMoney(parseMoney(value), 'el importe')
                : Number(value),
          active,
        })
      }
    >
      <Field label="Nombre">
        <input
          required
          minLength={2}
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={INPUT}
        />
      </Field>
      <Field label="Cuánto descuenta">
        <select
          value={type}
          onChange={(e) => {
            setType(e.target.value as DiscountReasonRecord['type']);
            setValue('');
          }}
          className={INPUT}
        >
          <option value="porcentaje">Un porcentaje</option>
          <option value="monto">Un importe fijo</option>
          <option value="libre">Se escribe al cobrar</option>
        </select>
      </Field>
      {type === 'porcentaje' && (
        <Field label="Porcentaje">
          <input
            type="number"
            required
            min={1}
            max={100}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className={INPUT}
          />
        </Field>
      )}
      {type === 'monto' && (
        <Field label="Importe">
          <MoneyInput value={value} onChange={setValue} />
        </Field>
      )}
      <Field label="Estado">
        <select
          value={active ? 'si' : 'no'}
          onChange={(e) => setActive(e.target.value === 'si')}
          className={INPUT}
        >
          <option value="si">Activo: aparece al cobrar</option>
          <option value="no">Inactivo</option>
        </select>
      </Field>
    </FormDialog>
  );
}
