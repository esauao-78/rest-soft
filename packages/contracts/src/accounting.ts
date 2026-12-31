import type { InvoiceStatus } from './invoicing';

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

// ── Fase 35 · Pólizas manuales y automáticas ────────────────────────────────

export type JournalEntryType =
  | 'apertura'
  | 'ingreso'
  | 'egreso'
  | 'diario'
  | 'ajuste'
  | 'reversion'
  | 'cierre';

export type JournalEntryStatus =
  | 'borrador'
  | 'pendiente'
  | 'aprobado'
  | 'contabilizado'
  | 'revertido';

export type AccountingOperationEvent =
  | 'venta_cobrada'
  | 'salida_insumos'
  | 'compra_credito'
  | 'terminal_delivery'
  | 'nomina'
  | 'transferencia_interna'
  | 'cfdi_venta_evidencia';

export interface JournalEntryLine {
  id: string;
  accountCode: string;
  accountName: string;
  description: string;
  debitCents: number;
  creditCents: number;
  branchId?: string | null;
  costCenterCode?: string | null;
  thirdPartyRfc?: string | null;
  cfdiUuid?: string | null;
}

export interface JournalEntry {
  id: string;
  folio: string;
  organizationId: string;
  entityId: string;
  periodId: string;
  entryDate: string; // YYYY-MM-DD
  type: JournalEntryType;
  status: JournalEntryStatus;
  currency: 'MXN' | 'USD';
  concept: string;
  /** Clave de idempotencia estable para evitar pólizas duplicadas */
  idempotencyKey: string | null;
  originType: string | null;
  originRef: string | null;
  cfdiUuid: string | null;
  ruleApplied: string | null;
  evidenceRef: string | null;
  totalDebitCents: number;
  totalCreditCents: number;
  lines: JournalEntryLine[];
  reversalOfEntryId: string | null;
  reversedByEntryId: string | null;
  postedBy: string | null;
  postedAt: string | null;
  createdBy: string;
  createdAt: string;
}

export interface AccountingRuleException {
  id: string;
  organizationId: string;
  entityId: string;
  operation: string;
  originRef: string;
  reason: string;
  payloadSummary: string;
  status: 'pendiente' | 'resuelta';
  createdAt: string;
}

export interface AccountingJournalsOverviewResponse {
  requestId: string;
  entityId: string;
  entityRfc: string;
  entries: JournalEntry[];
  exceptions: AccountingRuleException[];
}

// ── Fase 36 · Libro diario, mayor y auxiliares ──────────────────────────────

export interface LedgerJournalRow {
  entryId: string;
  folio: string;
  entryDate: string;
  type: JournalEntryType;
  status: JournalEntryStatus;
  concept: string;
  lineId: string;
  accountCode: string;
  accountName: string;
  description: string;
  debitCents: number;
  creditCents: number;
  originRef: string | null;
  cfdiUuid: string | null;
  thirdPartyRfc: string | null;
  branchId: string | null;
  costCenterCode: string | null;
}

export interface GeneralLedgerAccountSummary {
  accountCode: string;
  accountName: string;
  type: AccountType;
  nature: AccountNature;
  openingBalanceCents: number;
  periodDebitCents: number;
  periodCreditCents: number;
  endingBalanceCents: number;
  movementsCount: number;
}

export interface AccountingBooksResponse {
  requestId: string;
  entityId: string;
  entityRfc: string;
  dailyJournal: LedgerJournalRow[];
  generalLedger: GeneralLedgerAccountSummary[];
  reconciliation: {
    dailyDebitTotalCents: number;
    dailyCreditTotalCents: number;
    ledgerDebitTotalCents: number;
    ledgerCreditTotalCents: number;
    isBalanced: boolean;
    pendingExcludedCount: number;
  };
}

// ── Fase 41 · Balanza de comprobación multinivel ────────────────────────────

export interface TrialBalanceRow {
  accountCode: string;
  accountName: string;
  parentCode: string | null;
  level: number;
  type: AccountType;
  nature: AccountNature;
  isPostable: boolean;
  openingDebitCents: number;
  openingCreditCents: number;
  openingNetCents: number;
  periodDebitCents: number;
  periodCreditCents: number;
  endingDebitCents: number;
  endingCreditCents: number;
  endingNetCents: number;
  /** Detecta saldo contrario a la naturaleza normal de la cuenta */
  anomalyInvertedNature: boolean;
  /** Solo las filas afectables (isPostable = true) se suman en los totales globales */
  includedInGrandTotal: boolean;
}

export interface TrialBalanceResponse {
  requestId: string;
  entityId: string;
  entityRfc: string;
  dateFrom: string | null;
  dateTo: string | null;
  rows: TrialBalanceRow[];
  totals: {
    openingDebitCents: number;
    openingCreditCents: number;
    periodDebitCents: number;
    periodCreditCents: number;
    endingDebitCents: number;
    endingCreditCents: number;
    isOpeningBalanced: boolean;
    isMovementsBalanced: boolean;
    isEndingBalanced: boolean;
    draftsExcludedCount: number;
    anomaliesCount: number;
  };
}

// ── Fase 42 · Estados financieros (BG, ER, Flujo, Capital) ──────────────────

export type FinancialStatementStatus = 'preliminar' | 'revisado';

export interface FinancialStatementLine {
  accountCode: string;
  accountName: string;
  amountCents: number;
}

export interface FinancialStatementsResponse {
  requestId: string;
  entityId: string;
  entityRfc: string;
  dateFrom: string | null;
  dateTo: string | null;
  label: FinancialStatementStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  coverageNote: string;
  bookScope: 'libro_fiscal_separado';
  balanceSheet: {
    assets: FinancialStatementLine[];
    liabilities: FinancialStatementLine[];
    equityInitial: FinancialStatementLine[];
    currentPeriodResultCents: number;
    totalAssetsCents: number;
    totalLiabilitiesCents: number;
    totalInitialEquityCents: number;
    totalEquityCents: number;
    totalLiabilitiesPlusEquityCents: number;
    isBalanced: boolean;
  };
  incomeStatement: {
    revenue: FinancialStatementLine[];
    costs: FinancialStatementLine[];
    expenses: FinancialStatementLine[];
    totalRevenueCents: number;
    totalCostsCents: number;
    grossProfitCents: number;
    totalExpensesCents: number;
    netIncomeCents: number;
  };
  cashFlow: {
    cashAccounts: string[];
    openingCashCents: number;
    endingCashCents: number;
    netCashChangeCents: number;
    /** Distingue explícitamente resultado contable vs flujo de efectivo */
    diffResultVsCashCents: number;
  };
  equityChanges: {
    openingEquityCents: number;
    netIncomeCents: number;
    endingEquityCents: number;
  };
}

// ── Facturas ligadas a la contabilidad ──────────────────────────────────────

export interface IssuedInvoiceRow {
  id: string;
  uuid: string | null;
  folio: string;
  issuedOn: string; // YYYY-MM-DD
  recipientName: string;
  totalCents: number;
  taxCents: number;
  isGlobal: boolean;
  status: InvoiceStatus;
  /** Pólizas de los días en que se cobraron sus cuentas */
  entryFolios: string[];
}

export interface InvoiceMatch {
  kind: 'compra' | 'gasto';
  id: string;
  label: string;
  date: string;
  totalCents: number;
}

export interface ReceivedInvoiceRow {
  id: string;
  branchId: string;
  uuid: string;
  issuedOn: string;
  issuerName: string;
  issuerRfc: string;
  totalCents: number;
  taxCents: number;
  cancelled: boolean;
  linked: InvoiceMatch | null;
  /** Compras o gastos sin factura con el mismo total, del más cercano al más lejano */
  suggestions: InvoiceMatch[];
}

export interface AccountingInvoicesResponse {
  month: string; // YYYY-MM
  /** Ventas cobradas del mes menos reembolsos, con IVA */
  salesCents: number;
  invoicedCents: number;
  issued: IssuedInvoiceRow[];
  received: ReceivedInvoiceRow[];
}
