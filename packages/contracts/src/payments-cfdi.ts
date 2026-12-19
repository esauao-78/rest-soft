export type MercadoPagoMode = 'sandbox' | 'production_blocked';

export type MercadoPagoChannel =
  | 'payment_link'
  | 'storefront'
  | 'qr_table'
  | 'point_terminal';

export type MercadoPagoPaymentStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'refunded'
  | 'charged_back';

export interface MerchantPaymentConfig {
  organizationId: string;
  branchId: string;
  provider: 'mercadopago';
  mode: MercadoPagoMode;
  mercadoPagoEnabled?: boolean;
  mercadoPagoPublicKey?: string;
  merchantAccountId: string;
  hasAccessToken: boolean;
  accessTokenMasked: string;
  hasWebhookSecret: boolean;
  webhookSecretMasked: string;
  enabledChannels: MercadoPagoChannel[];
  /** Configuración opcional de Stripe por restaurante para cobros en tienda en línea */
  stripeEnabled?: boolean;
  stripeMode?: 'test' | 'live';
  stripePublishableKey?: string;
  hasStripeSecretKey?: boolean;
  stripeSecretKeyMasked?: string;
  hasStripeWebhookSecret?: boolean;
  stripeWebhookSecretMasked?: string;
  /** Terminal física solo habilitable con modelo, contrato y API compatibles verificados */
  physicalTerminalEnabled: boolean;
  terminalModel: string;
  terminalContractRef: string;
  terminalApiCompatible: boolean;
  updatedAt: string;
}

export interface MercadoPagoIntentRecord {
  id: string;
  organizationId: string;
  branchId: string;
  orderId: string;
  orderFolio: string;
  channel: MercadoPagoChannel;
  merchantAccountId: string;
  externalReference: string;
  hostedCheckoutUrl: string;
  qrCodeData: string | null;
  expectedAmountCents: number;
  currency: 'MXN';
  status: MercadoPagoPaymentStatus;
  providerPaymentId: string | null;
  /** El retorno del navegador nunca liquida una cuenta por sí solo */
  browserReturnStatus: 'success' | 'pending' | 'failure' | null;
  browserReturnedAt: string | null;
  /** ID del cobro aplicado en caja únicamente tras webhook verificado + consulta al proveedor */
  cashPaymentId: string | null;
  reconciledAt: string | null;
  refundedAmountCents: number;
  chargebackReason: string | null;
  lastEventSequence: number;
  createdAt: string;
  updatedAt: string;
}

export type MercadoPagoWebhookOutcome =
  | 'processed'
  | 'duplicate_ignored'
  | 'out_of_order_ignored'
  | 'pending_recorded'
  | 'rejected_recorded'
  | 'amount_mismatch_rejected'
  | 'currency_mismatch_rejected'
  | 'merchant_mismatch_rejected'
  | 'signature_invalid_rejected'
  | 'refund_recorded'
  | 'chargeback_recorded';

export interface MercadoPagoWebhookLog {
  id: string;
  organizationId: string;
  branchId: string;
  eventId: string;
  providerPaymentId: string;
  externalReference: string;
  eventType: string;
  eventSequence: number;
  signatureValid: boolean;
  outcome: MercadoPagoWebhookOutcome;
  detail: string;
  receivedAt: string;
}

export interface MercadoPagoReconciliationSummary {
  totalIntents: number;
  approvedCount: number;
  pendingCount: number;
  rejectedCount: number;
  refundedCount: number;
  chargebackCount: number;
  approvedCents: number;
  settledInCashCents: number;
  refundedCents: number;
  chargebackCents: number;
  discrepancyCents: number;
}

export type CfdiScope = 'restaurant_to_guest' | 'saas_to_restaurant';

export type CfdiInvoiceKind = 'individual' | 'global' | 'sustitucion';

export type CfdiStatus =
  | 'timbrado'
  | 'pendiente_verificacion_pac'
  | 'cancelado'
  | 'sustituido';

export type CfdiRegimenFiscal = '601' | '605' | '612' | '616' | '621' | '626';

export type CfdiUso = 'G03' | 'S01' | 'CP01' | 'P01' | 'D01';

export type CfdiCancellationReason = '01' | '02' | '03' | '04';

export type CfdiGlobalPeriodicity = '01' | '02' | '03' | '04';

export type PacProviderKind =
  | 'sw_sapien_sandbox'
  | 'facturama_sandbox'
  | 'finkok_sandbox';

export interface CfdiTaxpayerConfig {
  organizationId: string;
  branchId: string;
  pacProvider: PacProviderKind;
  environment: 'sandbox' | 'production_blocked';
  fiscalValidationApproved: boolean;
  issuerRfc: string;
  issuerLegalName: string;
  issuerRegimenFiscal: CfdiRegimenFiscal;
  issuerPostalCode: string;
  csdCertificateSerial: string;
  csdValidFrom: string;
  csdValidUntil: string;
  csdRotationDueAt: string;
  hasCsdEncrypted: boolean;
  hasPacCredentials: boolean;
  pacCredentialsMasked: string;
  selfInvoiceWindowHours: number;
  updatedAt: string;
}

export interface CfdiInvoiceRecord {
  id: string;
  organizationId: string;
  branchId: string;
  scope: CfdiScope;
  invoiceKind: CfdiInvoiceKind;
  status: CfdiStatus;
  uuid: string | null;
  pacRequestId: string;
  pacProvider: PacProviderKind;
  series: string;
  folio: string;
  orderIds: string[];
  ticketTokens: string[];
  issuerRfc: string;
  issuerName: string;
  recipientRfc: string;
  recipientName: string;
  recipientPostalCode: string;
  recipientRegimenFiscal: CfdiRegimenFiscal;
  usoCfdi: CfdiUso;
  currency: 'MXN';
  paymentForm: string;
  subtotalCents: number;
  ivaCents: number;
  totalCents: number;
  xmlContent: string;
  pdfSummaryText: string;
  substitutesUuid: string | null;
  substitutedByInvoiceId: string | null;
  cancellationReason: CfdiCancellationReason | null;
  cancelledAt: string | null;
  globalPeriodicity: CfdiGlobalPeriodicity | null;
  pacAttempts: number;
  lastPacMessage: string;
  issuedAt: string;
  updatedAt: string;
}

export interface SelfInvoiceTicketInfo {
  ticketToken: string;
  orderId: string;
  orderFolio: string;
  organizationId: string;
  branchId: string;
  branchName: string;
  issuerRfc: string;
  issuerName: string;
  subtotalCents: number;
  ivaCents: number;
  totalCents: number;
  eligible: boolean;
  alreadyInvoicedUuid: string | null;
  reasonIfIneligible: string | null;
}

export interface GlobalCfdiPreview {
  eligibleOrders: Array<{
    orderId: string;
    orderFolio: string;
    totalCents: number;
    paidAt: string;
  }>;
  excludedInvoicedOrders: Array<{
    orderId: string;
    orderFolio: string;
    invoiceUuid: string;
  }>;
  totalEligibleCents: number;
}
