/**
 * Contratos de Fase 16 · Piloto escalonado Mazatlán y salida comercial
 */

export type PilotStage =
  | 'alta_asistida'
  | 'ensayo_datos'
  | 'turno_supervisado'
  | 'listo_para_activacion'
  | 'activado';

export const PILOT_STAGE_LABELS: Record<PilotStage, string> = {
  alta_asistida: '1. Alta asistida y carta',
  ensayo_datos: '2. Ensayo con datos de prueba',
  turno_supervisado: '3. Turno supervisado',
  listo_para_activacion: '4. Listo (esperando autorización)',
  activado: '5. Activado con autorización expresa',
};

export type IncidentSeverity = 'critica' | 'alta' | 'media' | 'baja';

export type IncidentStatus = 'abierta' | 'en_progreso' | 'resuelta';

export interface PilotRestaurantRecord {
  id: string;
  name: string;
  concept: string;
  city: string;
  contactName: string;
  contactPhone: string;
  branchesCount: number;
  stage: PilotStage;
  menuImported: boolean;
  staffTrained: boolean;
  contingencyReady: boolean;
  rehearsalPassed: boolean;
  activationAuthorizedBy: string | null;
  activationAuthorizedAt: string | null;
  supportOwner: string;
  updatedAt: string;
}

export interface PilotIncidentRecord {
  id: string;
  pilotRestaurantId: string;
  pilotRestaurantName: string;
  severity: IncidentSeverity;
  category: string;
  title: string;
  description: string;
  ownerName: string;
  status: IncidentStatus;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ShiftValidationStep {
  stepNumber: number;
  name: string;
  passed: boolean;
  detail: string;
}

export interface EndToEndShiftValidationResult {
  id: string;
  executedAt: string;
  executedBy: string;
  steps: ShiftValidationStep[];
  independentReconciliation: {
    openingFloatCents: number;
    grossOrderCents: number;
    discountCents: number;
    cashCollectedCents: number;
    cardCollectedCents: number;
    cashRefundedCents: number;
    cfdiStampedCents: number;
    expectedCashInDrawerCents: number;
    independentRecordCashCents: number;
    unexplainedDifferenceCents: number;
  };
  crossTenantLeaks: number;
  openCriticalIncidents: number;
  blockers: string[];
  recommendation: 'LISTO_PARA_PILOTO_SUPERVISADO' | 'BLOQUEADO_CON_PENDIENTES';
  prePublishNotice: string;
}

export interface PilotOverviewResponse {
  restaurants: PilotRestaurantRecord[];
  incidents: PilotIncidentRecord[];
  lastShiftValidation: EndToEndShiftValidationResult | null;
  legalReviewPending: boolean;
  roleManualsCount: number;
  launchGateNotice: string;
}
