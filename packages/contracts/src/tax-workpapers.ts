export type TaxWorkpaperStatus =
  | 'borrador'
  | 'bloqueado_regla_faltante'
  | 'aprobado_contador';

export interface TaxRuleConfig {
  entityRfc: string;
  regimenFiscal: string;
  stateCode: string; // ej. SIN, JAL, CDMX
  ivaRateDecimal: number;
  isnRateDecimal: number; // Impuesto sobre nómina estatal
  validFrom: string; // YYYY-MM-DD
  validUntil: string | null;
  sourceRef: string;
}

export interface TaxWorkpaperRecord {
  id: string;
  organizationId: string;
  entityRfc: string;
  periodLabel: string; // YYYY-MM
  regimenFiscal: string;
  stateCode: string;
  status: TaxWorkpaperStatus;
  /** IVA desglosado */
  ivaTransferredChargedCents: number; // IVA cobrado (208.01)
  ivaTransferredPendingCents: number; // IVA por cobrar / crédito (209.01)
  ivaCreditablePaidCents: number; // IVA acreditable pagado (118.01)
  ivaCreditablePendingCents: number; // IVA pendiente de acreditar (119.01)
  ivaNetPayableCents: number;
  /** Impuestos y cuotas */
  isrProvisionalCents: number;
  withholdingsCents: number;
  imssInfonavitCents: number;
  statePayrollTaxIsnCents: number;
  /** Caso de crédito con pago parcial */
  creditOperationTotalCents: number;
  creditPartialPaidCents: number;
  creditDifferenceCents: number;
  /** true = los importes salieron de las pólizas del mes */
  fromLedger?: boolean;
  ruleSource: string;
  blockedReason: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
}

export interface TaxObligationsOverviewResponse {
  requestId: string;
  organizationId: string;
  entityRfc: string;
  rules: TaxRuleConfig[];
  workpapers: TaxWorkpaperRecord[];
  upcomingCalendar: Array<{
    obligation: string;
    dueDate: string; // YYYY-MM-DD
    applicable: boolean;
  }>;
}
