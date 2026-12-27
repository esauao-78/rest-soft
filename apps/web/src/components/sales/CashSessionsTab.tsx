'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import {
  CASH_MOVEMENT_LABELS,
  formatMxn,
  type CashRegisterConfig,
  type CashSessionView,
  type SalesHistoryResponse,
} from '@mesa-norte/contracts';
import { suiteApi } from '@/lib/suite-api';
import {
  dayLabel,
  inRange,
  newPeriod,
  periodRange,
  sumBy,
  todayIso,
} from '@/lib/suite';
import {
  AdjustCashDialog,
  CloseCashDialog,
  MovementDialog,
  OpenCashDialog,
  ReconcileCashDialog,
  liveDrawerCents,
} from '@/components/cash/CashDialogs';
import {
  BUTTON,
  Badge,
  DataTable,
  ExportButton,
  Facts,
  FilterSelect,
  Kpis,
  MasterDetail,
  PeriodFilter,
  Tabs,
  Toolbar,
  type Column,
} from '@/components/suite/kit';

export interface CashState {
  registers: CashRegisterConfig[];
  openSessions: CashSessionView[];
  closedSessions: CashSessionView[];
}

type Dialog = 'open' | 'movement' | 'close' | 'adjust' | 'reconcile';

const HIDDEN = 'Oculto hasta el cierre';
const money = (cents: number | null) => (cents === null ? HIDDEN : formatMxn(cents));
const localDay = (iso: string) => todayIso(new Date(iso));
const moment = (iso: string) =>
  `${dayLabel(localDay(iso))} ${new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
const spanOf = (s: CashSessionView) =>
  `${moment(s.openedAt)} – ${s.closedAt ? moment(s.closedAt) : 'abierta'}`;
const systemCents = (s: CashSessionView) =>
  s.status === 'abierta' ? liveDrawerCents(s) : s.expectedCashCents;
/** Lo que contó quien cerró, más los ajustes hechos después */
const differenceCents = (s: CashSessionView) =>
  s.status === 'abierta'
    ? null
    : (s.differenceCents ?? 0) + sumBy(s.postCloseAdjustments, (a) => a.deltaCents);
const finalDifference = (s: CashSessionView) =>
  s.reconciliation
    ? s.reconciliation.cashCents - (s.expectedCashCents ?? 0)
    : (differenceCents(s) ?? 0);

function Difference({ cents }: { cents: number | null }) {
  if (cents === null) return <span className="text-[#48606A]">Pendiente</span>;
  if (cents === 0) return <Badge tone="ok">Cuadra</Badge>;
  return (
    <Badge tone={cents < 0 ? 'error' : 'warn'}>
      {cents < 0 ? 'Falta' : 'Sobra'} {formatMxn(Math.abs(cents))}
    </Badge>
  );
}

export function CashSessionsTab({
  branchId,
  cash,
  loading,
  accounts,
  categories,
  canOperate,
  isAdmin,
  onDone,
}: {
  branchId: string;
  cash: CashState | null;
  loading: boolean;
  accounts: SalesHistoryResponse['accounts'];
  categories: SalesHistoryResponse['expenseCategories'];
  canOperate: boolean;
  isAdmin: boolean;
  onDone: (message: string) => Promise<void>;
}) {
  const [view, setView] = useState<'cajas' | 'conciliacion'>('cajas');
  const [status, setStatus] = useState('');
  const [user, setUser] = useState('');
  const [register, setRegister] = useState('');
  const [period, setPeriod] = useState(() => newPeriod('mes'));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const openSessions = cash?.openSessions ?? [];
  const sessions = [...openSessions, ...(cash?.closedSessions ?? [])].sort((a, b) =>
    b.openedAt.localeCompare(a.openedAt),
  );
  const selected = sessions.find((s) => s.id === selectedId) ?? null;
  const reconciling = view === 'conciliacion';
  const range = periodRange(period);
  const inPeriod = sessions.filter(
    (s) =>
      inRange(localDay(s.closedAt ?? s.openedAt), range) && (!register || s.registerId === register),
  );
  const rows = reconciling
    ? inPeriod.filter(
        (s) =>
          s.status === 'cerrada' &&
          (!status || Boolean(s.reconciliation) === (status === 'conciliada')) &&
          (!user || s.closedBy === user),
      )
    : inPeriod.filter((s) => !status || s.status === status);

  const sessionColumns: Array<Column<CashSessionView>> = [
    {
      label: 'Apertura / Cierre',
      value: spanOf,
      render: (s) => (
        <>
          <span className="block">{s.registerName}</span>
          <span className="block text-xs font-normal text-[#48606A]">{spanOf(s)}</span>
        </>
      ),
    },
  ];
  const cents = (
    label: string,
    value: (s: CashSessionView) => number | null,
    whenNull: string,
    wide = true,
  ): Column<CashSessionView> => ({
    label,
    value: (s) => {
      const amount = value(s);
      return amount === null ? whenNull : amount / 100;
    },
    render: (s) => {
      const amount = value(s);
      return amount === null ? (
        <span className="text-[#48606A]">{whenNull}</span>
      ) : (
        formatMxn(amount)
      );
    },
    right: true,
    wide,
  });
  const columns: Array<Column<CashSessionView>> = reconciling
    ? [
        ...sessionColumns,
        {
          label: 'Estado',
          value: (s) => (s.reconciliation ? 'Conciliada' : 'Pendiente'),
          render: (s) => (
            <Badge tone={s.reconciliation ? 'ok' : 'warn'}>
              {s.reconciliation ? 'Conciliada' : 'Pendiente'}
            </Badge>
          ),
        },
        cents('Sistema', systemCents, HIDDEN),
        cents('Usuario', (s) => s.declaredCashCents, ''),
        cents('Conciliado', (s) => s.reconciliation?.cashCents ?? null, 'Pendiente'),
        {
          label: 'Diferencia',
          value: (s) => finalDifference(s) / 100,
          render: (s) => <Difference cents={finalDifference(s)} />,
          wide: true,
        },
        { label: 'Cerrado por', value: (s) => s.closedBy, wide: true },
      ]
    : [
        ...sessionColumns,
        cents('Sistema', systemCents, HIDDEN),
        cents('Usuario', (s) => s.declaredCashCents, 'Sin contar'),
        {
          label: 'Diferencia',
          value: (s) => {
            const amount = differenceCents(s);
            return amount === null ? '' : amount / 100;
          },
          render: (s) => <Difference cents={differenceCents(s)} />,
          wide: true,
        },
        {
          label: 'Estado',
          value: (s) => (s.status === 'abierta' ? 'Abierta' : 'Cerrada'),
          render: (s) => (
            <Badge tone={s.status === 'abierta' ? 'ok' : 'muted'}>
              {s.status === 'abierta' ? 'Abierta' : 'Cerrada'}
            </Badge>
          ),
        },
      ];

  const live = openSessions.map(liveDrawerCents);
  const sales = rows.map((s) => s.totals.netSalesCents);
  const total = (values: Array<number | null>) =>
    values.some((v) => v === null) ? null : sumBy(values, (v) => v ?? 0);
  const close = () => setDialog(null);

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Tabs
          small
          label="Arqueos de caja"
          tabs={[
            ['cajas', 'Cajas'],
            ['conciliacion', 'Conciliación'],
          ]}
          value={view}
          onChange={(next) => {
            setView(next);
            setStatus('');
            setUser('');
            setSelectedId(null);
          }}
        />
        <Badge tone={openSessions.length ? 'ok' : 'muted'}>
          {openSessions.length ? 'Caja abierta' : 'Caja cerrada'}
        </Badge>
      </div>
      <Toolbar
        onClear={() => {
          setStatus('');
          setUser('');
          setRegister('');
          setPeriod(newPeriod('mes'));
        }}
        actions={
          <>
            <ExportButton
              name={reconciling ? 'conciliacion-de-cajas' : 'arqueos-de-caja'}
              rows={rows}
              columns={columns}
            />
            {canOperate && !reconciling && (
              <button type="button" onClick={() => setDialog('open')} className={BUTTON.primary}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Abrir caja
              </button>
            )}
          </>
        }
      >
        <PeriodFilter value={period} onChange={setPeriod} />
        <FilterSelect
          label="Estado"
          value={status}
          onChange={setStatus}
          options={
            reconciling
              ? [
                  ['pendiente', 'Pendientes'],
                  ['conciliada', 'Conciliadas'],
                ]
              : [
                  ['abierta', 'Abiertas'],
                  ['cerrada', 'Cerradas'],
                ]
          }
        />
        <FilterSelect
          label="Caja"
          all="Todas"
          value={register}
          onChange={setRegister}
          options={(cash?.registers ?? []).map((r) => [r.id, r.name] as const)}
        />
        {reconciling && (
          <FilterSelect
            label="Cerrado por"
            value={user}
            onChange={setUser}
            options={[...new Set(sessions.map((s) => s.closedBy))]
              .filter((name): name is string => Boolean(name))
              .map((name) => [name, name] as const)}
          />
        )}
      </Toolbar>
      <Kpis
        items={
          reconciling
            ? [
                { label: 'Total de cajas', value: String(rows.length) },
                {
                  label: 'Pendientes',
                  value: String(rows.filter((s) => !s.reconciliation).length),
                },
                {
                  label: 'Conciliadas',
                  value: String(rows.filter((s) => s.reconciliation).length),
                },
                { label: 'Diferencia total', value: formatMxn(sumBy(rows, finalDifference)) },
              ]
            : [
                { label: 'Cajas abiertas', value: String(openSessions.length) },
                { label: 'Saldo actual', value: money(total(live)) },
                { label: 'Total de ventas', value: money(total(sales)) },
                {
                  label: 'Entradas',
                  value: formatMxn(sumBy(rows, (s) => s.totals.ingresosCents)),
                },
                {
                  label: 'Salidas',
                  value: formatMxn(
                    sumBy(rows, (s) => s.totals.retirosCents + s.totals.gastosCajaCents),
                  ),
                },
              ]
        }
      />
      <MasterDetail
        title={selected?.registerName ?? 'Detalle de la caja'}
        hint={reconciling ? 'Selecciona un corte para conciliarlo' : 'Selecciona una caja para ver su detalle'}
        onClose={() => setSelectedId(null)}
        detail={
          selected && (
            <>
              <Facts
                rows={[
                  ['Abrió', `${selected.openedBy}, ${moment(selected.openedAt)}`],
                  Boolean(selected.closedAt) && [
                    'Cerró',
                    `${selected.closedBy}, ${moment(selected.closedAt!)}`,
                  ],
                  ['Fondo inicial', formatMxn(selected.openingFloatCents)],
                  ['Ventas netas', money(selected.totals.netSalesCents)],
                  ['Cobrado en efectivo', money(selected.totals.cashPaymentsCents)],
                  ['Cobrado con tarjeta', formatMxn(selected.totals.externalCardPaymentsCents)],
                  ['Transferencias', formatMxn(selected.totals.transferPaymentsCents)],
                  (selected.totals.otherPaymentsCents ?? 0) > 0 && [
                    'Cheque, voucher y cta. cliente',
                    formatMxn(selected.totals.otherPaymentsCents),
                  ],
                  ['Propinas', money(selected.totals.tipsCents)],
                  ['Propinas en efectivo', money(selected.totals.cashTipsCents)],
                  ['Entradas', formatMxn(selected.totals.ingresosCents)],
                  [
                    'Salidas',
                    formatMxn(-(selected.totals.retirosCents + selected.totals.gastosCajaCents)),
                  ],
                  selected.totals.cashRefundsCents > 0 && [
                    'Devoluciones en efectivo',
                    formatMxn(-selected.totals.cashRefundsCents),
                  ],
                  ['Efectivo según el sistema', money(systemCents(selected))],
                  selected.declaredCashCents !== null && [
                    'Efectivo contado al cerrar',
                    formatMxn(selected.declaredCashCents),
                  ],
                  [
                    'Diferencia al cerrar',
                    <Difference key="diferencia" cents={differenceCents(selected)} />,
                  ],
                  Boolean(selected.closeNote) && ['Nota', selected.closeNote],
                ]}
              />
              {selected.reconciliation && (
                <div className="rounded-lg bg-[#F6F7F9] p-3">
                  <h3 className="text-sm font-bold">Conciliación</h3>
                  <Facts
                    rows={[
                      ['Contado', formatMxn(selected.reconciliation.cashCents)],
                      [
                        'Diferencia',
                        <Difference key="conciliada" cents={finalDifference(selected)} />,
                      ],
                      selected.reconciliation.depositCents > 0 && [
                        'Depositado',
                        `${formatMxn(selected.reconciliation.depositCents)} en ${
                          accounts.find((a) => a.id === selected.reconciliation?.depositAccountId)
                            ?.name ?? 'cuenta'
                        }`,
                      ],
                      ['Concilió', selected.reconciliation.reconciledBy],
                      Boolean(selected.reconciliation.note) && [
                        'Nota',
                        selected.reconciliation.note,
                      ],
                    ]}
                  />
                </div>
              )}
              {selected.movements.length + selected.postCloseAdjustments.length > 0 && (
                <div>
                  <h3 className="text-sm font-bold">Movimientos</h3>
                  <Facts
                    rows={[
                      ...selected.movements.map(
                        (m) =>
                          [
                            `${CASH_MOVEMENT_LABELS[m.type]}: ${m.reason}`,
                            formatMxn(m.type === 'ingreso' ? m.amountCents : -m.amountCents),
                          ] as const,
                      ),
                      ...selected.postCloseAdjustments.map(
                        (a) => [`Ajuste: ${a.reason}`, formatMxn(a.deltaCents)] as const,
                      ),
                    ]}
                  />
                </div>
              )}
              <div className="space-y-2">
                {selected.status === 'abierta' && canOperate && (
                  <>
                    <button
                      type="button"
                      onClick={() => setDialog('close')}
                      className={`${BUTTON.primary} w-full`}
                    >
                      Contar y cerrar caja
                    </button>
                    <button
                      type="button"
                      onClick={() => setDialog('movement')}
                      className={`${BUTTON.plain} w-full`}
                    >
                      Nuevo movimiento
                    </button>
                  </>
                )}
                {selected.status === 'cerrada' && isAdmin && !selected.reconciliation && (
                  <>
                    <button
                      type="button"
                      onClick={() => setDialog('reconcile')}
                      className={`${BUTTON.dark} w-full`}
                    >
                      Conciliar corte
                    </button>
                    <button
                      type="button"
                      onClick={() => setDialog('adjust')}
                      className={`${BUTTON.plain} w-full`}
                    >
                      Registrar ajuste
                    </button>
                  </>
                )}
                {selected.reconciliation && isAdmin && (
                  <UndoButton
                    onUndo={async () => {
                      await suiteApi.undoReconcileSession(branchId, selected.id);
                      await onDone('Conciliación deshecha.');
                    }}
                  />
                )}
              </div>
            </>
          )
        }
      >
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(s) => s.id}
          rowLabel={(s) => `${s.registerName}, ${spanOf(s)}`}
          selected={selectedId}
          onSelect={setSelectedId}
          loading={loading}
          empty={
            reconciling
              ? 'No hay cortes por conciliar en este periodo.'
              : 'No hay cajas en este periodo. Abre una para empezar a cobrar.'
          }
        />
      </MasterDetail>

      {dialog === 'open' && (
        <OpenCashDialog
          branchId={branchId}
          registers={cash?.registers ?? []}
          openSessions={openSessions}
          onClose={close}
          onDone={onDone}
        />
      )}
      {dialog === 'movement' && selected && (
        <MovementDialog
          branchId={branchId}
          openSessions={openSessions}
          sessionId={selected.id}
          accounts={accounts}
          categories={categories}
          onClose={close}
          onDone={onDone}
        />
      )}
      {dialog === 'close' && selected && (
        <CloseCashDialog branchId={branchId} session={selected} onClose={close} onDone={onDone} />
      )}
      {dialog === 'adjust' && selected && (
        <AdjustCashDialog branchId={branchId} session={selected} onClose={close} onDone={onDone} />
      )}
      {dialog === 'reconcile' && selected && (
        <ReconcileCashDialog
          branchId={branchId}
          session={selected}
          accounts={accounts}
          onClose={close}
          onDone={onDone}
        />
      )}
    </>
  );
}

function UndoButton({ onUndo }: { onUndo: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          if (!window.confirm('¿Deshacer la conciliación? También se quita su depósito.')) return;
          setBusy(true);
          setError(null);
          try {
            await onUndo();
          } catch (err) {
            setError(err instanceof Error ? err.message : 'No se pudo deshacer.');
          } finally {
            setBusy(false);
          }
        }}
        className={`${BUTTON.plain} w-full`}
      >
        Deshacer conciliación
      </button>
      {error && (
        <p role="alert" className="text-sm text-[#9B1C1C]">
          {error}
        </p>
      )}
    </>
  );
}
