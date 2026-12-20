export type AccountingMode = 'asistida' | 'integral';

export type AccountType = 'activo' | 'pasivo' | 'capital' | 'ingreso' | 'costo' | 'gasto' | 'orden';

export type AccountNature = 'deudora' | 'acreedora';

export type AccountingPeriodStatus = 'abierto' | 'cerrado' | 'reabierto';

export interface AccountingFiscalYear {
  id: string;
  organizationId: string;
  entityId: string; // RFC
  year: number;
  currency: 'MXN' | 'USD';
  status: 'abierto' | 'cerrado';
  createdAt: string;
}

export interface AccountingPeriod {
  id: string;
  organizationId: string;
  entityId: string;
  fiscalYearId: string;
  year: number;
  month: number; // 1..12
  label: string; // ej. 2026-12
  status: AccountingPeriodStatus;
  closedAt: string | null;
  closedBy: string | null;
}

export interface AccountingCostCenter {
  id: string;
  organizationId: string;
  branchId: string;
  code: string;
  name: string;
  active: boolean;
}

export interface AccountingAccount {
  id: string;
  organizationId: string;
  entityId: string;
  code: string; // ej. 102.01
  name: string;
  parentCode: string | null;
  level: number;
  type: AccountType;
  nature: AccountNature;
  isPostable: boolean;
  satGroupCode: string; // Código agrupador SAT Anexo 24 (versionado)
  satCatalogVersion: string; // ej. SAT-A24-2026.1
  active: boolean;
  openingDebitCents: number;
  openingCreditCents: number;
}

export interface OpeningBalanceLine {
  accountCode: string;
  accountName?: string;
  rfc?: string;
  branchId?: string | null;
  costCenterCode?: string | null;
  debitCents: number;
  creditCents: number;
  auxiliaryRef?: string | null;
}

export interface OpeningBalanceBatch {
  id: string;
  organizationId: string;
  entityId: string;
  entityRfc: string;
  cutoffDate: string; // YYYY-MM-DD
  periodId: string;
  currency: 'MXN' | 'USD';
  totalDebitCents: number;
  totalCreditCents: number;
  lines: OpeningBalanceLine[];
  status: 'validado_publicado';
  importedBy: string;
  importedAt: string;
}

export interface OpeningBalanceValidationResult {
  valid: boolean;
  totalDebitCents: number;
  totalCreditCents: number;
  diffCents: number;
  errors: string[];
  normalizedLines: OpeningBalanceLine[];
  canPublishFullStatements: boolean;
}

export interface AccountingOverviewResponse {
  requestId: string;
  organizationId: string;
  mode: AccountingMode;
  entityId: string | null;
  entityRfc: string | null;
  fiscalYears: AccountingFiscalYear[];
  periods: AccountingPeriod[];
  costCenters: AccountingCostCenter[];
  accounts: AccountingAccount[];
  openingBalances: OpeningBalanceBatch[];
  openingCoverageVerified: boolean;
  openingCutoffDate: string | null;
  canPublishFullStatements: boolean;
  satCatalogVersion: string;
}
