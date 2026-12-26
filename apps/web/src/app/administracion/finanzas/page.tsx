'use client';

import { useState } from 'react';
import Link from 'next/link';
import { suiteApi } from '@/lib/suite-api';
import { useBranchSession, useResource, useUrlTab } from '@/components/suite/hooks';
import { HEADER_LINK, Notice, SuiteShell, Tabs } from '@/components/suite/kit';
import { AccountingMatchTab } from '@/components/finance/AccountingMatchTab';
import { AccountsTab } from '@/components/finance/AccountsTab';
import { CashFlowTab } from '@/components/finance/CashFlowTab';
import { OtherTransactionsTab } from '@/components/finance/OtherTransactionsTab';
import { ReceivablesTab } from '@/components/finance/ReceivablesTab';
import { ReconciliationsTab } from '@/components/finance/ReconciliationsTab';
import { ReportsTab } from '@/components/finance/ReportsTab';
import { StatementTab } from '@/components/finance/StatementTab';

const TABS = [
  ['cobrar', 'Cuentas a cobrar'],
  ['resultados', 'Estado de resultados'],
  ['cuentas', 'Cuentas bancarias'],
  ['flujo', 'Flujo de caja'],
  ['conciliacion', 'Conciliación bancaria'],
  ['otras', 'Otras transacciones'],
  ['reportes', 'Reportes'],
  ['cuadre', 'Cuadre contable'],
] as const;

export default function FinanzasPage() {
  const { branchId, label, error } = useBranchSession();
  const [tab, setTab] = useUrlTab(
    TABS.map(([key]) => key),
    'resultados',
  );
  const [notice, setNotice] = useState<string | null>(null);
  const sync = useResource(branchId, () => suiteApi.syncAccounting(branchId!));
  const props = {
    branchId: branchId ?? '',
    onDone: async (message: string) => {
      setNotice(message);
      void sync.reload();
    },
  };
  return (
    <SuiteShell
      title="Finanzas"
      label={label}
      actions={
        <Link href="/gastos" className={HEADER_LINK}>
          Gastos
        </Link>
      }
    >
      <Tabs
        label="Secciones de finanzas"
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
      {sync.data?.available && !sync.data.matched && tab !== 'cuadre' && (
        <Notice kind="warn">
          Hay algo que no cuadra con Contabilidad.{' '}
          <button type="button" onClick={() => setTab('cuadre')} className="font-bold underline">
            Ver qué es
          </button>
        </Notice>
      )}
      {branchId && (
        <>
          {tab === 'cobrar' && <ReceivablesTab {...props} />}
          {tab === 'resultados' && <StatementTab {...props} />}
          {tab === 'cuentas' && <AccountsTab {...props} />}
          {tab === 'flujo' && <CashFlowTab {...props} />}
          {tab === 'conciliacion' && <ReconciliationsTab {...props} />}
          {tab === 'otras' && <OtherTransactionsTab {...props} />}
          {tab === 'reportes' && <ReportsTab {...props} />}
          {tab === 'cuadre' && (
            <AccountingMatchTab
              result={sync.data}
              loading={sync.loading}
              error={sync.error}
              onSync={() => void sync.reload()}
            />
          )}
        </>
      )}
    </SuiteShell>
  );
}
