export type HrIncidentKind =
  | 'salida_olvidada_revision'
  | 'retardo_revision'
  | 'justificante'
  | 'incapacidad_imss'
  | 'permiso_con_goce'
  | 'permiso_sin_goce'
  | 'horas_extra'
  | 'falta_confirmada';

export type HrApprovalStatus = 'pendiente' | 'aprobado' | 'rechazado' | 'cancelado';

export interface HrAttendancePolicy {
  organizationId: string;
  branchId: string;
  lateToleranceMinutes: number;
  /** Nunca aplicar descuentos automáticos por alertas ni convertir salida olvidada en falta */
  autoDeductOnAlert: false;
  missedCheckoutOpensReviewOnly: true;
  effectiveFrom: string;
  updatedBy: string;
  updatedAt: string;
}

export interface HrIncidentRecord {
  id: string;
  organizationId: string;
  branchId: string;
  employmentId: string;
  employeeCode: string;
  employeeName: string;
  kind: HrIncidentKind;
  date: string;
  hoursOrUnits: number;
  notes: string;
  attachmentRef: string | null;
  status: HrApprovalStatus;
  requestedByUserId: string;
  requestedByName: string;
  approvedByUserId: string | null;
  approvedByName: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface HrVacationBalance {
  employmentId: string;
  employeeCode: string;
  employeeName: string;
  accruedDays: number;
  usedDays: number;
  reservedDays: number;
  availableDays: number;
  updatedAt: string;
}

export interface HrLeaveRequest {
  id: string;
  organizationId: string;
  branchId: string;
  employmentId: string;
  employeeCode: string;
  employeeName: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  daysCount: number;
  reason: string;
  status: HrApprovalStatus;
  /** Bandera para garantizar que una cancelación reponga el saldo exactamente UNA vez */
  balanceRestored: boolean;
  requestedByUserId: string;
  requestedByName: string;
  approvedByUserId: string | null;
  approvedByName: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface HrIncidentsOverviewResponse {
  requestId: string;
  branchId: string;
  branchName: string;
  policy: HrAttendancePolicy;
  incidents: HrIncidentRecord[];
  vacationBalances: HrVacationBalance[];
  leaveRequests: HrLeaveRequest[];
}
