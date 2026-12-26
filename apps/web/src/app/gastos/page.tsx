'use client';

import { useState } from 'react';
import Link from 'next/link';
import { suiteApi } from '@/lib/suite-api';
import { useBranchSession, useResource, useUrlTab } from '@/components/suite/hooks';
import { HEADER_LINK, Notice, SuiteShell, Tabs } from '@/components/suite/kit';
import { ExpensesTab } from '@/components/expenses/ExpensesTab';
import { CategoriesTab } from '@/components/expenses/CategoriesTab';

const TABS = [
  ['historial', 'Historial de gastos'],
  ['categorias', 'Categorías de gastos'],
] as const;

export default function GastosPage() {
  const { branchId, label, error: sessionError } = useBranchSession();
  const [tab, setTab] = useUrlTab(
    TABS.map(([key]) => key),
    'historial',
  );
  const [notice, setNotice] = useState<string | null>(null);
  const expenses = useResource(branchId, () => suiteApi.expenses(branchId!));
  const error = sessionError ?? expenses.error;
  const onDone = async (message: string) => {
    setNotice(message);
    await expenses.reload();
    // Contabilidad se pone al día con lo capturado; si falla, lo reintenta al abrir Finanzas
    if (branchId) void suiteApi.syncAccounting(branchId).catch(() => undefined);
  };
  return (
    <SuiteShell
      title="Gastos"
      label={label}
      actions={
        <Link href="/administracion/finanzas" className={HEADER_LINK}>
          Finanzas
        </Link>
      }
    >
      <Tabs label="Secciones de gastos" tabs={TABS} value={tab} onChange={setTab} />
      {error && <Notice kind="error">{error}</Notice>}
      {notice && (
        <Notice kind="ok" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}
      {branchId && tab === 'historial' && (
        <ExpensesTab
          branchId={branchId}
          data={expenses.data}
          loading={expenses.loading}
          onDone={onDone}
        />
      )}
      {branchId && tab === 'categorias' && expenses.data && (
        <CategoriesTab
          branchId={branchId}
          categories={expenses.data.categories}
          onDone={onDone}
        />
      )}
    </SuiteShell>
  );
}
