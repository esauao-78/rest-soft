'use client';

import { Notice, SuiteShell } from '@/components/suite/kit';
import { useBranchSession } from '@/components/suite/hooks';
import { TasksPanel } from '@/components/tasks/TasksPanel';

export default function TareasPage() {
  const { branchId, label, error } = useBranchSession();
  return (
    <SuiteShell title="Tareas del equipo" label={label}>
      {error && <Notice kind="error">{error}</Notice>}
      {branchId && <TasksPanel branchId={branchId} />}
    </SuiteShell>
  );
}
