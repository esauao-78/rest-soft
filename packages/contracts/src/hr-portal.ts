export type PortalDeviceKind = 'personal_mobile' | 'shared_tablet' | 'web_browser';

export type PortalSessionStatus = 'active' | 'revoked';

export interface HrPortalSession {
  id: string;
  token: string;
  organizationId: string;
  branchId: string;
  employmentId: string;
  personId: string;
  employeeCode: string;
  deviceId: string;
  deviceName: string;
  deviceKind: PortalDeviceKind;
  status: PortalSessionStatus;
  elevatedUntil: string | null;
  createdAt: string;
  lastActivityAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
}

export interface HrPortalStepUpChallenge {
  id: string;
  sessionId: string;
  organizationId: string;
  employmentId: string;
  channel: 'email' | 'sms';
  maskedDestination: string;
  codeHash: string;
  /** Solo presente en modo sandbox/pruebas para facilitar QA sin proveedor SMS/SMTP */
  sandboxCodePreview?: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: string;
  verifiedAt: string | null;
  createdAt: string;
}

export interface HrPortalAnnouncement {
  id: string;
  organizationId: string;
  branchId: string | null;
  title: string;
  body: string;
  priority: 'normal' | 'importante';
  publishedBy: string;
  publishedAt: string;
  readByEmploymentIds: string[];
}

export interface HrPortalObjective {
  id: string;
  organizationId: string;
  branchId: string;
  employmentId: string;
  title: string;
  targetLabel: string;
  progressPercent: number;
  dueDate: string;
  status: 'en_curso' | 'cumplido' | 'vencido';
  createdBy: string;
  updatedAt: string;
}

export interface HrPortalCourseAssignment {
  id: string;
  organizationId: string;
  branchId: string;
  employmentId: string;
  title: string;
  category: string;
  durationMinutes: number;
  status: 'pendiente' | 'en_progreso' | 'completado';
  completedAt: string | null;
  certificateNote: string | null;
  assignedBy: string;
  createdAt: string;
}

export interface HrPortalCorrectionRequest {
  id: string;
  organizationId: string;
  branchId: string;
  employmentId: string;
  employeeCode: string;
  employeeName: string;
  attendanceEventId: string | null;
  workDate: string;
  requestedTime: string;
  kind: 'entrada' | 'salida' | 'inicio_descanso' | 'fin_descanso';
  reason: string;
  status: 'pendiente' | 'aprobada' | 'rechazada';
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
}

export interface HrPortalDocumentDelivery {
  id: string;
  organizationId: string;
  branchId: string;
  employmentId: string;
  personId: string;
  employeeCode: string;
  employeeName: string;
  deliveryToken: string;
  reason: string;
  allowedReceiptIds: string[];
  allowedDocumentIds: string[];
  status: 'activo' | 'entregado' | 'expirado' | 'revocado';
  authorizedBy: string;
  expiresAt: string;
  downloadedCount: number;
  lastDownloadedAt: string | null;
  createdAt: string;
}

export interface PortalReceiptSummary {
  id: string;
  periodId: string;
  periodLabel: string;
  payDate: string;
  netPayCents: number;
  grossPayCents: number;
  deductionsCents: number;
  status: string;
  cfdiUuid: string | null;
}

export interface PortalSensitiveProfile {
  fullName: string;
  email: string;
  phone: string;
  rfcMasked: string;
  curpMasked: string;
  nssMasked: string;
  bankName: string;
  bankClabeMasked: string;
  hasBankClabe: boolean;
  hasRfc: boolean;
  elevatedUntil: string;
}

export interface PortalDashboardResponse {
  session: {
    id: string;
    organizationId: string;
    organizationName: string;
    branchId: string;
    branchName: string;
    employmentId: string;
    employeeCode: string;
    fullName: string;
    position: string;
    department: string;
    deviceId: string;
    deviceName: string;
    deviceKind: PortalDeviceKind;
    isSharedTablet: boolean;
    stepUpActive: boolean;
    elevatedUntil: string | null;
  };
  schedules: Array<{
    id: string;
    workDate: string;
    startTime: string;
    endTime: string;
    durationMinutes: number;
    crossesMidnight: boolean;
    roleName: string;
    status: string;
  }>;
  shiftSwaps: Array<{
    id: string;
    shiftAssignmentId: string;
    targetEmploymentId: string;
    reason: string;
    status: string;
    createdAt: string;
  }>;
  attendanceEvents: Array<{
    id: string;
    kind: string;
    capturedAtLocal: string;
    capturedAtUtc: string;
    method: string;
    reviewStatus: string;
  }>;
  incidents: Array<{
    id: string;
    kind: string;
    workDate: string;
    minutes: number;
    status: string;
    reason: string;
  }>;
  vacationBalance: {
    year: number;
    entitledDays: number;
    takenDays: number;
    pendingDays: number;
    availableDays: number;
  } | null;
  leaveRequests: Array<{
    id: string;
    kind: string;
    startDate: string;
    endDate: string;
    daysCount: number;
    status: string;
    reason: string;
  }>;
  corrections: HrPortalCorrectionRequest[];
  tips: Array<{
    poolId: string;
    periodLabel: string;
    amountCents: number;
    status: string;
    createdAt: string;
  }>;
  objectives: HrPortalObjective[];
  announcements: Array<HrPortalAnnouncement & { isRead: boolean }>;
  courses: HrPortalCourseAssignment[];
  documents: Array<{
    id: string;
    kind: string;
    title: string;
    fileName: string;
    uploadedAt: string;
    expiresAt: string | null;
  }>;
  receipts: PortalReceiptSummary[];
}

export interface PortalAdminOverviewResponse {
  organizationSlug: string;
  branchId: string;
  activeSessionsCount: number;
  announcements: HrPortalAnnouncement[];
  objectives: HrPortalObjective[];
  courses: HrPortalCourseAssignment[];
  corrections: HrPortalCorrectionRequest[];
  documentDeliveries: HrPortalDocumentDelivery[];
  /** Personas que esperan un código para ver sus recibos */
  pendingStepUps?: Array<{ id: string; employeeName: string; requestedAt: string }>;
}
