import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  calculatePersistedOrderTotalCents,
  isOrderSettled,
  formatMxn,
  type CfdiCancellationReason,
  type CfdiGlobalPeriodicity,
  type CfdiInvoiceRecord,
  type CfdiRegimenFiscal,
  type CfdiScope,
  type CfdiTaxpayerConfig,
  type CfdiUso,
  type GlobalCfdiPreview,
  type MercadoPagoChannel,
  type MercadoPagoIntentRecord,
  type MercadoPagoPaymentStatus,
  type MercadoPagoReconciliationSummary,
  type MercadoPagoWebhookLog,
  type MerchantPaymentConfig,
  type PacProviderKind,
  type PersistedOrder,
  type SelfInvoiceTicketInfo,
  type SessionContext,
} from '@mesa-norte/contracts';
import { CashService } from '../cash/cash.service';
import { TenantStoreService } from '../store/tenant-store.service';

export interface UpdateMerchantPaymentConfigInput {
  mercadoPagoEnabled?: boolean;
  mercadoPagoPublicKey?: string;
  merchantAccountId?: string;
  accessToken?: string;
  webhookSecret?: string;
  enabledChannels?: MercadoPagoChannel[];
  stripeEnabled?: boolean;
  stripeMode?: 'test' | 'live';
  stripePublishableKey?: string;
  stripeSecretKey?: string;
  stripeWebhookSecret?: string;
  physicalTerminalEnabled?: boolean;
  terminalModel?: string;
  terminalContractRef?: string;
  terminalApiCompatible?: boolean;
}

export interface CreateMercadoPagoIntentInput {
  orderId: string;
  channel: MercadoPagoChannel;
  amountCents?: number;
}

export interface MercadoPagoWebhookPayload {
  eventId: string;
  eventType:
    | 'payment.updated'
    | 'payment.created'
    | 'chargeback.created'
    | 'refund.created';
  eventSequence: number;
  providerPaymentId: string;
  externalReference: string;
  merchantAccountId: string;
  currency: string;
  amountCents: number;
  providerStatus: MercadoPagoPaymentStatus;
  chargebackReason?: string;
}

export interface UpdateTaxpayerConfigInput {
  pacProvider?: PacProviderKind;
  issuerRfc?: string;
  issuerLegalName?: string;
  issuerRegimenFiscal?: CfdiRegimenFiscal;
  issuerPostalCode?: string;
  csdCertificateSerial?: string;
  csdValidUntil?: string;
  csdKeySecret?: string;
  pacApiSecret?: string;
  selfInvoiceWindowHours?: number;
  fiscalValidationApproved?: boolean;
}

export interface StampIndividualCfdiInput {
  orderId: string;
  recipientRfc: string;
  recipientName: string;
  recipientPostalCode: string;
  recipientRegimenFiscal: CfdiRegimenFiscal;
  usoCfdi: CfdiUso;
  paymentForm?: string;
  simulatePacTimeout?: boolean;
  pacRequestId?: string;
}

export interface SelfInvoiceInput {
  ticketToken: string;
  recipientRfc: string;
  recipientName: string;
  recipientPostalCode: string;
  recipientRegimenFiscal: CfdiRegimenFiscal;
  usoCfdi: CfdiUso;
}

const MASTER_ENCRYPTION_KEY = crypto
  .createHash('sha256')
  .update(
    process.env.PAYMENT_CFDI_ENCRYPTION_KEY ||
      'mesa-norte-phase13-sandbox-aes256-key',
  )
  .digest();

const TICKET_TOKEN_HMAC_KEY =
  process.env.SELF_INVOICE_TOKEN_KEY || 'mesa-norte-self-invoice-ticket-hmac-v1';

@Injectable()
export class PaymentsCfdiService {
  /** Secretos cifrados en memoria (AES-256-GCM) por sucursal; nunca se devuelven en texto plano */
  private readonly encryptedWebhookSecretByBranch = new Map<string, string>();
  private readonly encryptedAccessTokenByBranch = new Map<string, string>();
  private readonly encryptedCsdByBranch = new Map<string, string>();

  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(CashService) private readonly cash: CashService,
  ) {}

  private encryptSecret(plain: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', MASTER_ENCRYPTION_KEY, iv);
    const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
  }

  private decryptSecret(payload: string): string {
    const [ivHex, tagHex, dataHex] = payload.split(':');
    if (!ivHex || !tagHex || !dataHex) {
      throw new BadRequestException({
        code: 'INVALID_ENCRYPTED_SECRET',
        message: 'Secreto cifrado inválido.',
      });
    }
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      MASTER_ENCRYPTION_KEY,
      Buffer.from(ivHex, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }

  private getWebhookSecretPlain(branchId: string): string {
    const encrypted = this.encryptedWebhookSecretByBranch.get(branchId);
    if (encrypted) {
      return this.decryptSecret(encrypted);
    }
    const defaultPlain = `whsec_sandbox_${branchId}`;
    this.encryptedWebhookSecretByBranch.set(branchId, this.encryptSecret(defaultPlain));
    return defaultPlain;
  }

  private computeWebhookSignature(
    branchId: string,
    payload: MercadoPagoWebhookPayload,
  ): string {
    const secret = this.getWebhookSecretPlain(branchId);
    const canonical = `${payload.eventId}|${payload.providerPaymentId}|${payload.externalReference}|${payload.merchantAccountId}|${payload.amountCents}|${payload.currency}|${payload.providerStatus}|${payload.eventSequence}`;
    return crypto.createHmac('sha256', secret).update(canonical).digest('hex');
  }

  private assertBranchAccess(session: SessionContext, branchId: string): void {
    const allowed = session.allowedBranches.some((b) => b.id === branchId);
    if (!allowed) {
      throw new ForbiddenException({
        code: 'BRANCH_FORBIDDEN',
        message: 'No tienes acceso a esta sucursal.',
      });
    }
  }

  private assertAdminOrFinanceRole(session: SessionContext): void {
    const allowed = new Set(['owner', 'manager', 'cashier', 'accounting']);
    if (!allowed.has(session.role)) {
      throw new ForbiddenException({
        code: 'ROLE_FORBIDDEN',
        message: 'Tu rol no tiene permiso para gestionar pagos en línea ni CFDI.',
      });
    }
  }

  private computeOrderMoney(branchId: string, order: PersistedOrder): {
    totalCents: number;
    paidCents: number;
    balanceCents: number;
  } {
    const db = this.store.getRawDatabase();
    const totalCents = calculatePersistedOrderTotalCents(order);
    const payments = (db.paymentsByBranch[branchId] ?? []).filter(
      (p) => p.orderId === order.id,
    );
    const refunds = (db.refundsByBranch[branchId] ?? []).filter(
      (r) => r.orderId === order.id,
    );
    const grossPaid = payments.reduce((sum, p) => sum + p.amountAppliedCents, 0);
    const totalRefunded = refunds.reduce((sum, r) => sum + r.amountCents, 0);
    const paidCents = Math.max(0, grossPaid - totalRefunded);
    const balanceCents = isOrderSettled(order) ? 0 : Math.max(0, totalCents - paidCents);
    return { totalCents, paidCents, balanceCents };
  }

  /** Importe facturable: lo vendido menos lo reembolsado. */
  private invoiceableCents(branchId: string, order: PersistedOrder): number {
    const { totalCents, paidCents } = this.computeOrderMoney(branchId, order);
    return Math.min(totalCents, paidCents);
  }

  private ensureMerchantConfig(
    organizationId: string,
    branchId: string,
  ): MerchantPaymentConfig {
    const db = this.store.getRawDatabase();
    let cfg = db.merchantPaymentConfigByBranch[branchId];
    if (!cfg) {
      cfg = {
        organizationId,
        branchId,
        provider: 'mercadopago',
        mode: 'sandbox',
        merchantAccountId: `mp_acct_${branchId}_sandbox`,
        hasAccessToken: true,
        accessTokenMasked: 'TEST-****-SANDBOX',
        hasWebhookSecret: true,
        webhookSecretMasked: 'whsec_****_SANDBOX',
        enabledChannels: ['payment_link', 'storefront', 'qr_table'],
        physicalTerminalEnabled: false,
        terminalModel: '',
        terminalContractRef: '',
        terminalApiCompatible: false,
        updatedAt: new Date().toISOString(),
      };
      db.merchantPaymentConfigByBranch[branchId] = cfg;
      this.store.persistAndAudit();
    }
    return cfg;
  }

  private ensureTaxpayerConfig(
    organizationId: string,
    branchId: string,
  ): CfdiTaxpayerConfig {
    const db = this.store.getRawDatabase();
    let cfg = db.cfdiTaxpayerConfigByBranch[branchId];
    if (!cfg) {
      cfg = {
        organizationId,
        branchId,
        pacProvider: 'sw_sapien_sandbox',
        environment: 'sandbox',
        fiscalValidationApproved: false,
        issuerRfc: 'XAXX010101000',
        issuerLegalName: 'RESTAURANTE DEMO SA DE CV',
        issuerRegimenFiscal: '601',
        issuerPostalCode: '82000',
        csdCertificateSerial: '00001000000500000001',
        csdValidFrom: '2025-01-01T00:00:00.000Z',
        csdValidUntil: '2029-01-01T00:00:00.000Z',
        csdRotationDueAt: '2028-11-01T00:00:00.000Z',
        hasCsdEncrypted: true,
        hasPacCredentials: true,
        pacCredentialsMasked: 'pac_sandbox_****',
        selfInvoiceWindowHours: 72,
        updatedAt: new Date().toISOString(),
      };
      db.cfdiTaxpayerConfigByBranch[branchId] = cfg;
      this.store.persistAndAudit();
    }
    return cfg;
  }

  /** Token protegido determinista por pedido para autofacturación en /facturar */
  generateTicketToken(organizationId: string, branchId: string, orderId: string): string {
    const raw = `${organizationId}:${branchId}:${orderId}`;
    const sig = crypto
      .createHmac('sha256', TICKET_TOKEN_HMAC_KEY)
      .update(raw)
      .digest('hex')
      .slice(0, 12)
      .toUpperCase();
    const shortOrd = orderId.replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase();
    return `TKT-${shortOrd}-${sig}`;
  }

  private findOrderByTicketToken(
    ticketToken: string,
  ): { organizationId: string; branchId: string; order: PersistedOrder } | null {
    const normalized = ticketToken.trim().toUpperCase();
    const db = this.store.getRawDatabase();
    for (const [branchId, orders] of Object.entries(db.ordersByBranch)) {
      for (const order of orders) {
        const expected = this.generateTicketToken(order.organizationId, branchId, order.id);
        if (expected === normalized) {
          return { organizationId: order.organizationId, branchId, order };
        }
      }
    }
    return null;
  }

  private buildXmlAndPdf(invoice: {
    series: string;
    folio: string;
    uuid: string | null;
    scope: CfdiScope;
    invoiceKind: 'individual' | 'global' | 'sustitucion';
    issuerRfc: string;
    issuerName: string;
    issuerRegimenFiscal: CfdiRegimenFiscal;
    issuerPostalCode: string;
    recipientRfc: string;
    recipientName: string;
    recipientPostalCode: string;
    recipientRegimenFiscal: CfdiRegimenFiscal;
    usoCfdi: CfdiUso;
    paymentForm: string;
    subtotalCents: number;
    ivaCents: number;
    totalCents: number;
    substitutesUuid: string | null;
    globalPeriodicity: CfdiGlobalPeriodicity | null;
  }): { xmlContent: string; pdfSummaryText: string } {
    const subStr = (invoice.subtotalCents / 100).toFixed(2);
    const ivaStr = (invoice.ivaCents / 100).toFixed(2);
    const totStr = (invoice.totalCents / 100).toFixed(2);
    const relacionadosXml = invoice.substitutesUuid
      ? `<cfdi:CfdiRelacionados TipoRelacion="04"><cfdi:CfdiRelacionado UUID="${invoice.substitutesUuid}"/></cfdi:CfdiRelacionados>`
      : '';
    const globalXml = invoice.globalPeriodicity
      ? `<cfdi:InformacionGlobal Periodicidad="${invoice.globalPeriodicity}" Meses="12" Año="2026"/>`
      : '';
    const timbreXml = invoice.uuid
      ? `<cfdi:Complemento><tfd:TimbreFiscalDigital Version="1.1" UUID="${invoice.uuid}" RfcProvCertif="SWI1207268J8"/></cfdi:Complemento>`
      : '<!-- Pendiente de verificación en PAC -->';

    const xmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante Version="4.0" Serie="${invoice.series}" Folio="${invoice.folio}" Moneda="MXN" TipoDeComprobante="I" FormaPago="${invoice.paymentForm}" MetodoPago="PUE" LugarExpedicion="${invoice.issuerPostalCode}" SubTotal="${subStr}" Total="${totStr}">
  ${relacionadosXml}
  ${globalXml}
  <cfdi:Emisor Rfc="${invoice.issuerRfc}" Nombre="${invoice.issuerName}" RegimenFiscal="${invoice.issuerRegimenFiscal}"/>
  <cfdi:Receptor Rfc="${invoice.recipientRfc}" Nombre="${invoice.recipientName}" DomicilioFiscalReceptor="${invoice.recipientPostalCode}" RegimenFiscalReceptor="${invoice.recipientRegimenFiscal}" UsoCFDI="${invoice.usoCfdi}"/>
  <cfdi:Impuestos TotalImpuestosTrasladados="${ivaStr}"/>
  ${timbreXml}
</cfdi:Comprobante>`;

    const scopeLabel =
      invoice.scope === 'saas_to_restaurant'
        ? 'SaaS → Restaurante'
        : invoice.invoiceKind === 'global'
          ? 'Restaurante → Público en General (Global)'
          : 'Restaurante → Comensal';
    const pdfSummaryText = `CFDI 4.0 PRUEBAS (${scopeLabel}) | Serie/Folio: ${invoice.series}-${invoice.folio} | UUID: ${invoice.uuid ?? 'PENDIENTE VERIFICACIÓN PAC'} | Emisor: ${invoice.issuerName} (${invoice.issuerRfc}) | Receptor: ${invoice.recipientName} (${invoice.recipientRfc}, CP ${invoice.recipientPostalCode}) | Subtotal: ${formatMxn(invoice.subtotalCents)} | IVA 16%: ${formatMxn(invoice.ivaCents)} | Total: ${formatMxn(invoice.totalCents)}`;
    return { xmlContent, pdfSummaryText };
  }

  private getActiveInvoiceForOrder(
    organizationId: string,
    orderId: string,
  ): CfdiInvoiceRecord | null {
    const db = this.store.getRawDatabase();
    const list = db.cfdiInvoicesByOrg[organizationId] ?? [];
    return (
      list.find(
        (inv) =>
          inv.scope === 'restaurant_to_guest' &&
          inv.status !== 'cancelado' &&
          inv.status !== 'sustituido' &&
          inv.orderIds.includes(orderId),
      ) ?? null
    );
  }

  private splitSubtotalAndIva(totalCents: number): { subtotalCents: number; ivaCents: number } {
    // Precios en México incluyen IVA 16%
    const subtotalCents = Math.round(totalCents / 1.16);
    const ivaCents = Math.max(0, totalCents - subtotalCents);
    return { subtotalCents, ivaCents };
  }

  getBranchOverview(session: SessionContext, branchId: string): {
    merchantConfig: MerchantPaymentConfig;
    intents: MercadoPagoIntentRecord[];
    webhookLogs: MercadoPagoWebhookLog[];
    reconciliation: MercadoPagoReconciliationSummary;
    taxpayerConfig: CfdiTaxpayerConfig;
    restaurantInvoices: CfdiInvoiceRecord[];
    saasInvoices: CfdiInvoiceRecord[];
    globalPreview: GlobalCfdiPreview;
    orders: Array<{
      id: string;
      folio: string;
      status: string;
      paymentStatus: string;
      totalCents: number;
      paidCents: number;
      balanceCents: number;
      ticketToken: string;
      invoicedUuid: string | null;
    }>;
  } {
    this.assertBranchAccess(session, branchId);
    const db = this.store.getRawDatabase();
    const merchantConfig = this.ensureMerchantConfig(session.organization.id, branchId);
    const taxpayerConfig = this.ensureTaxpayerConfig(session.organization.id, branchId);
    const intents = [...(db.mpIntentsByBranch[branchId] ?? [])].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    const webhookLogs = [...(db.mpWebhookLogsByBranch[branchId] ?? [])].sort((a, b) =>
      b.receivedAt.localeCompare(a.receivedAt),
    );
    const allInvoices = (db.cfdiInvoicesByOrg[session.organization.id] ?? []).filter(
      (i) => i.branchId === branchId || i.scope === 'saas_to_restaurant',
    );
    const restaurantInvoices = allInvoices
      .filter((i) => i.scope === 'restaurant_to_guest')
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
    const saasInvoices = allInvoices
      .filter((i) => i.scope === 'saas_to_restaurant')
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));

    const branchOrders = db.ordersByBranch[branchId] ?? [];
    const orders = branchOrders
      .filter((o) => o.elaborationStatus !== 'cancelado')
      .map((o) => {
        const money = this.computeOrderMoney(branchId, o);
        const activeInv = this.getActiveInvoiceForOrder(session.organization.id, o.id);
        return {
          id: o.id,
          folio: o.folio,
          status: o.elaborationStatus,
          paymentStatus: o.paymentStatus,
          totalCents: money.totalCents,
          paidCents: money.paidCents,
          balanceCents: money.balanceCents,
          ticketToken: this.generateTicketToken(session.organization.id, branchId, o.id),
          invoicedUuid: activeInv?.uuid ?? null,
        };
      });

    return {
      merchantConfig,
      intents,
      webhookLogs,
      reconciliation: this.computeReconciliation(intents),
      taxpayerConfig,
      restaurantInvoices,
      saasInvoices,
      globalPreview: this.previewGlobalCfdi(session, branchId),
      orders,
    };
  }

  private computeReconciliation(
    intents: MercadoPagoIntentRecord[],
  ): MercadoPagoReconciliationSummary {
    let approvedCount = 0;
    let pendingCount = 0;
    let rejectedCount = 0;
    let refundedCount = 0;
    let chargebackCount = 0;
    let approvedCents = 0;
    let settledInCashCents = 0;
    let refundedCents = 0;
    let chargebackCents = 0;

    for (const intent of intents) {
      if (intent.status === 'approved') {
        approvedCount += 1;
        approvedCents += intent.expectedAmountCents;
        if (intent.cashPaymentId) {
          settledInCashCents += intent.expectedAmountCents;
        }
      } else if (intent.status === 'pending') {
        pendingCount += 1;
      } else if (intent.status === 'rejected' || intent.status === 'cancelled') {
        rejectedCount += 1;
      } else if (intent.status === 'refunded') {
        refundedCount += 1;
        refundedCents += intent.refundedAmountCents || intent.expectedAmountCents;
      } else if (intent.status === 'charged_back') {
        chargebackCount += 1;
        chargebackCents += intent.expectedAmountCents;
      }
    }

    return {
      totalIntents: intents.length,
      approvedCount,
      pendingCount,
      rejectedCount,
      refundedCount,
      chargebackCount,
      approvedCents,
      settledInCashCents,
      refundedCents,
      chargebackCents,
      discrepancyCents: approvedCents - settledInCashCents,
    };
  }

  updateMerchantConfig(
    session: SessionContext,
    branchId: string,
    input: UpdateMerchantPaymentConfigInput,
  ): MerchantPaymentConfig {
    this.assertBranchAccess(session, branchId);
    this.assertAdminOrFinanceRole(session);
    const cfg = this.ensureMerchantConfig(session.organization.id, branchId);

    if (input.physicalTerminalEnabled) {
      const model = (input.terminalModel ?? cfg.terminalModel).trim();
      const contract = (input.terminalContractRef ?? cfg.terminalContractRef).trim();
      const apiCompat = input.terminalApiCompatible ?? cfg.terminalApiCompatible;
      if (!model || !contract || !apiCompat) {
        throw new BadRequestException({
          code: 'TERMINAL_NOT_VERIFIED',
          message:
            'La terminal física solo puede habilitarse cuando se capturan modelo compatible, referencia de contrato y verificación de API.',
        });
      }
    }

    if (typeof input.mercadoPagoEnabled === 'boolean') {
      cfg.mercadoPagoEnabled = input.mercadoPagoEnabled;
    }
    if (typeof input.mercadoPagoPublicKey === 'string') {
      cfg.mercadoPagoPublicKey = input.mercadoPagoPublicKey.trim();
    }
    if (input.merchantAccountId?.trim()) {
      cfg.merchantAccountId = input.merchantAccountId.trim();
    }
    const db = this.store.getRawDatabase();
    db.encryptedPaymentSecrets = db.encryptedPaymentSecrets ?? {};
    if (input.accessToken?.trim()) {
      const clean = input.accessToken.trim();
      const enc = this.encryptSecret(clean);
      this.encryptedAccessTokenByBranch.set(branchId, enc);
      db.encryptedPaymentSecrets[`mp:access:${branchId}`] = enc;
      cfg.hasAccessToken = true;
      cfg.accessTokenMasked = `${clean.slice(0, 4)}****${clean.slice(-4)}`;
      if (input.mercadoPagoEnabled === undefined) {
        cfg.mercadoPagoEnabled = true;
      }
    }
    if (input.webhookSecret?.trim()) {
      const clean = input.webhookSecret.trim();
      const enc = this.encryptSecret(clean);
      this.encryptedWebhookSecretByBranch.set(branchId, enc);
      db.encryptedPaymentSecrets[`mp:webhook:${branchId}`] = enc;
      cfg.hasWebhookSecret = true;
      cfg.webhookSecretMasked = `${clean.slice(0, 6)}****${clean.slice(-4)}`;
    }
    if (typeof input.stripeEnabled === 'boolean') {
      cfg.stripeEnabled = input.stripeEnabled;
    }
    if (input.stripeMode === 'test' || input.stripeMode === 'live') {
      cfg.stripeMode = input.stripeMode;
    }
    if (typeof input.stripePublishableKey === 'string') {
      cfg.stripePublishableKey = input.stripePublishableKey.trim();
    }
    if (input.stripeSecretKey?.trim()) {
      const clean = input.stripeSecretKey.trim();
      db.encryptedPaymentSecrets[`stripe:secret:${branchId}`] = this.encryptSecret(clean);
      cfg.hasStripeSecretKey = true;
      cfg.stripeSecretKeyMasked = `${clean.slice(0, 7)}****${clean.slice(-4)}`;
      if (input.stripeEnabled === undefined) {
        cfg.stripeEnabled = true;
      }
    }
    if (input.stripeWebhookSecret?.trim()) {
      const clean = input.stripeWebhookSecret.trim();
      db.encryptedPaymentSecrets[`stripe:webhook:${branchId}`] = this.encryptSecret(clean);
      cfg.hasStripeWebhookSecret = true;
      cfg.stripeWebhookSecretMasked = `${clean.slice(0, 6)}****${clean.slice(-4)}`;
    }
    if (Array.isArray(input.enabledChannels) && input.enabledChannels.length > 0) {
      cfg.enabledChannels = [...new Set(input.enabledChannels)];
    }
    if (typeof input.terminalModel === 'string') {
      cfg.terminalModel = input.terminalModel.trim();
    }
    if (typeof input.terminalContractRef === 'string') {
      cfg.terminalContractRef = input.terminalContractRef.trim();
    }
    if (typeof input.terminalApiCompatible === 'boolean') {
      cfg.terminalApiCompatible = input.terminalApiCompatible;
    }
    if (typeof input.physicalTerminalEnabled === 'boolean') {
      cfg.physicalTerminalEnabled = input.physicalTerminalEnabled;
    }
    cfg.updatedAt = new Date().toISOString();

    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'mercadopago.config.updated',
      targetType: 'merchant_payment_config',
      targetId: branchId,
      reason: `Configuración Mercado Pago sandbox actualizada (${cfg.merchantAccountId}).`,
    });
    return cfg;
  }

  createPaymentIntent(
    session: SessionContext,
    branchId: string,
    input: CreateMercadoPagoIntentInput,
  ): MercadoPagoIntentRecord {
    this.assertBranchAccess(session, branchId);
    const cfg = this.ensureMerchantConfig(session.organization.id, branchId);

    if (input.channel === 'point_terminal' && !cfg.physicalTerminalEnabled) {
      throw new BadRequestException({
        code: 'TERMINAL_DISABLED',
        message:
          'La terminal física no está habilitada. Verifica modelo, contrato y API compatible antes de activarla.',
      });
    }

    const db = this.store.getRawDatabase();
    const order = (db.ordersByBranch[branchId] ?? []).find(
      (o) => o.id === input.orderId && o.organizationId === session.organization.id,
    );
    if (!order) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'No se encontró el pedido en esta sucursal.',
      });
    }
    const money = this.computeOrderMoney(branchId, order);
    if (money.balanceCents <= 0 || isOrderSettled(order)) {
      throw new BadRequestException({
        code: 'ORDER_ALREADY_PAID',
        message: 'Este pedido ya no tiene saldo pendiente por cobrar.',
      });
    }

    const expectedAmountCents =
      typeof input.amountCents === 'number' && input.amountCents > 0
        ? Math.min(money.balanceCents, Math.round(input.amountCents))
        : money.balanceCents;

    const existingList = db.mpIntentsByBranch[branchId] ?? [];
    const seq = existingList.length + 1;
    const id = `mp-int-${Date.now()}-${seq}`;
    const externalReference = `MN-${order.folio}-${seq}`;
    const now = new Date().toISOString();
    const prefId = `sandbox-pref-${crypto.randomBytes(6).toString('hex')}`;

    const intent: MercadoPagoIntentRecord = {
      id,
      organizationId: session.organization.id,
      branchId,
      orderId: order.id,
      orderFolio: order.folio,
      channel: input.channel,
      merchantAccountId: cfg.merchantAccountId,
      externalReference,
      hostedCheckoutUrl: `https://sandbox.mercadopago.com.mx/checkout/v1/redirect?pref_id=${prefId}&ref=${encodeURIComponent(externalReference)}`,
      qrCodeData:
        input.channel === 'qr_table' || input.channel === 'payment_link'
          ? `00020101021243650016COM.MERCADOLIBRE020130636${prefId}520458125303484540${(expectedAmountCents / 100).toFixed(2)}5802MX`
          : null,
      expectedAmountCents,
      currency: 'MXN',
      status: 'pending',
      providerPaymentId: null,
      browserReturnStatus: null,
      browserReturnedAt: null,
      cashPaymentId: null,
      reconciledAt: null,
      refundedAmountCents: 0,
      chargebackReason: null,
      lastEventSequence: 0,
      createdAt: now,
      updatedAt: now,
    };

    existingList.push(intent);
    db.mpIntentsByBranch[branchId] = existingList;
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'mercadopago.intent.created',
      targetType: 'payment_intent',
      targetId: intent.id,
      reason: `Enlace/QR Mercado Pago sandbox ${externalReference} por ${formatMxn(expectedAmountCents)} (canal ${input.channel}).`,
    });
    return intent;
  }

  /**
   * El retorno del navegador del comensal NUNCA liquida la cuenta por sí solo.
   */
  recordBrowserReturn(
    session: SessionContext,
    branchId: string,
    intentId: string,
    returnStatus: 'success' | 'pending' | 'failure',
  ): { intent: MercadoPagoIntentRecord; settled: boolean; message: string } {
    this.assertBranchAccess(session, branchId);
    const db = this.store.getRawDatabase();
    const intent = (db.mpIntentsByBranch[branchId] ?? []).find((i) => i.id === intentId);
    if (!intent) {
      throw new NotFoundException({
        code: 'INTENT_NOT_FOUND',
        message: 'No se encontró la intención de pago.',
      });
    }
    intent.browserReturnStatus = returnStatus;
    intent.browserReturnedAt = new Date().toISOString();
    intent.updatedAt = intent.browserReturnedAt;
    this.store.persistAndAudit();

    return {
      intent,
      settled: Boolean(intent.cashPaymentId),
      message: intent.cashPaymentId
        ? 'El pago ya fue liquidado por webhook verificado del proveedor.'
        : 'Retorno del navegador registrado. La cuenta NO se liquida con el retorno del navegador; esperando webhook firmado y consulta al proveedor.',
    };
  }

  /** Helper sandbox para generar firma HMAC válida en pruebas y simulador UI */
  signSandboxWebhook(
    session: SessionContext,
    branchId: string,
    payload: MercadoPagoWebhookPayload,
  ): { signature: string } {
    this.assertBranchAccess(session, branchId);
    return { signature: this.computeWebhookSignature(branchId, payload) };
  }

  /**
   * Procesa webhook de Mercado Pago (firma HMAC, deduplicación, orden,
   * verificación de comercio/moneda/importe e impacto único en Caja).
   */
  processMercadoPagoWebhook(
    branchId: string,
    payload: MercadoPagoWebhookPayload,
    signatureHeader: string | undefined,
    actingSession?: SessionContext,
  ): {
    accepted: boolean;
    outcome: MercadoPagoWebhookLog['outcome'];
    detail: string;
    intent: MercadoPagoIntentRecord | null;
    impactedCash: boolean;
  } {
    const db = this.store.getRawDatabase();
    const cfg = db.merchantPaymentConfigByBranch[branchId];
    if (!cfg) {
      throw new NotFoundException({
        code: 'MERCHANT_NOT_CONFIGURED',
        message: 'Sucursal sin configuración de comercio Mercado Pago.',
      });
    }

    const intents = db.mpIntentsByBranch[branchId] ?? [];
    const intent =
      intents.find((i) => i.externalReference === payload.externalReference) ?? null;

    const logEntry = (
      signatureValid: boolean,
      outcome: MercadoPagoWebhookLog['outcome'],
      detail: string,
    ) => {
      const logs = db.mpWebhookLogsByBranch[branchId] ?? [];
      logs.push({
        id: `mp-wh-${Date.now()}-${logs.length + 1}`,
        organizationId: cfg.organizationId,
        branchId,
        eventId: payload.eventId,
        providerPaymentId: payload.providerPaymentId,
        externalReference: payload.externalReference,
        eventType: payload.eventType,
        eventSequence: payload.eventSequence,
        signatureValid,
        outcome,
        detail,
        receivedAt: new Date().toISOString(),
      });
      db.mpWebhookLogsByBranch[branchId] = logs;
      this.store.persistAndAudit();
    };

    // 1. Verificar firma HMAC-SHA256
    const expectedSig = this.computeWebhookSignature(branchId, payload);
    const providedSig = (signatureHeader ?? '').replace(/^v1=/i, '').trim();
    const signatureValid =
      providedSig.length === expectedSig.length &&
      crypto.timingSafeEqual(Buffer.from(providedSig), Buffer.from(expectedSig));

    if (!signatureValid) {
      const detail = `Firma de webhook inválida para evento ${payload.eventId}. Rechazado sin afectar caja.`;
      logEntry(false, 'signature_invalid_rejected', detail);
      throw new UnauthorizedException({
        code: 'INVALID_WEBHOOK_SIGNATURE',
        message: detail,
      });
    }

    // 2. Deduplicación por eventId
    const dedupKey = `${cfg.organizationId}:mercadopago:${payload.eventId}`;
    if (db.processedMpEventIds[dedupKey]) {
      const detail = `Webhook duplicado (${payload.eventId}) ignorado idempotentemente.`;
      logEntry(true, 'duplicate_ignored', detail);
      return {
        accepted: true,
        outcome: 'duplicate_ignored',
        detail,
        intent,
        impactedCash: false,
      };
    }

    if (!intent) {
      const detail = `Referencia externa ${payload.externalReference} no encontrada en sucursal.`;
      logEntry(true, 'rejected_recorded', detail);
      return {
        accepted: false,
        outcome: 'rejected_recorded',
        detail,
        intent: null,
        impactedCash: false,
      };
    }

    // 3. Validar comercio, moneda e importe consultados al proveedor
    if (payload.merchantAccountId !== cfg.merchantAccountId) {
      const detail = `Comercio inválido (${payload.merchantAccountId} != ${cfg.merchantAccountId}). Rechazado sin afectar caja.`;
      logEntry(true, 'merchant_mismatch_rejected', detail);
      return {
        accepted: false,
        outcome: 'merchant_mismatch_rejected',
        detail,
        intent,
        impactedCash: false,
      };
    }

    if (payload.currency.toUpperCase() !== intent.currency) {
      const detail = `Moneda inválida (${payload.currency} != ${intent.currency}). Rechazado sin afectar caja.`;
      logEntry(true, 'currency_mismatch_rejected', detail);
      return {
        accepted: false,
        outcome: 'currency_mismatch_rejected',
        detail,
        intent,
        impactedCash: false,
      };
    }

    if (payload.amountCents !== intent.expectedAmountCents) {
      const detail = `Importe distinto (${formatMxn(payload.amountCents)} != esperado ${formatMxn(intent.expectedAmountCents)}). Rechazado sin afectar caja.`;
      logEntry(true, 'amount_mismatch_rejected', detail);
      return {
        accepted: false,
        outcome: 'amount_mismatch_rejected',
        detail,
        intent,
        impactedCash: false,
      };
    }

    // 4. Control de eventos fuera de orden (eventSequence)
    if (payload.eventSequence <= intent.lastEventSequence) {
      db.processedMpEventIds[dedupKey] = {
        outcome: 'out_of_order_ignored',
        receivedAt: new Date().toISOString(),
      };
      const detail = `Evento fuera de orden (seq ${payload.eventSequence} <= ${intent.lastEventSequence}) ignorado sin degradar estado actual (${intent.status}).`;
      logEntry(true, 'out_of_order_ignored', detail);
      return {
        accepted: true,
        outcome: 'out_of_order_ignored',
        detail,
        intent,
        impactedCash: false,
      };
    }

    const now = new Date().toISOString();
    intent.providerPaymentId = payload.providerPaymentId;
    intent.lastEventSequence = payload.eventSequence;
    intent.updatedAt = now;

    // 5. Estados no liquidados (pending / rejected / cancelled)
    if (payload.providerStatus === 'pending') {
      intent.status = 'pending';
      db.processedMpEventIds[dedupKey] = { outcome: 'pending_recorded', receivedAt: now };
      const detail = `Pago pendiente (${payload.providerPaymentId}). No impacta caja hasta aprobación.`;
      logEntry(true, 'pending_recorded', detail);
      return {
        accepted: true,
        outcome: 'pending_recorded',
        detail,
        intent,
        impactedCash: false,
      };
    }

    if (payload.providerStatus === 'rejected' || payload.providerStatus === 'cancelled') {
      intent.status = payload.providerStatus;
      db.processedMpEventIds[dedupKey] = { outcome: 'rejected_recorded', receivedAt: now };
      const detail = `Pago ${payload.providerStatus} (${payload.providerPaymentId}). Cuenta sigue pendiente.`;
      logEntry(true, 'rejected_recorded', detail);
      return {
        accepted: true,
        outcome: 'rejected_recorded',
        detail,
        intent,
        impactedCash: false,
      };
    }

    // 6. Contracargo (chargeback)
    if (payload.providerStatus === 'charged_back') {
      intent.status = 'charged_back';
      intent.chargebackReason =
        payload.chargebackReason?.trim() || 'Contracargo reportado por banco emisor.';
      db.processedMpEventIds[dedupKey] = { outcome: 'chargeback_recorded', receivedAt: now };
      const detail = `Contracargo registrado para ${payload.providerPaymentId}: ${intent.chargebackReason}`;
      logEntry(true, 'chargeback_recorded', detail);
      return {
        accepted: true,
        outcome: 'chargeback_recorded',
        detail,
        intent,
        impactedCash: false,
      };
    }

    // 7. Reembolso
    if (payload.providerStatus === 'refunded') {
      intent.status = 'refunded';
      intent.refundedAmountCents = payload.amountCents;
      db.processedMpEventIds[dedupKey] = { outcome: 'refund_recorded', receivedAt: now };
      const detail = `Reembolso confirmado por proveedor (${formatMxn(payload.amountCents)}) para ${payload.providerPaymentId}.`;
      logEntry(true, 'refund_recorded', detail);
      return {
        accepted: true,
        outcome: 'refund_recorded',
        detail,
        intent,
        impactedCash: false,
      };
    }

    // 8. Aprobado → impactar Caja exactamente una vez
    if (intent.cashPaymentId) {
      db.processedMpEventIds[dedupKey] = { outcome: 'duplicate_ignored', receivedAt: now };
      const detail = `Pago ya liquidado en caja (${intent.cashPaymentId}). No se aplica doble cobro.`;
      logEntry(true, 'duplicate_ignored', detail);
      return {
        accepted: true,
        outcome: 'duplicate_ignored',
        detail,
        intent,
        impactedCash: false,
      };
    }

    const settlementSession =
      actingSession ?? this.buildSystemSettlementSession(cfg.organizationId);
    const actor = {
      userId: settlementSession.user.id,
      fullName: settlementSession.user.fullName,
    };
    const activeShiftId = this.ensureOpenShiftForOnlineSettlement(
      cfg.organizationId,
      branchId,
      actor,
    );

    const payRes = this.cash.payOrder(
      cfg.organizationId,
      branchId,
      intent.orderId,
      {
        cashSessionId: activeShiftId,
        payments: [
          {
            method: 'transferencia',
            amountAppliedCents: intent.expectedAmountCents,
            externalReference: `MP:${payload.providerPaymentId}`,
          },
        ],
      },
      actor,
      `mp-settle:${intent.id}`,
    );

    intent.status = 'approved';
    intent.cashPaymentId = payRes.createdPayments[0]?.id ?? `cash-mp-${intent.id}`;
    intent.reconciledAt = now;
    db.processedMpEventIds[dedupKey] = { outcome: 'processed', receivedAt: now };

    const detail = `Pago Mercado Pago aprobado (${payload.providerPaymentId}) y liquidado en Caja (${intent.cashPaymentId}) por ${formatMxn(intent.expectedAmountCents)}.`;
    logEntry(true, 'processed', detail);

    return {
      accepted: true,
      outcome: 'processed',
      detail,
      intent,
      impactedCash: true,
    };
  }

  private buildSystemSettlementSession(organizationId: string): SessionContext {
    const db = this.store.getRawDatabase();
    const org = db.organizations.find((o) => o.id === organizationId)!;
    const ownerMember =
      db.memberships.find((m) => m.organizationId === organizationId && m.role === 'owner') ??
      db.memberships.find((m) => m.organizationId === organizationId)!;
    const allowedBranches = db.branches.filter((b) => b.organizationId === organizationId);
    return {
      authProvider: 'local_test_adapter',
      user: {
        id: ownerMember.userId,
        email: ownerMember.email,
        fullName: `${ownerMember.fullName} (Webhook MP)`,
      },
      organization: org,
      role: 'owner',
      allowedBranches,
      onboardingCompleted: true,
    };
  }

  private ensureOpenShiftForOnlineSettlement(
    organizationId: string,
    branchId: string,
    actor: { userId: string; fullName: string },
  ): string {
    const db = this.store.getRawDatabase();
    const sessions = db.cashSessionsByBranch[branchId] ?? [];
    const open = sessions.find((s) => s.status === 'abierta');
    if (open) return open.id;

    const cfg = db.configByBranch[branchId];
    const registerId = cfg?.registers.find((r) => r.active)?.id ?? 'reg-principal';
    const opened = this.cash.openSession(
      organizationId,
      branchId,
      { registerId, openingFloatCents: 0 },
      actor,
      `auto-open-mp-${branchId}-${Date.now()}`,
    );
    return opened.session.id;
  }

  refundMercadoPagoIntent(
    session: SessionContext,
    branchId: string,
    intentId: string,
    reason: string,
  ): MercadoPagoIntentRecord {
    this.assertBranchAccess(session, branchId);
    if (session.role !== 'owner' && session.role !== 'manager') {
      throw new ForbiddenException('Solo Dueño o Gerente pueden emitir reembolsos.');
    }
    const db = this.store.getRawDatabase();
    const intent = (db.mpIntentsByBranch[branchId] ?? []).find((i) => i.id === intentId);
    if (!intent) {
      throw new NotFoundException({
        code: 'INTENT_NOT_FOUND',
        message: 'No se encontró el pago de Mercado Pago.',
      });
    }
    if (intent.status !== 'approved' || !intent.cashPaymentId) {
      throw new BadRequestException({
        code: 'INTENT_NOT_REFUNDABLE',
        message: 'Solo se pueden reembolsar pagos aprobados y liquidados.',
      });
    }

    const actor = {
      userId: session.user.id,
      fullName: session.user.fullName,
      authorizedBy: session.user.fullName,
    };
    const activeShiftId = this.ensureOpenShiftForOnlineSettlement(
      session.organization.id,
      branchId,
      actor,
    );
    this.cash.refundOrder(
      session.organization.id,
      branchId,
      intent.orderId,
      {
        cashSessionId: activeShiftId,
        method: 'transferencia',
        amountCents: intent.expectedAmountCents,
        reason: reason.trim() || 'Reembolso Mercado Pago sandbox',
      },
      actor,
      `mp-refund:${intent.id}`,
    );

    intent.status = 'refunded';
    intent.refundedAmountCents = intent.expectedAmountCents;
    intent.updatedAt = new Date().toISOString();
    this.store.persistAndAudit();
    return intent;
  }

  // ==================== CFDI 4.0 MÉXICO & PAC SANDBOX ====================

  updateTaxpayerConfig(
    session: SessionContext,
    branchId: string,
    input: UpdateTaxpayerConfigInput,
  ): CfdiTaxpayerConfig {
    this.assertBranchAccess(session, branchId);
    this.assertAdminOrFinanceRole(session);
    const cfg = this.ensureTaxpayerConfig(session.organization.id, branchId);

    if (input.issuerRfc !== undefined) {
      const rfc = input.issuerRfc.trim().toUpperCase();
      if (!/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfc)) {
        throw new BadRequestException({
          code: 'INVALID_RFC',
          message:
            'El RFC emisor no cumple con el formato oficial del SAT (12 o 13 caracteres).',
        });
      }
      cfg.issuerRfc = rfc;
    }
    if (input.issuerPostalCode !== undefined) {
      const cp = input.issuerPostalCode.trim();
      if (!/^\d{5}$/.test(cp)) {
        throw new BadRequestException({
          code: 'INVALID_POSTAL_CODE',
          message: 'El código postal fiscal debe tener exactamente 5 dígitos.',
        });
      }
      cfg.issuerPostalCode = cp;
    }
    if (input.issuerLegalName?.trim()) {
      cfg.issuerLegalName = input.issuerLegalName.trim().toUpperCase();
    }
    if (input.issuerRegimenFiscal) {
      cfg.issuerRegimenFiscal = input.issuerRegimenFiscal;
    }
    if (input.pacProvider) {
      cfg.pacProvider = input.pacProvider;
    }
    if (input.csdCertificateSerial?.trim()) {
      cfg.csdCertificateSerial = input.csdCertificateSerial.trim();
    }
    if (input.csdValidUntil?.trim()) {
      cfg.csdValidUntil = input.csdValidUntil.trim();
      const until = new Date(cfg.csdValidUntil);
      if (!Number.isNaN(until.getTime())) {
        until.setDate(until.getDate() - 60);
        cfg.csdRotationDueAt = until.toISOString();
      }
    }
    if (input.csdKeySecret?.trim()) {
      this.encryptedCsdByBranch.set(branchId, this.encryptSecret(input.csdKeySecret.trim()));
      cfg.hasCsdEncrypted = true;
    }
    if (input.pacApiSecret?.trim()) {
      const clean = input.pacApiSecret.trim();
      cfg.hasPacCredentials = true;
      cfg.pacCredentialsMasked = `${clean.slice(0, 4)}****${clean.slice(-4)}`;
    }
    if (
      typeof input.selfInvoiceWindowHours === 'number' &&
      input.selfInvoiceWindowHours >= 1
    ) {
      cfg.selfInvoiceWindowHours = Math.min(720, Math.round(input.selfInvoiceWindowHours));
    }
    if (typeof input.fiscalValidationApproved === 'boolean') {
      cfg.fiscalValidationApproved = input.fiscalValidationApproved;
    }
    cfg.updatedAt = new Date().toISOString();

    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'cfdi.taxpayer_config.updated',
      targetType: 'cfdi_taxpayer_config',
      targetId: branchId,
      reason: `Datos fiscales y CSD actualizados (RFC ${cfg.issuerRfc}, PAC ${cfg.pacProvider}).`,
    });
    return cfg;
  }

  private validateRecipientFiscalData(input: {
    recipientRfc: string;
    recipientName: string;
    recipientPostalCode: string;
  }): { rfc: string; name: string; cp: string } {
    const rfc = input.recipientRfc.trim().toUpperCase();
    const name = input.recipientName.trim().toUpperCase();
    const cp = input.recipientPostalCode.trim();
    if (!/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfc)) {
      throw new BadRequestException({
        code: 'INVALID_RECIPIENT_RFC',
        message: 'El RFC del receptor es inválido (debe tener 12 o 13 caracteres válidos).',
      });
    }
    if (name.length < 3) {
      throw new BadRequestException({
        code: 'INVALID_RECIPIENT_NAME',
        message: 'La razón social o nombre fiscal del receptor es obligatorio.',
      });
    }
    if (!/^\d{5}$/.test(cp)) {
      throw new BadRequestException({
        code: 'INVALID_RECIPIENT_CP',
        message: 'El código postal del receptor debe tener 5 dígitos.',
      });
    }
    return { rfc, name, cp };
  }

  /**
   * Timbra un CFDI 4.0 individual en el PAC de pruebas.
   * Ante timeout del PAC, guarda como `pendiente_verificacion_pac` para que el reintento
   * consulte estado al PAC por `pacRequestId` y recupere el ÚNICO folio fiscal sin duplicarlo.
   */
  stampIndividualCfdi(
    session: SessionContext,
    branchId: string,
    input: StampIndividualCfdiInput,
  ): { invoice: CfdiInvoiceRecord; recoveredFromPacQuery: boolean; pacTimedOut: boolean } {
    this.assertBranchAccess(session, branchId);
    const db = this.store.getRawDatabase();
    const cfg = this.ensureTaxpayerConfig(session.organization.id, branchId);
    const order = (db.ordersByBranch[branchId] ?? []).find(
      (o) => o.id === input.orderId && o.organizationId === session.organization.id,
    );
    if (!order) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'No se encontró el pedido para facturar.',
      });
    }
    if (order.paymentStatus !== 'pagado') {
      throw new BadRequestException({
        code: 'ORDER_NOT_PAID',
        message: 'Solo se pueden facturar pedidos pagados.',
      });
    }

    const { rfc, name, cp } = this.validateRecipientFiscalData(input);
    const existingActive = this.getActiveInvoiceForOrder(session.organization.id, order.id);

    if (existingActive && existingActive.status === 'pendiente_verificacion_pac') {
      return this.verifyPendingPacInvoice(session, branchId, existingActive.id);
    }

    if (existingActive && existingActive.status === 'timbrado') {
      throw new ConflictException({
        code: 'ORDER_ALREADY_INVOICED',
        message: `Este ticket ya cuenta con un CFDI vigente (UUID ${existingActive.uuid}).`,
      });
    }

    const orgInvoices = db.cfdiInvoicesByOrg[session.organization.id] ?? [];
    const pacRequestId = input.pacRequestId?.trim() || `pac-req-${order.id}-${Date.now()}`;

    const existingPacRecord = db.pacSandboxIssuedByRequestId[pacRequestId];
    const now = new Date().toISOString();
    const folioNum = String(orgInvoices.length + 1).padStart(4, '0');
    const totalCents = this.invoiceableCents(branchId, order);
    const { subtotalCents, ivaCents } = this.splitSubtotalAndIva(totalCents);
    const paymentForm = input.paymentForm || '04';
    const ticketToken = this.generateTicketToken(session.organization.id, branchId, order.id);

    if (input.simulatePacTimeout && !existingPacRecord) {
      const pacGeneratedUuid = crypto.randomUUID().toUpperCase();
      db.pacSandboxIssuedByRequestId[pacRequestId] = {
        uuid: pacGeneratedUuid,
        stampedAt: now,
      };

      const { xmlContent, pdfSummaryText } = this.buildXmlAndPdf({
        series: 'A',
        folio: folioNum,
        uuid: null,
        scope: 'restaurant_to_guest',
        invoiceKind: 'individual',
        issuerRfc: cfg.issuerRfc,
        issuerName: cfg.issuerLegalName,
        issuerRegimenFiscal: cfg.issuerRegimenFiscal,
        issuerPostalCode: cfg.issuerPostalCode,
        recipientRfc: rfc,
        recipientName: name,
        recipientPostalCode: cp,
        recipientRegimenFiscal: input.recipientRegimenFiscal,
        usoCfdi: input.usoCfdi,
        paymentForm,
        subtotalCents,
        ivaCents,
        totalCents,
        substitutesUuid: null,
        globalPeriodicity: null,
      });

      const pendingInvoice: CfdiInvoiceRecord = {
        id: `cfdi-${Date.now()}-${orgInvoices.length + 1}`,
        organizationId: session.organization.id,
        branchId,
        scope: 'restaurant_to_guest',
        invoiceKind: 'individual',
        status: 'pendiente_verificacion_pac',
        uuid: null,
        pacRequestId,
        pacProvider: cfg.pacProvider,
        series: 'A',
        folio: folioNum,
        orderIds: [order.id],
        ticketTokens: [ticketToken],
        issuerRfc: cfg.issuerRfc,
        issuerName: cfg.issuerLegalName,
        recipientRfc: rfc,
        recipientName: name,
        recipientPostalCode: cp,
        recipientRegimenFiscal: input.recipientRegimenFiscal,
        usoCfdi: input.usoCfdi,
        currency: 'MXN',
        paymentForm,
        subtotalCents,
        ivaCents,
        totalCents,
        xmlContent,
        pdfSummaryText,
        substitutesUuid: null,
        substitutedByInvoiceId: null,
        cancellationReason: null,
        cancelledAt: null,
        globalPeriodicity: null,
        pacAttempts: 1,
        lastPacMessage:
          'Tiempo de espera agotado con el PAC. Antes de reintentar timbrado se debe consultar estado en el PAC para evitar doble folio fiscal.',
        issuedAt: now,
        updatedAt: now,
      };

      orgInvoices.push(pendingInvoice);
      db.cfdiInvoicesByOrg[session.organization.id] = orgInvoices;
      this.store.persistAndAudit();
      return { invoice: pendingInvoice, recoveredFromPacQuery: false, pacTimedOut: true };
    }

    const uuid = existingPacRecord?.uuid ?? crypto.randomUUID().toUpperCase();
    db.pacSandboxIssuedByRequestId[pacRequestId] = { uuid, stampedAt: now };

    const { xmlContent, pdfSummaryText } = this.buildXmlAndPdf({
      series: 'A',
      folio: folioNum,
      uuid,
      scope: 'restaurant_to_guest',
      invoiceKind: 'individual',
      issuerRfc: cfg.issuerRfc,
      issuerName: cfg.issuerLegalName,
      issuerRegimenFiscal: cfg.issuerRegimenFiscal,
      issuerPostalCode: cfg.issuerPostalCode,
      recipientRfc: rfc,
      recipientName: name,
      recipientPostalCode: cp,
      recipientRegimenFiscal: input.recipientRegimenFiscal,
      usoCfdi: input.usoCfdi,
      paymentForm,
      subtotalCents,
      ivaCents,
      totalCents,
      substitutesUuid: null,
      globalPeriodicity: null,
    });

    const invoice: CfdiInvoiceRecord = {
      id: `cfdi-${Date.now()}-${orgInvoices.length + 1}`,
      organizationId: session.organization.id,
      branchId,
      scope: 'restaurant_to_guest',
      invoiceKind: 'individual',
      status: 'timbrado',
      uuid,
      pacRequestId,
      pacProvider: cfg.pacProvider,
      series: 'A',
      folio: folioNum,
      orderIds: [order.id],
      ticketTokens: [ticketToken],
      issuerRfc: cfg.issuerRfc,
      issuerName: cfg.issuerLegalName,
      recipientRfc: rfc,
      recipientName: name,
      recipientPostalCode: cp,
      recipientRegimenFiscal: input.recipientRegimenFiscal,
      usoCfdi: input.usoCfdi,
      currency: 'MXN',
      paymentForm,
      subtotalCents,
      ivaCents,
      totalCents,
      xmlContent,
      pdfSummaryText,
      substitutesUuid: null,
      substitutedByInvoiceId: null,
      cancellationReason: null,
      cancelledAt: null,
      globalPeriodicity: null,
      pacAttempts: 1,
      lastPacMessage: existingPacRecord
        ? `Folio fiscal recuperado desde consulta al PAC sin re-timbrar (${uuid}).`
        : `Timbrado exitoso en PAC de pruebas (${cfg.pacProvider}).`,
      issuedAt: now,
      updatedAt: now,
    };

    orgInvoices.push(invoice);
    db.cfdiInvoicesByOrg[session.organization.id] = orgInvoices;
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'cfdi.individual.stamped',
      targetType: 'cfdi_invoice',
      targetId: invoice.id,
      reason: `CFDI 4.0 timbrado (${uuid}) para pedido ${order.folio}, receptor ${rfc}.`,
    });
    return {
      invoice,
      recoveredFromPacQuery: Boolean(existingPacRecord),
      pacTimedOut: false,
    };
  }

  verifyPendingPacInvoice(
    session: SessionContext,
    branchId: string,
    invoiceId: string,
  ): { invoice: CfdiInvoiceRecord; recoveredFromPacQuery: boolean; pacTimedOut: boolean } {
    this.assertBranchAccess(session, branchId);
    const db = this.store.getRawDatabase();
    const cfg = this.ensureTaxpayerConfig(session.organization.id, branchId);
    const list = db.cfdiInvoicesByOrg[session.organization.id] ?? [];
    const invoice = list.find((i) => i.id === invoiceId && i.branchId === branchId);
    if (!invoice) {
      throw new NotFoundException({
        code: 'INVOICE_NOT_FOUND',
        message: 'No se encontró la factura.',
      });
    }
    if (invoice.status !== 'pendiente_verificacion_pac') {
      return { invoice, recoveredFromPacQuery: false, pacTimedOut: false };
    }

    const pacRecord = db.pacSandboxIssuedByRequestId[invoice.pacRequestId];
    const now = new Date().toISOString();
    const resolvedUuid = pacRecord?.uuid ?? crypto.randomUUID().toUpperCase();
    const recoveredFromPacQuery = Boolean(pacRecord);
    db.pacSandboxIssuedByRequestId[invoice.pacRequestId] = {
      uuid: resolvedUuid,
      stampedAt: pacRecord?.stampedAt ?? now,
    };

    const { xmlContent, pdfSummaryText } = this.buildXmlAndPdf({
      series: invoice.series,
      folio: invoice.folio,
      uuid: resolvedUuid,
      scope: invoice.scope,
      invoiceKind: invoice.invoiceKind,
      issuerRfc: cfg.issuerRfc,
      issuerName: cfg.issuerLegalName,
      issuerRegimenFiscal: cfg.issuerRegimenFiscal,
      issuerPostalCode: cfg.issuerPostalCode,
      recipientRfc: invoice.recipientRfc,
      recipientName: invoice.recipientName,
      recipientPostalCode: invoice.recipientPostalCode,
      recipientRegimenFiscal: invoice.recipientRegimenFiscal,
      usoCfdi: invoice.usoCfdi,
      paymentForm: invoice.paymentForm,
      subtotalCents: invoice.subtotalCents,
      ivaCents: invoice.ivaCents,
      totalCents: invoice.totalCents,
      substitutesUuid: invoice.substitutesUuid,
      globalPeriodicity: invoice.globalPeriodicity,
    });

    invoice.status = 'timbrado';
    invoice.uuid = resolvedUuid;
    invoice.xmlContent = xmlContent;
    invoice.pdfSummaryText = pdfSummaryText;
    invoice.pacAttempts += 1;
    invoice.lastPacMessage = recoveredFromPacQuery
      ? `Consulta al PAC confirmó timbre existente (${resolvedUuid}). Se evitó doble timbrado.`
      : `Consulta al PAC confirmó sin timbre previo; timbrado completado (${resolvedUuid}).`;
    invoice.updatedAt = now;

    this.store.persistAndAudit();
    return { invoice, recoveredFromPacQuery, pacTimedOut: false };
  }

  cancelCfdi(
    session: SessionContext,
    branchId: string,
    invoiceId: string,
    reason: CfdiCancellationReason,
  ): CfdiInvoiceRecord {
    this.assertBranchAccess(session, branchId);
    this.assertAdminOrFinanceRole(session);
    const db = this.store.getRawDatabase();
    const list = db.cfdiInvoicesByOrg[session.organization.id] ?? [];
    const invoice = list.find((i) => i.id === invoiceId && i.branchId === branchId);
    if (!invoice) {
      throw new NotFoundException({
        code: 'INVOICE_NOT_FOUND',
        message: 'No se encontró la factura a cancelar.',
      });
    }
    if (invoice.status !== 'timbrado') {
      throw new BadRequestException({
        code: 'INVOICE_NOT_CANCELLABLE',
        message: 'Solo se pueden cancelar facturas timbradas vigentes.',
      });
    }

    const now = new Date().toISOString();
    invoice.status = 'cancelado';
    invoice.cancellationReason = reason;
    invoice.cancelledAt = now;
    invoice.lastPacMessage = `Cancelación aceptada en PAC sandbox (Motivo SAT ${reason}).`;
    invoice.updatedAt = now;

    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'cfdi.cancelled',
      targetType: 'cfdi_invoice',
      targetId: invoice.id,
      reason: `CFDI ${invoice.uuid} cancelado con motivo SAT ${reason}.`,
    });
    return invoice;
  }

  substituteCfdi(
    session: SessionContext,
    branchId: string,
    invoiceId: string,
    newRecipient: {
      recipientRfc: string;
      recipientName: string;
      recipientPostalCode: string;
      recipientRegimenFiscal: CfdiRegimenFiscal;
      usoCfdi: CfdiUso;
    },
  ): { previous: CfdiInvoiceRecord; replacement: CfdiInvoiceRecord } {
    this.assertBranchAccess(session, branchId);
    this.assertAdminOrFinanceRole(session);
    const db = this.store.getRawDatabase();
    const cfg = this.ensureTaxpayerConfig(session.organization.id, branchId);
    const list = db.cfdiInvoicesByOrg[session.organization.id] ?? [];
    const previous = list.find((i) => i.id === invoiceId && i.branchId === branchId);
    if (!previous || previous.status !== 'timbrado' || !previous.uuid) {
      throw new BadRequestException({
        code: 'INVOICE_NOT_SUBSTITUTABLE',
        message: 'Solo se puede sustituir un CFDI timbrado vigente.',
      });
    }

    const { rfc, name, cp } = this.validateRecipientFiscalData(newRecipient);
    const now = new Date().toISOString();
    const folioNum = String(list.length + 1).padStart(4, '0');
    const newUuid = crypto.randomUUID().toUpperCase();
    const pacRequestId = `pac-sub-${previous.id}-${Date.now()}`;
    db.pacSandboxIssuedByRequestId[pacRequestId] = { uuid: newUuid, stampedAt: now };

    const { xmlContent, pdfSummaryText } = this.buildXmlAndPdf({
      series: 'S',
      folio: folioNum,
      uuid: newUuid,
      scope: previous.scope,
      invoiceKind: 'sustitucion',
      issuerRfc: cfg.issuerRfc,
      issuerName: cfg.issuerLegalName,
      issuerRegimenFiscal: cfg.issuerRegimenFiscal,
      issuerPostalCode: cfg.issuerPostalCode,
      recipientRfc: rfc,
      recipientName: name,
      recipientPostalCode: cp,
      recipientRegimenFiscal: newRecipient.recipientRegimenFiscal,
      usoCfdi: newRecipient.usoCfdi,
      paymentForm: previous.paymentForm,
      subtotalCents: previous.subtotalCents,
      ivaCents: previous.ivaCents,
      totalCents: previous.totalCents,
      substitutesUuid: previous.uuid,
      globalPeriodicity: null,
    });

    const replacement: CfdiInvoiceRecord = {
      id: `cfdi-sub-${Date.now()}-${list.length + 1}`,
      organizationId: session.organization.id,
      branchId,
      scope: previous.scope,
      invoiceKind: 'sustitucion',
      status: 'timbrado',
      uuid: newUuid,
      pacRequestId,
      pacProvider: cfg.pacProvider,
      series: 'S',
      folio: folioNum,
      orderIds: [...previous.orderIds],
      ticketTokens: [...previous.ticketTokens],
      issuerRfc: cfg.issuerRfc,
      issuerName: cfg.issuerLegalName,
      recipientRfc: rfc,
      recipientName: name,
      recipientPostalCode: cp,
      recipientRegimenFiscal: newRecipient.recipientRegimenFiscal,
      usoCfdi: newRecipient.usoCfdi,
      currency: 'MXN',
      paymentForm: previous.paymentForm,
      subtotalCents: previous.subtotalCents,
      ivaCents: previous.ivaCents,
      totalCents: previous.totalCents,
      xmlContent,
      pdfSummaryText,
      substitutesUuid: previous.uuid,
      substitutedByInvoiceId: null,
      cancellationReason: null,
      cancelledAt: null,
      globalPeriodicity: null,
      pacAttempts: 1,
      lastPacMessage: `Sustitución CFDI (TipoRelacion 04) timbrada para reemplazar ${previous.uuid}.`,
      issuedAt: now,
      updatedAt: now,
    };

    previous.status = 'sustituido';
    previous.cancellationReason = '01';
    previous.cancelledAt = now;
    previous.substitutedByInvoiceId = replacement.id;
    previous.lastPacMessage = `Sustituido por CFDI ${newUuid} (Motivo SAT 01).`;
    previous.updatedAt = now;

    list.push(replacement);
    db.cfdiInvoicesByOrg[session.organization.id] = list;
    this.store.persistAndAudit();
    return { previous, replacement };
  }

  previewGlobalCfdi(session: SessionContext, branchId: string): GlobalCfdiPreview {
    this.assertBranchAccess(session, branchId);
    const db = this.store.getRawDatabase();
    const orders = (db.ordersByBranch[branchId] ?? []).filter(
      (o) => o.organizationId === session.organization.id && o.paymentStatus === 'pagado',
    );

    const eligibleOrders: GlobalCfdiPreview['eligibleOrders'] = [];
    const excludedInvoicedOrders: GlobalCfdiPreview['excludedInvoicedOrders'] = [];

    for (const order of orders) {
      const activeInv = this.getActiveInvoiceForOrder(session.organization.id, order.id);
      if (activeInv) {
        excludedInvoicedOrders.push({
          orderId: order.id,
          orderFolio: order.folio,
          invoiceUuid: activeInv.uuid ?? 'PENDIENTE_VERIFICACION_PAC',
        });
      } else if (this.invoiceableCents(branchId, order) > 0) {
        eligibleOrders.push({
          orderId: order.id,
          orderFolio: order.folio,
          totalCents: this.invoiceableCents(branchId, order),
          paidAt: order.updatedAt,
        });
      }
    }

    return {
      eligibleOrders,
      excludedInvoicedOrders,
      totalEligibleCents: eligibleOrders.reduce((acc, o) => acc + o.totalCents, 0),
    };
  }

  issueGlobalCfdi(
    session: SessionContext,
    branchId: string,
    periodicity: CfdiGlobalPeriodicity,
  ): { invoice: CfdiInvoiceRecord; excludedOrderIds: string[] } {
    this.assertBranchAccess(session, branchId);
    this.assertAdminOrFinanceRole(session);
    const db = this.store.getRawDatabase();
    const cfg = this.ensureTaxpayerConfig(session.organization.id, branchId);
    const preview = this.previewGlobalCfdi(session, branchId);

    if (preview.eligibleOrders.length === 0) {
      throw new BadRequestException({
        code: 'NO_ELIGIBLE_GLOBAL_ORDERS',
        message:
          'No hay tickets pagados pendientes de facturar para incluir en la Factura Global.',
      });
    }

    const list = db.cfdiInvoicesByOrg[session.organization.id] ?? [];
    const now = new Date().toISOString();
    const folioNum = String(list.length + 1).padStart(4, '0');
    const uuid = crypto.randomUUID().toUpperCase();
    const pacRequestId = `pac-global-${branchId}-${Date.now()}`;
    db.pacSandboxIssuedByRequestId[pacRequestId] = { uuid, stampedAt: now };

    const { subtotalCents, ivaCents } = this.splitSubtotalAndIva(preview.totalEligibleCents);
    const orderIds = preview.eligibleOrders.map((o) => o.orderId);
    const ticketTokens = orderIds.map((id) =>
      this.generateTicketToken(session.organization.id, branchId, id),
    );

    const { xmlContent, pdfSummaryText } = this.buildXmlAndPdf({
      series: 'G',
      folio: folioNum,
      uuid,
      scope: 'restaurant_to_guest',
      invoiceKind: 'global',
      issuerRfc: cfg.issuerRfc,
      issuerName: cfg.issuerLegalName,
      issuerRegimenFiscal: cfg.issuerRegimenFiscal,
      issuerPostalCode: cfg.issuerPostalCode,
      recipientRfc: 'XAXX010101000',
      recipientName: 'PUBLICO EN GENERAL',
      recipientPostalCode: cfg.issuerPostalCode,
      recipientRegimenFiscal: '616',
      usoCfdi: 'S01',
      paymentForm: '01',
      subtotalCents,
      ivaCents,
      totalCents: preview.totalEligibleCents,
      substitutesUuid: null,
      globalPeriodicity: periodicity,
    });

    const invoice: CfdiInvoiceRecord = {
      id: `cfdi-global-${Date.now()}-${list.length + 1}`,
      organizationId: session.organization.id,
      branchId,
      scope: 'restaurant_to_guest',
      invoiceKind: 'global',
      status: 'timbrado',
      uuid,
      pacRequestId,
      pacProvider: cfg.pacProvider,
      series: 'G',
      folio: folioNum,
      orderIds,
      ticketTokens,
      issuerRfc: cfg.issuerRfc,
      issuerName: cfg.issuerLegalName,
      recipientRfc: 'XAXX010101000',
      recipientName: 'PUBLICO EN GENERAL',
      recipientPostalCode: cfg.issuerPostalCode,
      recipientRegimenFiscal: '616',
      usoCfdi: 'S01',
      currency: 'MXN',
      paymentForm: '01',
      subtotalCents,
      ivaCents,
      totalCents: preview.totalEligibleCents,
      xmlContent,
      pdfSummaryText,
      substitutesUuid: null,
      substitutedByInvoiceId: null,
      cancellationReason: null,
      cancelledAt: null,
      globalPeriodicity: periodicity,
      pacAttempts: 1,
      lastPacMessage: `Factura global timbrada con ${orderIds.length} ticket(s). Se excluyeron ${preview.excludedInvoicedOrders.length} ticket(s) ya facturados.`,
      issuedAt: now,
      updatedAt: now,
    };

    list.push(invoice);
    db.cfdiInvoicesByOrg[session.organization.id] = list;
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'cfdi.global.stamped',
      targetType: 'cfdi_invoice',
      targetId: invoice.id,
      reason: `Factura Global ${uuid} emitida por ${formatMxn(preview.totalEligibleCents)} (${orderIds.length} tickets incluidos, ${preview.excludedInvoicedOrders.length} excluidos).`,
    });

    return {
      invoice,
      excludedOrderIds: preview.excludedInvoicedOrders.map((e) => e.orderId),
    };
  }

  // ==================== PORTAL PÚBLICO DE AUTOFACTURACIÓN ====================

  lookupSelfInvoiceTicket(ticketToken: string): SelfInvoiceTicketInfo {
    const found = this.findOrderByTicketToken(ticketToken);
    if (!found) {
      throw new NotFoundException({
        code: 'TICKET_TOKEN_INVALID',
        message: 'No encontramos un ticket válido con ese código protegido.',
      });
    }

    const db = this.store.getRawDatabase();
    const branch = db.branches.find((b) => b.id === found.branchId);
    const cfg = this.ensureTaxpayerConfig(found.organizationId, found.branchId);
    const activeInv = this.getActiveInvoiceForOrder(found.organizationId, found.order.id);
    const totalCents =
      found.order.paymentStatus === 'pagado'
        ? this.invoiceableCents(found.order.branchId, found.order)
        : calculatePersistedOrderTotalCents(found.order);
    const { subtotalCents, ivaCents } = this.splitSubtotalAndIva(totalCents);

    const windowHours = Math.max(1, cfg.selfInvoiceWindowHours || 72);
    const ageHours = (Date.now() - new Date(found.order.createdAt).getTime()) / 3_600_000;
    const isExpired = Number.isFinite(ageHours) && ageHours > windowHours;

    let eligible = true;
    let reasonIfIneligible: string | null = null;
    if (found.order.paymentStatus !== 'pagado') {
      eligible = false;
      reasonIfIneligible = 'El ticket todavía no se encuentra pagado.';
    } else if (activeInv) {
      eligible = false;
      reasonIfIneligible =
        activeInv.invoiceKind === 'global'
          ? `Este ticket ya fue incluido en una Factura Global (UUID ${activeInv.uuid}). Solicita refacturación en caja.`
          : `Este ticket ya fue facturado anteriormente (UUID ${activeInv.uuid}).`;
    } else if (isExpired) {
      eligible = false;
      reasonIfIneligible = `La ventana de autofacturación (${windowHours} h) expiró para este ticket. Solicita asistencia en caja.`;
    }

    return {
      ticketToken: ticketToken.trim().toUpperCase(),
      orderId: found.order.id,
      orderFolio: found.order.folio,
      organizationId: found.organizationId,
      branchId: found.branchId,
      branchName: branch?.name ?? 'Sucursal',
      issuerRfc: cfg.issuerRfc,
      issuerName: cfg.issuerLegalName,
      subtotalCents,
      ivaCents,
      totalCents,
      eligible,
      alreadyInvoicedUuid: activeInv?.uuid ?? null,
      reasonIfIneligible,
    };
  }

  selfInvoiceByTicket(input: SelfInvoiceInput): CfdiInvoiceRecord {
    const found = this.findOrderByTicketToken(input.ticketToken);
    if (!found) {
      throw new NotFoundException({
        code: 'TICKET_TOKEN_INVALID',
        message: 'Código de ticket protegido inválido.',
      });
    }
    const cfg = this.ensureTaxpayerConfig(found.organizationId, found.branchId);
    const windowHours = Math.max(1, cfg.selfInvoiceWindowHours || 72);
    const ageHours = (Date.now() - new Date(found.order.createdAt).getTime()) / 3_600_000;
    if (Number.isFinite(ageHours) && ageHours > windowHours) {
      throw new ForbiddenException({
        code: 'TICKET_TOKEN_EXPIRED',
        message: `La ventana de autofacturación (${windowHours} h) expiró para este ticket.`,
      });
    }
    const systemSession = this.buildSystemSettlementSession(found.organizationId);
    const res = this.stampIndividualCfdi(systemSession, found.branchId, {
      orderId: found.order.id,
      recipientRfc: input.recipientRfc,
      recipientName: input.recipientName,
      recipientPostalCode: input.recipientPostalCode,
      recipientRegimenFiscal: input.recipientRegimenFiscal,
      usoCfdi: input.usoCfdi,
    });
    return res.invoice;
  }
}
