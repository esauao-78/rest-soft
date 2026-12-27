'use client';

import { useState } from 'react';
import { Notice, SuiteShell, Tabs } from '@/components/suite/kit';
import { CfdiVaultPanel } from '@/components/fiscal/CfdiVaultPanel';
import { StorePaymentsCard } from './StorePaymentsCard';

const TABS = [
  ['pagos', 'Mercado Pago'],
  ['facturacion', 'Facturación'],
  ['xml', 'XML recibidos'],
] as const;

/** Pagos y facturación cuando el servidor trabaja con dinero real: solo lo que ya funciona */
export function PaymentsLive({
  branchId,
  label,
  isOwner,
}: {
  branchId: string;
  label: string;
  isOwner: boolean;
}) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('pagos');
  return (
    <SuiteShell title="Pagos y facturación" label={label}>
      <Tabs label="Pagos y facturación" tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'pagos' && <StorePaymentsCard isOwner={isOwner} />}
      {tab === 'facturacion' && (
        <section className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-5">
          <Notice kind="warn">Restia todavía no emite facturas con validez ante el SAT.</Notice>
          <h2 className="text-base font-bold">Qué falta para facturar desde aquí</h2>
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed">
            <li>Contrato con un proveedor autorizado de certificación (PAC).</li>
            <li>El certificado de sello digital (CSD) de cada restaurante.</li>
            <li>RFC, razón social, régimen y código postal fiscal.</li>
          </ul>
          <p className="text-sm text-[#48606A]">
            Mientras tanto, factura con tu sistema actual o en el portal del SAT.
          </p>
        </section>
      )}
      {tab === 'xml' && <CfdiVaultPanel branchId={branchId} />}
    </SuiteShell>
  );
}
