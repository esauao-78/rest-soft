export type HrShiftKind = 'fijo' | 'rotativo' | 'nocturno' | 'partido';

export type HrScheduleStatus = 'borrador' | 'publicado';

export type HrSwapRequestStatus = 'pendiente' | 'aprobado' | 'rechazado';

export interface HrShiftAssignment {
  id: string;
  organizationId: string;
  branchId: string;
  scheduleId: string;
  employmentId: string;
  employeeCode: string;
  employeeName: string;
  position: string;
  zone: string;
  /** Fecha de inicio del turno (YYYY-MM-DD) */
  date: string;
  shiftKind: HrShiftKind;
  /** Hora inicio HH:mm (ej. 22:00) */
  startTime: string;
  /** Hora fin HH:mm (ej. 06:00 si cruza medianoche) */
  endTime: string;
  /** Pausa no remunerada en minutos (0 si no hay pausa) */
  breakMinutes: number;
  /** Si el turno cruza medianoche (ej. 22:00–06:00) */
  crossesMidnight: boolean;
  /** Minutos efectivos calculados del turno */
  durationMinutes: number;
  notes?: string;
}

export interface HrWorkSchedule {
  id: string;
  organizationId: string;
  branchId: string;
  /** Lunes de la semana (YYYY-MM-DD) */
  weekStartDate: string;
  label: string;
  status: HrScheduleStatus;
  minCoveragePerShift: number;
  publishedBy: string | null;
  publishedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrShiftSwapRequest {
  id: string;
  organizationId: string;
  branchId: string;
  scheduleId: string;
  assignmentId: string;
  fromEmploymentId: string;
  fromEmployeeName: string;
  toEmploymentId: string;
  toEmployeeName: string;
  reason: string;
  status: HrSwapRequestStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface HrCoverageProposal {
  branchId: string;
  weekStartDate: string;
  sourceNote: string;
  recommendedStaffPerDay: Array<{
    date: string;
    expectedOrders: number;
    recommendedStaff: number;
  }>;
}

export interface HrSchedulesOverviewResponse {
  requestId: string;
  branchId: string;
  branchName: string;
  schedules: HrWorkSchedule[];
  assignments: HrShiftAssignment[];
  swapRequests: HrShiftSwapRequest[];
  aiCoverageProposal: HrCoverageProposal;
}

/**
 * Calcula duración exacta en minutos de un turno HH:mm -> HH:mm.
 * Soporta turnos nocturnos que cruzan medianoche (ej. 22:00 -> 06:00 = 480 min = 8 h).
 */
export function computeShiftDurationMinutes(
  startTime: string,
  endTime: string,
  breakMinutes = 0,
): { durationMinutes: number; crossesMidnight: boolean } {
  const [sh, sm] = startTime.split(':').map((n) => Number.parseInt(n, 10));
  const [eh, em] = endTime.split(':').map((n) => Number.parseInt(n, 10));
  if (
    !Number.isFinite(sh) ||
    !Number.isFinite(sm) ||
    !Number.isFinite(eh) ||
    !Number.isFinite(em)
  ) {
    return { durationMinutes: 0, crossesMidnight: false };
  }
  const startTotal = sh! * 60 + sm!;
  let endTotal = eh! * 60 + em!;
  let crossesMidnight = false;
  if (endTotal <= startTotal) {
    endTotal += 24 * 60;
    crossesMidnight = true;
  }
  const raw = Math.max(0, endTotal - startTotal);
  const net = Math.max(0, raw - Math.max(0, Math.round(breakMinutes || 0)));
  return { durationMinutes: net, crossesMidnight };
}

/** Convierte un turno (date + startTime + endTime) en intervalo UTC aproximado [startMs, endMs] para detectar traslapes entre sucursales */
export function shiftToIntervalMs(
  date: string,
  startTime: string,
  endTime: string,
): { startMs: number; endMs: number } {
  const startMs = Date.parse(`${date}T${startTime}:00.000Z`);
  let endMs = Date.parse(`${date}T${endTime}:00.000Z`);
  if (endMs <= startMs) {
    endMs += 24 * 3_600_000;
  }
  return { startMs, endMs };
}
