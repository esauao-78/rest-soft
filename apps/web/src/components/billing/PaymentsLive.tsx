'use client';

import Link from 'next/link';
import { HEADER_LINK, SuiteShell } from '@/components/suite/kit';
import { StorePaymentsCard } from './StorePaymentsCard';

/** Cobros en línea cuando el servidor trabaja con dinero real: solo lo que ya funciona */
export function PaymentsLive({ label, isOwner }: { label: string; isOwner: boolean }) {
  return (
    <SuiteShell
      title="Cobros en línea"
      label={label}
      actions={
        <Link href="/administracion/facturacion" className={HEADER_LINK}>
          Facturación
        </Link>
      }
    >
      <StorePaymentsCard isOwner={isOwner} />
    </SuiteShell>
  );
}
