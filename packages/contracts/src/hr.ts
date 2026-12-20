export type HrContractType =
  | 'indeterminado'
  | 'determinado'
  | 'prueba'
  | 'temporada'
  | 'capacitacion_inicial'
  | 'honorarios';

export type HrEmploymentStatus = 'activo' | 'baja' | 'reingreso';

export type HrDocumentKind =
  | 'ine'
  | 'contrato'
  | 'comprobante_domicilio'
  | 'constancia_fiscal'
  | 'alta_imss'
  | 'acta_nacimiento'
  | 'certificado_medico'
  | 'otro';

export const HR_CONTRACT_LABELS: Record<HrContractType, string> = {
  indeterminado: 'Tiempo indeterminado',
  determinado: 'Tiempo determinado',
  prueba: 'Periodo de prueba',
  temporada: 'Por temporada',
  capacitacion_inicial: 'Capacitación inicial',
  honorarios: 'Honorarios / Asimilados',
};

export const HR_DOCUMENT_LABELS: Record<HrDocumentKind, string> = {
  ine: 'Identificación oficial (INE/Pasaporte)',
  contrato: 'Contrato individual de trabajo',
  comprobante_domicilio: 'Comprobante de domicilio',
  constancia_fiscal: 'Constancia de Situación Fiscal',
  alta_imss: 'Aviso de alta IMSS',
  acta_nacimiento: 'Acta de nacimiento',
  certificado_medico: 'Certificado médico / Tarjeta de salud',
  otro: 'Otro documento privado',
};

export interface HrEmployer {
  id: string;
  organizationId: string;
  legalName: string;
  rfc: string;
  imssRegistryNumber: string;
  stateCode: string;
  isnRatePercent: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HrEmergencyContact {
  name: string;
  relationship: string;
  phone: string;
}

/**
 * Persona física separada de la cuenta Clerk y de la relación laboral.
 * Datos sensibles (CURP, RFC, NSS, CLABE) se guardan cifrados AES-256-GCM en servidor
 * y únicamente se exponen enmascarados en respuestas regulares.
 */
export interface HrPerson {
  id: string;
  organizationId: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  photoUrl: string | null;
  birthDate: string | null;
  emergencyContact: HrEmergencyContact | null;
  /** Vínculo opcional con membresía Clerk existente (null para empleados operativos sin Clerk) */
  membershipId: string | null;
  hasCurp: boolean;
  curpMasked: string;
  hasRfc: boolean;
  rfcMasked: string;
  hasNss: boolean;
  nssMasked: string;
  hasBankClabe: boolean;
  bankName: string;
  bankClabeMasked: string;
  retentionDays: number;
  createdAt: string;
  updatedAt: string;
}

export interface HrSalaryHistoryEntry {
  id: string;
  organizationId: string;
  employmentId: string;
  dailySalaryCents: number;
  monthlySalaryCents: number;
  sbcDailyCents: number;
  payFrequency: 'semanal' | 'quincenal' | 'mensual';
  effectiveDate: string;
  reason: string;
  authorizedBy: string;
  createdAt: string;
}

export interface HrEmployeeDocument {
  id: string;
  organizationId: string;
  branchId: string;
  employmentId: string;
  kind: HrDocumentKind;
  title: string;
  fileName: string;
  mimeType: string;
  /** URL externa opcional (Google Drive, Dropbox, OneDrive, etc.) */
  externalUrl?: string | null;
  /** Contenido base64 data URL si el archivo se subió desde la PC (máx. 4 MB) */
  fileDataUrl?: string | null;
  fileSizeBytes?: number | null;
  expiresAt: string | null;
  uploadedBy: string;
  uploadedAt: string;
}

export interface HrDocumentAccessLog {
  id: string;
  organizationId: string;
  branchId: string;
  documentId: string;
  employmentId: string;
  actorUserId: string;
  actorName: string;
  action: 'uploaded' | 'temporary_link_issued' | 'downloaded' | 'deleted';
  createdAt: string;
}

export interface HrEmployment {
  id: string;
  organizationId: string;
  branchId: string;
  employerId: string | null;
  personId: string;
  /** Código de empleado único por empresa (puede repetirse entre distintas empresas) */
  employeeCode: string;
  department: string;
  position: string;
  contractType: HrContractType;
  hireDate: string;
  status: HrEmploymentStatus;
  terminationDate: string | null;
  terminationReason: string | null;
  rehireCount: number;
  dailySalaryCents: number;
  monthlySalaryCents: number;
  payFrequency: 'semanal' | 'quincenal' | 'mensual';
  /** Sucursales adicionales asignadas por vigencia (opcional) */
  assignedBranchIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface HrEmployeeView {
  employment: HrEmployment;
  person: HrPerson;
  employerName: string | null;
  branchName: string;
  salaryHistory: HrSalaryHistoryEntry[];
  documents: HrEmployeeDocument[];
}

export interface HrKpiMetric {
  key: string;
  label: string;
  valueDisplay: string;
  formula: string;
  periodLabel: string;
  coverageNote: string;
}

export interface HrDashboardKpis {
  activeStaffCount: number;
  presentTodayCount: number;
  lateTodayCount: number;
  incompleteRecordsCount: number;
  activeVacationsCount: number;
  turnoverRatePercent: number;
  estimatedMonthlyLaborCostCents: number;
  salesPerWorkedHourCents: number;
  periodLabel: string;
  branchScopeLabel: string;
  metrics: HrKpiMetric[];
}

export interface HrOverviewResponse {
  requestId: string;
  branchId: string;
  branchName: string;
  kpis: HrDashboardKpis;
  employers: HrEmployer[];
  employees: HrEmployeeView[];
  unlinkedMembers: Array<{
    membershipId: string;
    fullName: string;
    email: string;
    role: string;
    branchIds: string[];
  }>;
  expiringDocuments: Array<
    HrEmployeeDocument & { employeeName: string; employeeCode: string }
  >;
  recentDocumentAccess: HrDocumentAccessLog[];
}
