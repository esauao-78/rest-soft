export type CleaningTaskType =
  | 'apertura'
  | 'servicio'
  | 'cambio_turno'
  | 'cierre'
  | 'profunda'
  | 'frecuencia'
  | 'post_evento'
  | 'mesa_liberada';

export type CleaningTaskStatus =
  | 'pendiente'
  | 'en_curso'
  | 'por_verificar'
  | 'aprobada'
  | 'devuelta'
  | 'no_realizada';

export interface CleaningTemplate {
  id: string;
  organizationId: string;
  branchId: string;
  name: string;
  areaName: string;
  taskType: CleaningTaskType;
  /** Intervalo en minutos (ej. 120 = cada 2 horas) o null si es única por turno */
  intervalMinutes: number | null;
  shiftStartTime: string; // HH:mm
  shiftEndTime: string; // HH:mm (excluyente)
  estimatedDurationMinutes: number;
  toleranceMinutes: number;
  requiresVerification: boolean;
  requiresPhotoEvidence: boolean;
  checklistSteps: string[];
  qrCodeToken: string;
  active: boolean;
  createdAt: string;
}

export interface CleaningTask {
  id: string;
  organizationId: string;
  branchId: string;
  templateId: string;
  templateName: string;
  areaName: string;
  taskType: CleaningTaskType;
  scheduledDate: string; // YYYY-MM-DD
  scheduledTime: string; // HH:mm
  dueAt: string; // ISO
  assignedUserId: string | null;
  assignedUserName: string | null;
  substituteUserId: string | null;
  substituteUserName: string | null;
  uncovered: boolean;
  status: CleaningTaskStatus;
  delayed: boolean;
  tableId?: string | null;
  tableNumber?: number | null;
  startedAt: string | null;
  completedAt: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  evidenceNote: string | null;
  evidencePhotoUrl: string | null;
  linkedMaintenanceOrderId: string | null;
  /** Clave idempotente para no duplicar tareas al re-ejecutar el programador */
  scheduleKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface CleaningBranchSettings {
  branchId: string;
  autoCleanOnTableFree: boolean;
  tableCleanToleranceMinutes: number;
  updatedAt: string;
}

export interface CleaningComplianceReport {
  totalTasks: number;
  approved: number;
  pending: number;
  inProgress: number;
  awaitingVerification: number;
  rejected: number;
  delayed: number;
  uncovered: number;
  compliancePct: number;
  byArea: Array<{
    areaName: string;
    total: number;
    approved: number;
    delayed: number;
  }>;
}
