'use client';

import { useState } from 'react';
import Link from 'next/link';
import { suiteApi } from '@/lib/suite-api';
import { useBranchSession, useResource, useUrlTab } from '@/components/suite/hooks';
import { HEADER_LINK, Notice, SuiteShell, Tabs } from '@/components/suite/kit';
import { PurchasesTab } from '@/components/suppliers/PurchasesTab';
import { SupplierAccountsTab } from '@/components/suppliers/SupplierAccountsTab';
import { SuppliersTab } from '@/components/suppliers/SuppliersTab';

const TABS = [
  ['listado', 'Listado'],
  ['cuentas', 'Cuentas corrientes'],
  ['compras', 'Compras y devoluciones'],
] as const;

export default function ProveedoresPage() {
  const { branchId, label, error: sessionError } = useBranchSession();
  const [tab, setTab] = useUrlTab(
    TABS.map(([key]) => key),
    'listado',
  );
  const [accountOf, setAccountOf] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const suppliers = useResource(branchId, () => suiteApi.suppliers(branchId!));
  const error = sessionError ?? suppliers.error;
  const onDone = async (message: string) => {
    setNotice(message);
    await suppliers.reload();
    if (branchId) void suiteApi.syncAccounting(branchId).catch(() => undefined);
  };
  return (
    <SuiteShell
      title="Proveedores"
      label={label}
      actions={
        <Link href="/administracion/inventario" className={HEADER_LINK}>
          Inventario
        </Link>
      }
    >
      <Tabs label="Secciones de proveedores" tabs={TABS} value={tab} onChange={setTab} />
      {error && <Notice kind="error">{error}</Notice>}
      {notice && (
        <Notice kind="ok" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}
      {branchId && tab === 'listado' && (
        <SuppliersTab
          branchId={branchId}
          suppliers={suppliers.data?.suppliers ?? []}
          loading={suppliers.loading}
          onDone={onDone}
          onOpenAccount={(supplierId) => {
            setAccountOf(supplierId);
            setTab('cuentas');
          }}
        />
      )}
      {branchId && tab === 'cuentas' && (
        <SupplierAccountsTab
          branchId={branchId}
          data={suppliers.data}
          loading={suppliers.loading}
          supplierId={accountOf}
          onSupplier={setAccountOf}
          onDone={onDone}
        />
      )}
      {branchId && tab === 'compras' && (
        <PurchasesTab
          branchId={branchId}
          suppliers={suppliers.data?.suppliers ?? []}
          onDone={onDone}
        />
      )}
    </SuiteShell>
  );
}
