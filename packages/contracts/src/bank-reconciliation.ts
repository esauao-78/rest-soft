export type BankLineStatus = 'pendiente' | 'conciliado' | 'revision_ambigua';

export interface BankStatementLine {
  id: string;
  organizationId: string;
  bankAccountId: string;
  importBatchId: string;
  dedupKey: string;
  txDate: string; // YYYY-MM-DD
  description: string;
  reference: string;
  thirdParty: string;
  /** Positivo = depósito/abono, negativo = cargo/retiro */
  amountCents: number;
  status: BankLineStatus;
  /** Control de cuenta puente para liquidaciones con comisión */
  matchedGrossCents: number;
  documentedFeeCents: number;
  bridgeResidualCents: number;
  matchedRefs: string[];
  notes: string;
  createdAt: string;
}

export interface BankImportBatchSummary {
  id: string;
  organizationId: string;
  bankAccountId: string;
  fileName: string;
  importedCount: number;
  duplicatesSkippedCount: number;
  importedBy: string;
  importedAt: string;
}

export interface BankCandidateMatchResult {
  targetAmountCents: number;
  txDate: string;
  candidateLineIds: string[];
  requiresHumanReview: boolean;
  reason: string;
}

export interface BankReconciliationOverviewResponse {
  requestId: string;
  organizationId: string;
  bankAccountId: string;
  lines: BankStatementLine[];
  batches: BankImportBatchSummary[];
  pendingCount: number;
  reconciledCount: number;
  ambiguousCount: number;
  totalBridgeResidualCents: number;
}
