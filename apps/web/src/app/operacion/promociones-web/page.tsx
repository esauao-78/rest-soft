'use client';

import { PromosPanel } from '@/components/promos/PromosPanel';
import { Notice, SuiteShell } from '@/components/suite/kit';
import { useBranchSession } from '@/components/suite/hooks';

export default function PromocionesWebPage() {
  const { branchId, label, session, error } = useBranchSession();
  return (
    <SuiteShell title="Páginas de promociones" label={label}>
      {error && <Notice kind="error">{error}</Notice>}
      {branchId && session && (
        <PromosPanel branchId={branchId} businessName={session.organization.name} />
      )}
    </SuiteShell>
  );
}
