// ── Fase 40 · Activos fijos y depreciaciones (contable vs fiscal) ────────────

export type FixedAssetOwnership = 'propio' | 'arrendado';

export type FixedAssetStatus = 'activo' | 'baja' | 'vendido';

export interface FixedAssetDepreciationRun {
  periodLabel: string; // YYYY-MM
  accountingDepreciationCents: number;
  fiscalDeductionCents: number;
  runAt: string;
}

export interface FixedAssetRecord {
  id: string;
  organizationId: string;
  /** Identificador común con Equipos (Fases 51-52) */
  equipmentId: string | null;
  code: string;
  name: string;
  ownership: FixedAssetOwnership;
  capitalized: boolean;
  inServiceDate: string; // YYYY-MM-DD
  costCents: number;
  residualValueCents: number;
  usefulLifeMonths: number;
  fiscalAnnualRateDecimal: number; // ej. 0.10 o 0.25
  accumulatedAccountingDepCents: number;
  accumulatedFiscalDedCents: number;
  /** Cómo entra a la contabilidad; sin valor = la compra ya está en Otras transacciones */
  acquisition?: 'ya_registrada' | 'ya_lo_tenia';
  status: FixedAssetStatus;
  disposedAt: string | null;
  depreciationHistory: FixedAssetDepreciationRun[];
  createdAt: string;
}

// ── Fase 45 · Presupuestos y centros de costos ──────────────────────────────

export interface BudgetLineRecord {
  id: string;
  organizationId: string;
  costCenterCode: string;
  periodLabel: string; // YYYY-MM
  accountCode: string;
  budgetedCents: number;
  actualCents: number;
  varianceCents: number;
  createdAt: string;
}

// ── Fase 47 · Portal de despachos contables ─────────────────────────────────

export interface ExternalFirmGrant {
  id: string;
  organizationId: string;
  firmName: string;
  contactEmail: string;
  entityRfc: string;
  readOnly: true;
  active: boolean;
  grantedBy: string;
  grantedAt: string;
}

// ── Fase 49 · Intercambio contable ──────────────────────────────────────────

export type AccountingExportTarget = 'contpaqi' | 'coi' | 'librepaq' | 'alegra';

export interface AccountingSuiteOverviewResponse {
  requestId: string;
  organizationId: string;
  entityRfc: string;
  assets: FixedAssetRecord[];
  budgets: BudgetLineRecord[];
  firmGrants: ExternalFirmGrant[];
  annex24Ready: boolean;
}
