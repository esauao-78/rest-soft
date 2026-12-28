'use client';

import { FormsPanel } from '@/components/forms/FormsPanel';
import { Notice, SuiteShell } from '@/components/suite/kit';
import { useBranchSession } from '@/components/suite/hooks';

export default function FormulariosPage() {
  const { branchId, label, session, error } = useBranchSession();
  return (
    <SuiteShell title="Formularios y encuestas" label={label}>
      {error && <Notice kind="error">{error}</Notice>}
      {branchId && session && (
        <FormsPanel branchId={branchId} businessName={session.organization.name} />
      )}
    </SuiteShell>
  );
}
