'use client';

import { useState } from 'react';
import { CfdiVaultPanel } from '@/components/fiscal/CfdiVaultPanel';
import { GlobalTab } from '@/components/invoicing/GlobalTab';
import { InvoicesTab } from '@/components/invoicing/InvoicesTab';
import { SettingsTab } from '@/components/invoicing/SettingsTab';
import { useBranchSession, useResource, useUrlTab } from '@/components/suite/hooks';
import { Notice, SuiteShell, Tabs } from '@/components/suite/kit';
import { invoicingApi } from '@/lib/invoicing-api';

const TABS = [
  ['facturas', 'Facturas'],
  ['global', 'Factura global'],
  ['recibidas', 'XML recibidos'],
  ['configuracion', 'Configuración'],
] as const;

export default function FacturacionPage() {
  const { session, branchId, label, error: sessionError } = useBranchSession();
  const [wanted, setTab] = useUrlTab(
    TABS.map(([key]) => key),
    'facturas',
  );
  const [notice, setNotice] = useState<string | null>(null);
  const overview = useResource(branchId, () => invoicingApi.overview(branchId!));
  const data = overview.data;
  const tabs = data?.canManage ? TABS : TABS.slice(0, 1);
  const tab = data?.canManage ? wanted : 'facturas';
  const error = sessionError ?? overview.error;
  const ready = data?.missing.length === 0;
  const onDone = async (message: string) => {
    setNotice(message);
    await overview.reload();
  };

  return (
    <SuiteShell title="Facturación" label={label}>
      <Tabs label="Secciones de facturación" tabs={tabs} value={tab} onChange={setTab} />
      {error && <Notice kind="error">{error}</Notice>}
      {notice && (
        <Notice kind="ok" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}
      {data?.mode === 'test' && (
        <Notice kind="warn">Modo de prueba: estas facturas no valen ante el SAT.</Notice>
      )}
      {data && !ready && tab !== 'recibidas' && (
        <Notice kind="warn">
          <p className="font-bold">Para facturar falta:</p>
          <ul className="mt-1 list-disc pl-5">
            {data.missing.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </Notice>
      )}
      {!data && !error && <p className="p-6 text-center text-sm text-[#48606A]">Cargando…</p>}
      {branchId && data && tab === 'facturas' && (
        <InvoicesTab branchId={branchId} data={data} loading={overview.loading} onDone={onDone} />
      )}
      {branchId && ready && tab === 'global' && <GlobalTab branchId={branchId} onDone={onDone} />}
      {branchId && data && tab === 'recibidas' && <CfdiVaultPanel branchId={branchId} />}
      {branchId && data && session && tab === 'configuracion' && (
        <SettingsTab
          key={branchId}
          branchId={branchId}
          data={data}
          canUploadCertificate={session.role === 'owner' || session.role === 'manager'}
          manyBranches={session.allowedBranches.length > 1}
          onDone={onDone}
        />
      )}
    </SuiteShell>
  );
}
