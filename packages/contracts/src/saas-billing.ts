export type SaasPlanCode = 'basico' | 'profesional' | 'premium_ia';

export type SaasModuleKey =
  | 'pos_mesas'
  | 'caja'
  | 'carta_qr'
  | 'inventario_simple'
  | 'kds'
  | 'recetas'
  | 'finanzas'
  | 'tienda'
  | 'reservas'
  | 'crm'
  | 'whatsapp_ia';

export type SubscriptionStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'grace_period'
  | 'canceled'
  | 'expired';

export interface SaasPlanQuotas {
  aiRunsMonthly: number;
  whatsappMessagesMonthly: number;
  cfdiStampsMonthly: number;
}

export interface SaasPlanVersion {
  id: string;
  code: SaasPlanCode;
  version: number;
  name: string;
  tagline: string;
  /** Precio mensual por sucursal en centavos MXN antes de IVA (editable) */
  monthlyPricePerBranchCents: number;
  /** No publicar precios ni activar excedentes automáticos sin aprobación */
  published: boolean;
  autoOverageEnabled: boolean;
  trialDays: number;
  modules: SaasModuleKey[];
  quotas: SaasPlanQuotas;
  updatedAt: string;
}

export interface SaasCoupon {
  code: string;
  label: string;
  percentOff?: number;
  fixedOffCents?: number;
  active: boolean;
}

export interface SaasSubscriptionRecord {
  id: string;
  organizationId: string;
  organizationName: string;
  planCode: SaasPlanCode;
  planVersionId: string;
  branchCount: number;
  status: SubscriptionStatus;
  trialEndsAt: string | null;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  gracePeriodEndsAt: string | null;
  couponCode: string | null;
  subtotalBeforeIvaCents: number;
  discountCents: number;
  netBeforeIvaCents: number;
  ivaCents: number;
  totalWithIvaCents: number;
  prorationCreditCents: number;
  prorationChargeCents: number;
  lastProrationSummary: string | null;
  paymentRetryCount: number;
  maxRetries: number;
  stripeCustomerId: string;
  stripeSubscriptionId: string;
  stripePortalUrl: string;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  /** Política de conservación de datos tras cancelación */
  dataRetentionUntil: string | null;
  /** Permisos opcionales sobrescritos por sucursal */
  branchModuleOverrides: Record<string, SaasModuleKey[]>;
  updatedAt: string;
}

export interface SaasUsageSummary {
  organizationId: string;
  periodLabel: string;
  aiRunsUsed: number;
  aiRunsQuota: number;
  whatsappMessagesUsed: number;
  whatsappMessagesQuota: number;
  cfdiStampsUsed: number;
  cfdiStampsQuota: number;
  overageBlocked: boolean;
}

export interface SaasBillingEvent {
  id: string;
  eventId: string;
  organizationId: string;
  type:
    | 'subscription.created'
    | 'invoice.paid'
    | 'invoice.payment_failed'
    | 'subscription.plan_changed'
    | 'subscription.trial_expired'
    | 'subscription.canceled'
    | 'subscription.reactivated';
  amountCents: number;
  detail: string;
  createdAt: string;
}

export interface PlatformSupportAccessGrant {
  id: string;
  organizationId: string;
  organizationName: string;
  grantedByAdminEmail: string;
  reason: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface PlatformIntegrationHealth {
  name: string;
  status: 'healthy' | 'sandbox' | 'degraded';
  detail: string;
}

export interface PlatformTenantSummary {
  organizationId: string;
  organizationName: string;
  slug: string;
  branchCount: number;
  subscription: SaasSubscriptionRecord;
  usage: SaasUsageSummary;
}

export interface GlobalPaymentGatewayConfig {
  stripeEnabled: boolean;
  stripeMode: 'test' | 'live';
  stripePublishableKey: string;
  hasStripeSecretKey: boolean;
  stripeSecretKeyMasked: string;
  hasStripeWebhookSecret: boolean;
  stripeWebhookSecretMasked: string;
  mercadoPagoEnabled: boolean;
  mercadoPagoMode: 'sandbox' | 'live';
  mercadoPagoPublicKey: string;
  hasMercadoPagoAccessToken: boolean;
  mercadoPagoAccessTokenMasked: string;
  hasMercadoPagoWebhookSecret: boolean;
  mercadoPagoWebhookSecretMasked: string;
  updatedAt: string;
}

export interface PlatformOverviewResponse {
  mrrBeforeIvaCents: number;
  activeRestaurants: number;
  trialingRestaurants: number;
  pastDueRestaurants: number;
  canceledRestaurants: number;
  churnRatePercent: number;
  estimatedMarginPercent: number;
  estimatedMarginCents: number;
  plans: SaasPlanVersion[];
  coupons: SaasCoupon[];
  tenants: PlatformTenantSummary[];
  integrationHealth: PlatformIntegrationHealth[];
  supportGrants: PlatformSupportAccessGrant[];
  billingEvents: SaasBillingEvent[];
  globalPaymentConfig?: GlobalPaymentGatewayConfig;
}

export const SAAS_DATA_RETENTION_POLICY = {
  activeShiftProtection:
    'Nunca se interrumpe el cierre de ventas activas ni el corte de caja en curso por impago.',
  gracePeriodDays: 7,
  readOnlyExportDaysAfterCancel: 30,
  totalRetentionDaysBeforePurge: 90,
  summary:
    'Ante impago se otorga un periodo de gracia de 7 días sin interrumpir cierres de caja activos. Tras cancelación, el restaurante conserva acceso de solo lectura y exportación completa en JSON/CSV durante 30 días, y los registros fiscales/auditoría se conservan cifrados 90 días antes de purga programada.',
} as const;
