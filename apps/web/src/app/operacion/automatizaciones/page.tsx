'use client';

import { AutomationsPanel } from '@/components/automations/AutomationsPanel';
import { Notice, SuiteShell } from '@/components/suite/kit';
import { useBranchSession } from '@/components/suite/hooks';

export default function AutomatizacionesPage() {
  const { branchId, label, error } = useBranchSession();
  return (
    <SuiteShell title="Automatizaciones" label={label}>
      {error && <Notice kind="error">{error}</Notice>}
      {branchId && <AutomationsPanel branchId={branchId} />}
    </SuiteShell>
  );
}
