export type AttendanceEventKind =
  | 'entrada'
  | 'inicio_descanso'
  | 'fin_descanso'
  | 'salida';

export type AttendanceWorkState = 'fuera_de_turno' | 'trabajando' | 'descanso';

export type AttendanceAuthMethod =
  | 'pin_kiosk'
  | 'dynamic_qr'
  | 'badge_qr_pin'
  | 'offline_queue'
  | 'manual_supervised';

export const ATTENDANCE_EVENT_LABELS: Record<AttendanceEventKind, string> = {
  entrada: 'Entrada',
  inicio_descanso: 'Inicio de descanso',
  fin_descanso: 'Fin de descanso',
  salida: 'Salida',
};

export interface HrKioskDevice {
  id: string;
  organizationId: string;
  branchId: string;
  name: string;
  /** Token único del dispositivo autorizado (nunca es cuenta Clerk) */
  deviceToken: string;
  active: boolean;
  offlineAllowed: boolean;
  offlineExpiresAt: string | null;
  geoRequired: boolean;
  geoMaxAccuracyMeters: number;
  failedAttempts: number;
  lockedUntil: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrEmployeeCredential {
  id: string;
  organizationId: string;
  employmentId: string;
  employeeCode: string;
  /** Hash scrypt con sal (nunca texto plano, nunca expuesto al cliente) */
  hasPin: boolean;
  badgeQrToken: string;
  badgeRevoked: boolean;
  failedAttempts: number;
  lockedUntil: string | null;
  updatedAt: string;
}

export interface HrQrChallenge {
  id: string;
  organizationId: string;
  branchId: string;
  deviceId: string;
  challengeCode: string;
  issuedAt: string;
  expiresAt: string;
  /** Empleados que ya usaron este reto (impide reutilización por el mismo empleado sin bloquear a otros) */
  usedByEmploymentIds: string[];
}

export interface HrAttendanceEvent {
  id: string;
  organizationId: string;
  branchId: string;
  employmentId: string;
  employeeCode: string;
  employeeName: string;
  deviceId: string | null;
  kind: AttendanceEventKind;
  authMethod: AttendanceAuthMethod;
  /** Identificador único del cliente para deduplicación / cola offline */
  clientEventId: string;
  /** Hora oficial del servidor en UTC */
  serverTimestampUtc: string;
  /** Hora local de la sucursal (ej. America/Mazatlan) */
  branchLocalTime: string;
  /** Si vino de cola offline: hora reportada por el equipo y recepción posterior */
  offlineCapturedAt: string | null;
  offlineSequence: number | null;
  /** Señala posible alteración de reloj o conflicto para revisión supervisada */
  flaggedForReview: boolean;
  flagReason: string | null;
  geoLat: number | null;
  geoLng: number | null;
  geoAccuracyMeters: number | null;
  overtimeAuthorized: boolean;
  createdAt: string;
}

export interface HrAttendanceAdjustment {
  id: string;
  organizationId: string;
  branchId: string;
  originalEventId: string;
  employmentId: string;
  correctedTimestampUtc: string;
  reason: string;
  requestedBy: string;
  approvedBy: string;
  createdAt: string;
}

export interface EmployeeDailyAttendanceSummary {
  employmentId: string;
  employeeCode: string;
  employeeName: string;
  date: string;
  currentState: AttendanceWorkState;
  workedMinutes: number;
  breakMinutes: number;
  workedFormatted: string;
  eventCount: number;
  flaggedEventsCount: number;
  events: HrAttendanceEvent[];
}

export interface AttendanceOverviewResponse {
  requestId: string;
  branchId: string;
  branchName: string;
  date: string;
  devices: HrKioskDevice[];
  credentials: HrEmployeeCredential[];
  summaries: EmployeeDailyAttendanceSummary[];
  recentEvents: HrAttendanceEvent[];
  adjustments: HrAttendanceAdjustment[];
}
