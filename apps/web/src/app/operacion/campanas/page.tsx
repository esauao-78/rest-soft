'use client';

import { CampaignsPanel } from '@/components/campaigns/CampaignsPanel';
import { Notice, SuiteShell } from '@/components/suite/kit';
import { useBranchSession } from '@/components/suite/hooks';

export default function CampanasPage() {
  const { branchId, label, error } = useBranchSession();
  return (
    <SuiteShell title="Campañas y ventas" label={label}>
      {error && <Notice kind="error">{error}</Notice>}
      {branchId && <CampaignsPanel branchId={branchId} />}
    </SuiteShell>
  );
}
