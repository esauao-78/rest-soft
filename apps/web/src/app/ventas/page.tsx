'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Lock, Wallet } from 'lucide-react';
import { sessionHasAction } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { suiteApi } from '@/lib/suite-api';
import { newPeriod, periodRange } from '@/lib/suite';
import { useBranchSession, useResource, useUrlTab } from '@/components/suite/hooks';
import { HEADER_LINK, Notice, SuiteShell, Tabs } from '@/components/suite/kit';
import { DiscountsTab, MovementsTab, SalesTab, TipsTab } from '@/components/sales/SalesTabs';
import { CashSessionsTab } from '@/components/sales/CashSessionsTab';
import { MovementDialog, OpenCashDialog } from '@/components/cash/CashDialogs';

const TABS = [
  ['historial', 'Historial de ventas'],
  ['movimientos', 'Movimientos de caja'],
  ['arqueos', 'Arqueos de caja'],
  ['propinas', 'Propinas'],
  ['descuentos', 'Descuentos'],
] as const;
type Tab = (typeof TABS)[number][0];

export default function VentasPage() {
  const { session, branchId, label, error: sessionError } = useBranchSession();
  const [tab, setTab] = useUrlTab<Tab>(
    TABS.map(([key]) => key),
    'historial',
  );
  // Ventas y propinas se revisan por día; descuentos, por mes
  const defaultPeriod = (key: Tab) => newPeriod(key === 'descuentos' ? 'mes' : 'dia');
  const [periods, setPeriods] = useState<Partial<Record<Tab, ReturnType<typeof newPeriod>>>>({});
  const period = periods[tab] ?? defaultPeriod(tab);
  const range = periodRange(period);
  const canOperate = sessionHasAction(session, 'caja.cobrar');
  const canView = canOperate || sessionHasAction(session, 'finanzas.ver');
  const isAdmin = session?.role === 'owner' || session?.role === 'manager';

  const history = useResource(
    branchId && canView ? `${branchId}|${range.from}|${range.to}` : null,
    () => suiteApi.salesHistory(branchId!, range.from, range.to),
  );
  const cash = useResource(branchId && canView ? branchId : null, () =>
    apiClient.getCashState(branchId!),
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'open' | 'movement' | null>(null);
  const onDone = async (message: string) => {
    setNotice(message);
    await Promise.all([history.reload(), cash.reload()]);
  };

  const openSessions = cash.data?.openSessions ?? [];
  const error = sessionError ?? history.error ?? cash.error;
  const shared = {
    data: history.data,
    loading: history.loading,
    period,
    onPeriod: (next: typeof period) => setPeriods((prev) => ({ ...prev, [tab]: next })),
    onClearPeriod: () => setPeriods((prev) => ({ ...prev, [tab]: undefined })),
  };

  return (
    <SuiteShell
      title="Ventas y cajas"
      label={label}
      actions={
        <>
          {canOperate && cash.data && openSessions.length === 0 && (
            <button type="button" onClick={() => setDialog('open')} className={HEADER_LINK}>
              <Lock className="h-4 w-4" aria-hidden="true" />
              Abrir la caja
            </button>
          )}
          <Link href="/operacion/caja" className={HEADER_LINK}>
            <Wallet className="h-4 w-4" aria-hidden="true" />
            Cobrar
          </Link>
        </>
      }
    >
      <Tabs
        label="Secciones de ventas"
        tabs={TABS}
        value={tab}
        onChange={(next) => {
          setTab(next);
          setNotice(null);
        }}
      />
      {error && <Notice kind="error">{error}</Notice>}
      {notice && (
        <Notice kind="ok" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}
      {session && !canView && (
        <Notice kind="warn">
          Tu perfil no tiene acceso a ventas y cajas. Pide al dueño o gerente que active «Cobrar y
          cerrar cuentas» en Equipo y accesos.
        </Notice>
      )}
      {history.data?.hidesOpenShift && tab !== 'arqueos' && (
        <Notice kind="warn">
          Las ventas del turno abierto aparecen cuando cierres la caja, para que el conteo sea a
          ciegas.
        </Notice>
      )}
      {branchId && canView && (
        <>
          {tab === 'historial' && (
            <SalesTab {...shared} branchId={branchId} canRemove={isAdmin} onDone={onDone} />
          )}
          {tab === 'movimientos' && (
            <MovementsTab
              {...shared}
              branchId={branchId}
              canRemove={isAdmin}
              onDone={onDone}
              onNew={
                canOperate
                  ? () => {
                      if (openSessions.length) setDialog('movement');
                      else setDialog('open');
                    }
                  : null
              }
            />
          )}
          {tab === 'arqueos' && (
            <CashSessionsTab
              branchId={branchId}
              cash={cash.data}
              loading={cash.loading}
              accounts={history.data?.accounts ?? []}
              categories={history.data?.expenseCategories ?? []}
              canOperate={canOperate}
              isAdmin={isAdmin}
              onDone={onDone}
            />
          )}
          {tab === 'propinas' && <TipsTab {...shared} />}
          {tab === 'descuentos' && (
            <DiscountsTab {...shared} branchId={branchId} canEdit={isAdmin} onSaved={onDone} />
          )}
          {dialog === 'open' && (
            <OpenCashDialog
              branchId={branchId}
              registers={cash.data?.registers ?? []}
              openSessions={openSessions}
              onClose={() => setDialog(null)}
              onDone={onDone}
            />
          )}
          {dialog === 'movement' && (
            <MovementDialog
              branchId={branchId}
              openSessions={openSessions}
              accounts={history.data?.accounts ?? []}
              categories={history.data?.expenseCategories ?? []}
              onClose={() => setDialog(null)}
              onDone={onDone}
            />
          )}
        </>
      )}
    </SuiteShell>
  );
}
