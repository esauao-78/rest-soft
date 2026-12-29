'use client';

import { EmailsPanel } from '@/components/email/EmailsPanel';
import { Notice, SuiteShell } from '@/components/suite/kit';
import { useBranchSession } from '@/components/suite/hooks';

export default function CorreosPage() {
  const { branchId, label, error } = useBranchSession();
  return (
    <SuiteShell title="Correos masivos" label={label}>
      {error && <Notice kind="error">{error}</Notice>}
      {branchId && <EmailsPanel branchId={branchId} />}
    </SuiteShell>
  );
}
