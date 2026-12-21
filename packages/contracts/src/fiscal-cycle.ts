import type { CfdiCancellationReason, CfdiGlobalPeriodicity } from './payments-cfdi';

export type FiscalCycleDocumentKind =
  | 'nota_credito'
  | 'complemento_pago'
  | 'nomina_sandbox';

export type CancellationWorkflowStatus =
  | 'solicitada'
  | 'aceptacion_pendiente'
  | 'aceptada'
  | 'rechazada'
  | 'cancelada'
  | 'sustituida';

export type StampLedgerKind =
  | 'recarga'
  | 'asignacion'
  | 'reserva'
  | 'consumo'
  | 'liberacion'
  | 'caducidad'
  | 'ajuste_conciliacion';

export interface GlobalEligibleTicket {
  orderId: string;
  folio: string;
  totalCents: number;
  paidAt: string;
}

export interface GlobalExcludedTicket {
  orderId: string;
  folio: string;
  totalCents: number;
  reason: 'ya_facturado_individual' | 'ya_en_factura_global' | 'no_pagado';
  linkedInvoiceId: string | null;
  linkedUuid: string | null;
}

export interface GlobalPreviewV3Response {
  requestId: string;
  periodicity: CfdiGlobalPeriodicity;
  periodLabel: string;
  eligibleTickets: GlobalEligibleTicket[];
  excludedTickets: GlobalExcludedTicket[];
  totalTicketsEvaluated: number;
  eligibleCount: number;
  excludedCount: number;
  totalEligibleCents: number;
}

export interface GlobalTicketCorrectionRequest {
  id: string;
  organizationId: string;
  branchId: string;
  globalInvoiceId: string;
  globalUuid: string;
  orderId: string;
  orderFolio: string;
  recipientRfc: string;
  recipientName: string;
  status: 'revision_fiscal_requerida' | 'resuelta' | 'rechazada';
  reason: string;
  createdBy: string;
  createdAt: string;
}

export interface PaymentComplementRecord {
  id: string;
  organizationId: string;
  branchId: string;
  originRef: string;
  originInvoiceId: string | null;
  originUuid: string | null;
  installmentNumber: number;
  totalOperationCents: number;
  previousBalanceCents: number;
  paidAmountCents: number;
  remainingBalanceCents: number;
  paymentForm: string;
  paymentDate: string;
  status: 'timbrado_sandbox' | 'rechazado_sandbox';
  uuid: string | null;
  commercialFolio: string;
  fiscalSeries: string;
  stampConsumedId: string | null;
  pacMessage: string;
  createdBy: string;
  createdAt: string;
}

export interface CreditNoteRecord {
  id: string;
  organizationId: string;
  branchId: string;
  originInvoiceId: string | null;
  originUuid: string | null;
  recipientRfc: string;
  amountCents: number;
  reason: string;
  status: 'timbrado_sandbox' | 'rechazado_sandbox';
  uuid: string | null;
  commercialFolio: string;
  fiscalSeries: string;
  /** Distingue explícitamente las tres acciones independientes */
  refundMoneyExecuted: boolean;
  accountingReversalExecuted: boolean;
  stampConsumedId: string | null;
  createdBy: string;
  createdAt: string;
}

export interface FiscalCancellationWorkflow {
  id: string;
  organizationId: string;
  branchId: string;
  invoiceId: string;
  uuid: string | null;
  reason: CfdiCancellationReason;
  requiresReceiverAcceptance: boolean;
  status: CancellationWorkflowStatus;
  replacementUuid: string | null;
  /** Separación explícita: cancelar CFDI vs devolver dinero vs revertir contabilidad */
  actionCancelCfdi: boolean;
  actionRefundMoney: boolean;
  actionReverseAccounting: boolean;
  notes: string;
  requestedBy: string;
  updatedAt: string;
  createdAt: string;
}

export interface StampPoolAccount {
  id: string;
  organizationId: string;
  entityRfc: string;
  planCode: string;
  available: number;
  reserved: number;
  consumed: number;
  expired: number;
  providerCostCents: number;
  salePriceCents: number;
  lowBalanceThreshold: number;
  providerReportedBalance: number | null;
  lastReconciledAt: string | null;
  reconciledBy: string | null;
  updatedAt: string;
}

export interface StampLedgerEntry {
  id: string;
  organizationId: string;
  poolId: string;
  entityRfc: string;
  kind: StampLedgerKind;
  quantity: number;
  deltaAvailable: number;
  deltaReserved: number;
  deltaConsumed: number;
  balanceAvailableAfter: number;
  idempotencyKey: string | null;
  commercialFolio: string | null;
  fiscalSeries: string | null;
  referenceId: string | null;
  notes: string;
  actorName: string;
  createdAt: string;
}

export interface StampReservationRecord {
  id: string;
  organizationId: string;
  poolId: string;
  entityRfc: string;
  operationKey: string;
  workerId: string;
  status: 'reservado' | 'consumido' | 'liberado';
  createdAt: string;
  updatedAt: string;
}

export interface PayrollStampRecord {
  id: string;
  organizationId: string;
  branchId: string;
  payrollPeriodId: string;
  payrollReceiptId: string;
  employeeName: string;
  netPayCents: number;
  status: 'timbrado_sandbox' | 'rechazado_sandbox';
  uuid: string | null;
  commercialFolio: string;
  fiscalSeries: string;
  stampReservationId: string | null;
  note: string;
  createdBy: string;
  createdAt: string;
}

export interface FiscalCycleOverviewResponse {
  requestId: string;
  organizationId: string;
  branchId: string;
  entityRfc: string;
  stampPool: StampPoolAccount;
  stampLedger: StampLedgerEntry[];
  lowBalanceAlert: boolean;
  paymentComplements: PaymentComplementRecord[];
  creditNotes: CreditNoteRecord[];
  cancellationWorkflows: FiscalCancellationWorkflow[];
  globalCorrections: GlobalTicketCorrectionRequest[];
  payrollStamps: PayrollStampRecord[];
  availablePayrollReceipts: Array<{
    periodId: string;
    receiptId: string;
    employeeName: string;
    netPayCents: number;
    status: string;
  }>;
  sandboxNotice: string;
}
