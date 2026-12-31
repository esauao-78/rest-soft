export type PortfolioDirection = 'cxc' | 'cxp';

export type PortfolioDocumentStatus = 'abierta' | 'parcial' | 'liquidada' | 'vencida';

export interface PortfolioAccountDocument {
  id: string;
  organizationId: string;
  direction: PortfolioDirection;
  counterpartyName: string;
  counterpartyRfc: string;
  reference: string;
  issueDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  originalAmountCents: number;
  paidAmountCents: number;
  creditNotesCents: number;
  balanceCents: number;
  creditLimitCents: number | null;
  status: PortfolioDocumentStatus;
  fiscalUuid: string | null;
  /** Viene de Finanzas, Compras o Gastos: se cobra o paga allá */
  source?: 'cliente' | 'compra' | 'gasto' | 'por_pagar';
  createdBy: string;
  createdAt: string;
}

export interface PortfolioUnappliedPayment {
  id: string;
  organizationId: string;
  direction: PortfolioDirection;
  counterpartyName: string;
  amountCents: number;
  paymentDate: string; // YYYY-MM-DD
  reference: string;
  appliedToDocumentId: string | null;
  status: 'no_aplicado' | 'aplicado';
  createdAt: string;
}

export interface PortfolioAgingBuckets {
  currentCents: number;
  days1to30Cents: number;
  days31to60Cents: number;
  over60Cents: number;
}

export interface PortfolioOverviewResponse {
  requestId: string;
  organizationId: string;
  documents: PortfolioAccountDocument[];
  unappliedPayments: PortfolioUnappliedPayment[];
  totalReceivableCents: number;
  totalPayableCents: number;
  totalUnappliedCents: number;
  agingCxc: PortfolioAgingBuckets;
  agingCxp: PortfolioAgingBuckets;
}
