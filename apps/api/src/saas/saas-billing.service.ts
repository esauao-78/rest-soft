import { currentBillingEvent, openStripe, sandboxClient, sandboxEnabled, verifyEvent, type SandboxSubscription } from './stripe-sandbox';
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
  SAAS_DATA_RETENTION_POLICY,
  SAAS_MODULE_CATALOG,
  type SubscriptionNotice,
  formatMxn,
  type GlobalPaymentGatewayConfig,
  type MercadoPagoQuote,
  type ModuleEntitlementSource,
  type PlatformOverviewResponse,
  type PlatformSupportAccessGrant,
  type SaasBillingEvent,
  type SaasCoupon,
  type SaasModuleEntitlement,
  type SaasModuleKey,
  type SaasPlanCode,
  type SaasPlanVersion,
  type SaasSubscriptionRecord,
  type SaasUsageSummary,
  type SessionContext,
} from '@mesa-norte/contracts';
import { testShortcutsAllowed } from '../common/runtime-env';
import { decryptValue, encryptValue } from '../common/data-cipher';
import { socialSecretNames } from '../crm/social.service';
import { emailLinkSecretName, mailjetSecretName } from '../crm/mailjet';
import { storeImageFiles } from '../store/store-images';
import { deleteInvoicingOf, planStampsUsed } from '../invoicing/invoicing-state';
import { TenantStoreService } from '../store/tenant-store.service';

export interface SelfServiceRegisterInput {
  restaurantName: string;
  city: string;
  ownerName: string;
  ownerEmail: string;
  planCode: SaasPlanCode;
  branchCount?: number;
  couponCode?: string;
}

export interface ChangeSubscriptionPlanInput {
  planCode: SaasPlanCode;
  branchCount?: number;
  couponCode?: string | null;
  remainingDaysInCycle?: number;
}

export interface StripeTestWebhookInput {
  eventId: string;
  organizationId: string;
  type:
    | 'invoice.paid'
    | 'invoice.payment_failed'
    | 'subscription.trial_expired'
    | 'customer.subscription.deleted';
  amountCents?: number;
}

export interface UpdatePlanPriceInput {
  monthlyPricePerBranchCents?: number;
  trialDays?: number;
  published?: boolean;
  autoOverageEnabled?: boolean;
  aiRunsMonthly?: number;
  whatsappMessagesMonthly?: number;
  cfdiStampsMonthly?: number;
  modules?: SaasModuleKey[];
}

export interface UpdateGlobalPaymentGatewayInput {
  stripeEnabled?: boolean;
  stripeMode?: 'test' | 'live';
  stripePublishableKey?: string;
  stripeSecretKey?: string;
  stripeWebhookSecret?: string;
  mercadoPagoEnabled?: boolean;
  mercadoPagoMode?: 'sandbox' | 'live';
  mercadoPagoPublicKey?: string;
  mercadoPagoAccessToken?: string;
  mercadoPagoWebhookSecret?: string;
  storePaymentsMode?: 'off' | 'test' | 'live';
  mercadoPagoAppId?: string;
  mercadoPagoClientSecret?: string;
}

export interface UpsertModuleEntitlementInput {
  organizationId: string;
  branchId?: string | null;
  moduleKey: SaasModuleKey;
  source: ModuleEntitlementSource;
  enabled: boolean;
  expiresAt?: string | null;
  monthlyAddonPriceCents?: number;
  consentRecorded?: boolean;
  reason?: string;
}

export interface GrantSupportAccessInput {
  organizationId: string;
  reason: string;
  durationMinutes?: number;
}

const DEFAULT_PLATFORM_ADMIN_EMAIL = 'admin@mesanorte.mx';
/** El panel global se vuelve a autenticar cada jornada */
const PLATFORM_SESSION_MS = 8 * 60 * 60 * 1000;
const PLATFORM_ADMIN_NAME = 'Dirección SaaS Restia';
const DEFAULT_PLATFORM_TEST_MFA_CODE = '654321';

function safeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Fuera de desarrollo local, /plataforma permanece cerrado sin contraseña y MFA propios. */
function assertPlatformCredentialsConfigured(): void {
  if (testShortcutsAllowed()) return;
  const password = process.env.PLATFORM_ADMIN_PASSWORD?.trim() ?? '';
  const mfaCode = process.env.PLATFORM_MFA_CODE?.trim() ?? '';
  if (
    password.length < 12 ||
    !/^\d{6}$/.test(mfaCode) ||
    mfaCode === DEFAULT_PLATFORM_TEST_MFA_CODE
  ) {
    throw new ForbiddenException(
      'El panel /plataforma está cerrado: configura en el servidor PLATFORM_ADMIN_PASSWORD (mínimo 12 caracteres) y PLATFORM_MFA_CODE (6 dígitos propios).',
    );
  }
}

@Injectable()
export class SaasBillingService {
  private readonly pendingMfaChallenges = new Map<
    string,
    { email: string; createdAt: number }
  >();
  private readonly activePlatformTokens = new Map<
    string,
    { email: string; fullName: string; verifiedAt: string }
  >();
  /** Caché de permisos de módulos por empresa/sucursal (invalidable en caliente y lista para Redis) */
  private readonly modulePermissionCache = new Map<
    string,
    { modules: SaasModuleKey[]; cachedAt: number }
  >();

  invalidatePermissionCache(organizationId?: string): void {
    if (!organizationId) {
      this.modulePermissionCache.clear();
      return;
    }
    for (const key of this.modulePermissionCache.keys()) {
      if (key.startsWith(`${organizationId}:`)) {
        this.modulePermissionCache.delete(key);
      }
    }
  }

  getEffectiveModules(organizationId: string, branchId?: string | null): SaasModuleKey[] {
    const cacheKey = `${organizationId}:${branchId ?? '*'}`;
    const cached = this.modulePermissionCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < 30_000) {
      return cached.modules;
    }

    const db = this.store.getRawDatabase();
    const sub = db.saasSubscriptionsByOrg[organizationId];
    const plan = sub
      ? this.getLatestPlanVersion(sub.planCode)
      : this.getLatestPlanVersion('basico');

    const activeSet = new Set<SaasModuleKey>(plan.modules);

    if (sub && branchId && Array.isArray(sub.branchModuleOverrides[branchId])) {
      for (const m of sub.branchModuleOverrides[branchId]!) {
        activeSet.add(m);
      }
    }

    const nowMs = Date.now();
    const entitlements = (db.saasModuleEntitlements ?? []).filter((e) => {
      if (e.organizationId !== organizationId) return false;
      if (e.branchId !== null && branchId && e.branchId !== branchId) return false;
      if (e.branchId !== null && !branchId) return false;
      if (e.expiresAt) {
        const expMs = Date.parse(e.expiresAt);
        if (Number.isFinite(expMs) && expMs < nowMs) return false;
      }
      return true;
    });

    // Primero empresa-global (branchId === null), luego overrides de sucursal
    const ordered = [
      ...entitlements.filter((e) => e.branchId === null),
      ...entitlements.filter((e) => e.branchId !== null),
    ];
    for (const ent of ordered) {
      if (ent.enabled) {
        activeSet.add(ent.moduleKey);
      } else {
        activeSet.delete(ent.moduleKey);
      }
    }

    const modules = Array.from(activeSet);
    this.modulePermissionCache.set(cacheKey, { modules, cachedAt: Date.now() });
    return modules;
  }

  assertModuleEnabled(
    organizationId: string,
    branchId: string | null,
    moduleKey: SaasModuleKey,
  ): void {
    const enabled = this.getEffectiveModules(organizationId, branchId);
    if (!enabled.includes(moduleKey)) {
      const def = SAAS_MODULE_CATALOG.find((m) => m.key === moduleKey);
      throw new ForbiddenException({
        code: 'MODULE_NOT_ENABLED',
        message: `El módulo «${def?.label ?? moduleKey}» no está habilitado en el plan o sucursal actual.`,
      });
    }
  }

  upsertModuleEntitlement(
    authHeader: string | undefined,
    input: UpsertModuleEntitlementInput,
  ): { entitlement: SaasModuleEntitlement; missingDependencies: SaasModuleKey[] } {
    const admin = this.assertPlatformAdmin(authHeader);
    const db = this.store.getRawDatabase();
    const org = db.organizations.find((o) => o.id === input.organizationId);
    if (!org) throw new NotFoundException('Empresa no encontrada.');

    const def = SAAS_MODULE_CATALOG.find((m) => m.key === input.moduleKey);
    if (!def) throw new BadRequestException(`Módulo desconocido: ${input.moduleKey}`);

    const addonPrice = Math.max(0, Math.round(Number(input.monthlyAddonPriceCents ?? 0)));
    if (input.source === 'addon' && addonPrice > 0 && !input.consentRecorded) {
      throw new BadRequestException(
        'No se puede cobrar un complemento sin registrar consentimiento explícito del cliente.',
      );
    }

    const branchId = input.branchId?.trim() || null;
    const currentEffective = this.getEffectiveModules(org.id, branchId);
    const missingDependencies = input.enabled
      ? def.dependsOn.filter((dep) => !currentEffective.includes(dep))
      : [];

    db.saasModuleEntitlements = db.saasModuleEntitlements ?? [];
    const nowIso = new Date().toISOString();
    const existingIdx = db.saasModuleEntitlements.findIndex(
      (e) =>
        e.organizationId === org.id &&
        e.branchId === branchId &&
        e.moduleKey === input.moduleKey,
    );

    const entitlement: SaasModuleEntitlement = {
      id:
        existingIdx !== -1
          ? db.saasModuleEntitlements[existingIdx]!.id
          : `ent-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: org.id,
      branchId,
      moduleKey: input.moduleKey,
      source: input.source,
      enabled: Boolean(input.enabled),
      expiresAt: input.expiresAt?.trim() || null,
      monthlyAddonPriceCents: addonPrice,
      consentRecorded: Boolean(input.consentRecorded),
      reason: (input.reason ?? '').trim() || `Asignación ${input.source} por superadmin`,
      updatedBy: admin.email,
      updatedAt: nowIso,
    };

    if (existingIdx !== -1) {
      db.saasModuleEntitlements[existingIdx] = entitlement;
    } else {
      db.saasModuleEntitlements.unshift(entitlement);
    }

    this.invalidatePermissionCache(org.id);
    this.store.persistAndAudit({
      organizationId: org.id,
      branchId,
      actorUserId: admin.email,
      actorName: admin.fullName,
      action: 'platform.module_entitlement.updated',
      targetType: 'saas_module_entitlement',
      targetId: entitlement.id,
      reason: `Módulo ${entitlement.moduleKey} ${entitlement.enabled ? 'habilitado' : 'deshabilitado'} (${entitlement.source}) sin alterar tarifas previas.`,
    });

    return { entitlement, missingDependencies };
  }

  deleteModuleEntitlement(
    authHeader: string | undefined,
    entitlementId: string,
  ): { deleted: boolean } {
    const admin = this.assertPlatformAdmin(authHeader);
    const db = this.store.getRawDatabase();
    db.saasModuleEntitlements = db.saasModuleEntitlements ?? [];
    const idx = db.saasModuleEntitlements.findIndex((e) => e.id === entitlementId);
    if (idx === -1) throw new NotFoundException('Excepción/complemento no encontrado.');
    const removed = db.saasModuleEntitlements[idx]!;
    db.saasModuleEntitlements.splice(idx, 1);

    this.invalidatePermissionCache(removed.organizationId);
    this.store.persistAndAudit({
      organizationId: removed.organizationId,
      branchId: removed.branchId,
      actorUserId: admin.email,
      actorName: admin.fullName,
      action: 'platform.module_entitlement.deleted',
      targetType: 'saas_module_entitlement',
      targetId: removed.id,
      reason: `Retirado ${removed.source} del módulo ${removed.moduleKey}.`,
    });
    return { deleted: true };
  }

  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
  ) {}

  private getLatestPlanVersion(code: SaasPlanCode): SaasPlanVersion {
    const db = this.store.getRawDatabase();
    const matches = db.saasPlans
      .filter((p) => p.code === code)
      .sort((a, b) => b.version - a.version);
    const plan = matches[0];
    if (!plan) {
      throw new NotFoundException(`No existe el plan ${code}.`);
    }
    return plan;
  }

  private calculatePricing(
    plan: SaasPlanVersion,
    branchCount: number,
    couponCode: string | null,
  ): {
    subtotalBeforeIvaCents: number;
    discountCents: number;
    netBeforeIvaCents: number;
    ivaCents: number;
    totalWithIvaCents: number;
    appliedCoupon: string | null;
  } {
    const safeBranches = Math.max(1, Math.round(branchCount));
    const subtotalBeforeIvaCents = plan.monthlyPricePerBranchCents * safeBranches;
    let discountCents = 0;
    let appliedCoupon: string | null = null;

    if (couponCode?.trim()) {
      const db = this.store.getRawDatabase();
      const coupon = db.saasCoupons.find(
        (c) => c.active && c.code.toUpperCase() === couponCode.trim().toUpperCase(),
      );
      if (!coupon) {
        throw new BadRequestException({
          code: 'INVALID_COUPON',
          message: `El cupón "${couponCode}" no existe o está inactivo.`,
        });
      }
      appliedCoupon = coupon.code;
      if (coupon.percentOff && coupon.percentOff > 0) {
        discountCents = Math.round((subtotalBeforeIvaCents * coupon.percentOff) / 100);
      } else if (coupon.fixedOffCents && coupon.fixedOffCents > 0) {
        discountCents = Math.min(subtotalBeforeIvaCents, coupon.fixedOffCents);
      }
    }

    const netBeforeIvaCents = Math.max(0, subtotalBeforeIvaCents - discountCents);
    const ivaCents = Math.round(netBeforeIvaCents * 0.16);
    const totalWithIvaCents = netBeforeIvaCents + ivaCents;
    return {
      subtotalBeforeIvaCents,
      discountCents,
      netBeforeIvaCents,
      ivaCents,
      totalWithIvaCents,
      appliedCoupon,
    };
  }

  // ==================== MERCADO PAGO (COBRO DE SUSCRIPCIONES) ====================

  mercadoPagoSecret(kind: 'access' | 'webhook'): string | null {
    const stored = this.store.getRawDatabase().encryptedPaymentSecrets?.[`global:mp:${kind}`];
    if (stored) return decryptValue('payments', stored);
    const fallback =
      kind === 'access'
        ? process.env.MERCADOPAGO_ACCESS_TOKEN
        : process.env.MERCADOPAGO_WEBHOOK_SECRET;
    return fallback?.trim() || null;
  }

  /** Activo en /plataforma y con todo lo necesario para cobrar y recibir avisos */
  mercadoPagoAvailable(): boolean {
    return (
      this.getGlobalPaymentConfigInternal().mercadoPagoEnabled &&
      Boolean(this.mercadoPagoSecret('access') && this.mercadoPagoSecret('webhook'))
    );
  }

  /** Datos de la aplicación con la que cada restaurante conecta su propia cuenta */
  storePaymentsApp(): { mode: 'off' | 'test' | 'live'; clientId: string; clientSecret: string } {
    const cfg = this.getGlobalPaymentConfigInternal();
    const stored =
      this.store.getRawDatabase().encryptedPaymentSecrets?.['global:mp:client-secret'];
    const clientId = cfg.mercadoPagoAppId ?? '';
    const clientSecret = stored ? (decryptValue('payments', stored) ?? '') : '';
    return {
      mode: clientId && clientSecret ? (cfg.storePaymentsMode ?? 'off') : 'off',
      clientId,
      clientSecret,
    };
  }

  quoteSubscription(
    planCode: SaasPlanCode,
    branchCount: number | undefined,
    couponCode: string | null | undefined,
  ): MercadoPagoQuote {
    const plan = this.getLatestPlanVersion(planCode);
    const branches = Number(branchCount ?? 1);
    if (!Number.isInteger(branches) || branches < 1 || branches > 50) {
      throw new BadRequestException('Indica entre 1 y 50 sucursales.');
    }
    const { appliedCoupon, ...amounts } = this.calculatePricing(plan, branches, couponCode ?? null);
    return {
      planCode: plan.code,
      planVersionId: plan.id,
      planName: plan.name,
      branchCount: branches,
      couponCode: appliedCoupon,
      ...amounts,
    };
  }

  applyQuote(sub: SaasSubscriptionRecord, quote: MercadoPagoQuote): void {
    const { planName: _planName, ...values } = quote;
    if (sub.planCode !== quote.planCode || sub.branchCount !== quote.branchCount) {
      sub.lastProrationSummary = null;
    }
    Object.assign(sub, values);
    this.invalidatePermissionCache(sub.organizationId);
  }

  /** Lo que ya no se paga termina solo, sin depender de otro aviso */
  private closeIfEnded(sub: SaasSubscriptionRecord): void {
    const now = Date.now();
    const unpaidTrial =
      !sub.mercadoPago?.lastPaidAt &&
      Boolean(sub.trialEndsAt) &&
      now >= Date.parse(sub.trialEndsAt!);
    if (!sub.mercadoPago?.lastPaidAt && !unpaidTrial) return;
    // Sin forma de pagar en línea nadie pierde acceso por no haber pagado
    if (unpaidTrial && !this.mercadoPagoAvailable()) return;
    if (unpaidTrial && sub.status === 'trialing') {
      // Los días cuentan desde que se detecta: una prueba vencida hace meses también los recibe
      sub.status = 'grace_period';
      sub.gracePeriodEndsAt = new Date(
        now + SAAS_DATA_RETENTION_POLICY.gracePeriodDays * 86400000,
      ).toISOString();
    } else if (
      sub.status === 'active' &&
      sub.cancelAtPeriodEnd &&
      now >= Date.parse(sub.currentPeriodEnd)
    ) {
      sub.status = 'canceled';
      sub.dataRetentionUntil = new Date(
        now + SAAS_DATA_RETENTION_POLICY.totalRetentionDaysBeforePurge * 86400000,
      ).toISOString();
    } else if (
      sub.status === 'grace_period' &&
      sub.gracePeriodEndsAt &&
      now >= Date.parse(sub.gracePeriodEndsAt)
    ) {
      sub.status = 'expired';
    } else {
      return;
    }
    sub.updatedAt = new Date(now).toISOString();
    this.store.persistAndAudit();
  }

  isBlocked(organizationId: string): boolean {
    const { status } = this.getOrganizationSubscription(organizationId);
    return status === 'expired' || status === 'canceled';
  }

  /** Aviso de pago que acompaña a la sesión; null cuando no hay nada que atender */
  getSubscriptionNotice(organizationId: string): SubscriptionNotice | null {
    const sub = this.getOrganizationSubscription(organizationId);
    if (sub.status === 'expired' || sub.status === 'canceled') {
      return { kind: 'bloqueado', endsAt: null };
    }
    if (sub.status === 'grace_period') return { kind: 'gracia', endsAt: sub.gracePeriodEndsAt };
    if (
      sub.status === 'trialing' &&
      sub.trialEndsAt &&
      Date.parse(sub.trialEndsAt) - Date.now() <= 5 * 86400000 &&
      this.mercadoPagoAvailable()
    ) {
      return { kind: 'prueba', endsAt: sub.trialEndsAt };
    }
    return null;
  }

  // ==================== LANDING PÚBLICA Y ALTA AUTOSERVICIO ====================

  getPublicPlansAndPolicy(): {
    plans: SaasPlanVersion[];
    coupons: SaasCoupon[];
    policy: typeof SAAS_DATA_RETENTION_POLICY;
    pricingNotice: string;
  } {
    const db = this.store.getRawDatabase();
    const latestByCode = (['basico', 'profesional', 'premium_ia'] as SaasPlanCode[]).map(
      (code) => this.getLatestPlanVersion(code),
    );
    return {
      plans: latestByCode,
      coupons: db.saasCoupons.filter((c) => c.active),
      policy: SAAS_DATA_RETENTION_POLICY,
      pricingNotice:
        'Valores iniciales editables en MXN mensuales por sucursal antes de IVA. Precios en modo de prueba (sin publicación comercial ni excedentes automáticos activos sin aprobación).',
    };
  }

  registerSelfService(input: SelfServiceRegisterInput): {
    organizationId: string;
    branchId: string;
    ownerEmail: string;
    subscription: SaasSubscriptionRecord;
    loginHint: string;
  } {
    const name = input.restaurantName?.trim();
    const city = input.city?.trim() || 'Mazatlán, Sin.';
    const ownerName = input.ownerName?.trim();
    const ownerEmail = input.ownerEmail?.trim().toLowerCase();

    if (!name || name.length < 3) {
      throw new BadRequestException('Ingresa el nombre del restaurante (mínimo 3 caracteres).');
    }
    if (!ownerName || ownerName.length < 3) {
      throw new BadRequestException('Ingresa el nombre completo del responsable.');
    }
    if (!ownerEmail || !ownerEmail.includes('@')) {
      throw new BadRequestException('Ingresa un correo electrónico válido.');
    }

    const db = this.store.getRawDatabase();
    if (db.users.some((u) => u.email.toLowerCase() === ownerEmail)) {
      throw new ConflictException(
        'Ya existe una cuenta registrada con ese correo electrónico.',
      );
    }

    const plan = this.getLatestPlanVersion(input.planCode ?? 'profesional');
    const branchCount = Math.max(1, Math.min(20, Math.round(input.branchCount ?? 1)));
    const pricing = this.calculatePricing(plan, branchCount, input.couponCode ?? null);

    const slug =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || `rest-${Date.now()}`;
    const orgId = `org-${slug}-${Date.now().toString(36).slice(-4)}`;
    const branchId = `branch-${slug}-1`;
    const userId = `user-${Date.now().toString(36)}`;
    const now = new Date();
    const nowIso = now.toISOString();
    const trialEnd = new Date(now.getTime() + plan.trialDays * 24 * 60 * 60 * 1000).toISOString();

    db.organizations.push({
      id: orgId,
      externalOrgId: `clerk_${orgId}`,
      name,
      slug,
      timezone: 'America/Mazatlan',
    });
    db.branches.push({
      id: branchId,
      organizationId: orgId,
      name: 'Sucursal Matriz',
      city,
      timezone: 'America/Mazatlan',
      scheduleSummary: 'Lun–Dom 12:00–23:00',
    });
    db.users.push({
      id: userId,
      email: ownerEmail,
      fullName: ownerName,
    });
    db.memberships.push({
      membershipId: `mem-${orgId}-owner`,
      organizationId: orgId,
      userId,
      email: ownerEmail,
      fullName: ownerName,
      role: 'owner',
      status: 'active',
      branchIds: [branchId],
      revokedAt: null,
    });

    const sub: SaasSubscriptionRecord = {
      id: `sub-${orgId}`,
      organizationId: orgId,
      organizationName: name,
      planCode: plan.code,
      planVersionId: plan.id,
      branchCount,
      status: 'trialing',
      trialEndsAt: trialEnd,
      currentPeriodStart: nowIso,
      currentPeriodEnd: trialEnd,
      gracePeriodEndsAt: null,
      couponCode: pricing.appliedCoupon,
      subtotalBeforeIvaCents: pricing.subtotalBeforeIvaCents,
      discountCents: pricing.discountCents,
      netBeforeIvaCents: pricing.netBeforeIvaCents,
      ivaCents: pricing.ivaCents,
      totalWithIvaCents: pricing.totalWithIvaCents,
      prorationCreditCents: 0,
      prorationChargeCents: 0,
      lastProrationSummary: `Prueba gratuita de ${plan.trialDays} días iniciada (Stripe modo prueba).`,
      paymentRetryCount: 0,
      maxRetries: 3,
      stripeCustomerId: `cus_test_${orgId}`,
      stripeSubscriptionId: `sub_test_${orgId}`,
      stripePortalUrl: `https://billing.stripe.com/p/session/test_${orgId}`,
      cancelAtPeriodEnd: false,
      canceledAt: null,
      dataRetentionUntil: null,
      branchModuleOverrides: {},
      updatedAt: nowIso,
    };

    db.saasSubscriptionsByOrg[orgId] = sub;
    db.saasBillingEvents.push({
      id: `sbe-${Date.now()}`,
      eventId: `evt_signup_${orgId}`,
      organizationId: orgId,
      type: 'subscription.created',
      amountCents: 0,
      detail: `Alta autoservicio ${name} en plan ${plan.name} (${branchCount} sucursal(es), prueba ${plan.trialDays} días).`,
      createdAt: nowIso,
    });

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: userId,
      actorName: ownerName,
      action: 'saas.self_service_registered',
      targetType: 'saas_subscription',
      targetId: sub.id,
      reason: `Alta autoservicio con prueba de ${plan.trialDays} días en plan ${plan.name}.`,
    });

    return {
      organizationId: orgId,
      branchId,
      ownerEmail,
      subscription: sub,
      loginHint: `Ya puedes iniciar sesión en /acceso ingresando ${ownerEmail}.`,
    };
  }

  // ==================== PERMISOS DE MÓDULOS Y MEDICIÓN DE CONSUMO ====================

  getOrganizationSubscription(organizationId: string): SaasSubscriptionRecord {
    const db = this.store.getRawDatabase();
    let sub = db.saasSubscriptionsByOrg[organizationId];
    if (!sub) {
      const org = db.organizations.find((o) => o.id === organizationId);
      const plan = this.getLatestPlanVersion('basico');
      const pricing = this.calculatePricing(plan, 1, null);
      const nowIso = new Date().toISOString();
      sub = {
        id: `sub-${organizationId}`,
        organizationId,
        organizationName: org?.name ?? organizationId,
        planCode: plan.code,
        planVersionId: plan.id,
        branchCount: 1,
        status: 'active',
        trialEndsAt: null,
        currentPeriodStart: nowIso,
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000).toISOString(),
        gracePeriodEndsAt: null,
        couponCode: null,
        subtotalBeforeIvaCents: pricing.subtotalBeforeIvaCents,
        discountCents: pricing.discountCents,
        netBeforeIvaCents: pricing.netBeforeIvaCents,
        ivaCents: pricing.ivaCents,
        totalWithIvaCents: pricing.totalWithIvaCents,
        prorationCreditCents: 0,
        prorationChargeCents: 0,
        lastProrationSummary: null,
        paymentRetryCount: 0,
        maxRetries: 3,
        stripeCustomerId: `cus_test_${organizationId}`,
        stripeSubscriptionId: `sub_test_${organizationId}`,
        stripePortalUrl: `https://billing.stripe.com/p/session/test_${organizationId}`,
        cancelAtPeriodEnd: false,
        canceledAt: null,
        dataRetentionUntil: null,
        branchModuleOverrides: {},
        updatedAt: nowIso,
      };
      db.saasSubscriptionsByOrg[organizationId] = sub;
      this.store.persistAndAudit();
    }
    this.closeIfEnded(sub);
    return sub;
  }

  getAllowedModules(organizationId: string, branchId?: string): SaasModuleKey[] {
    const sub = this.getOrganizationSubscription(organizationId);
    if (branchId && sub.branchModuleOverrides[branchId]?.length) {
      return sub.branchModuleOverrides[branchId];
    }
    const plan = this.getLatestPlanVersion(sub.planCode);
    return plan.modules;
  }

  /**
   * Valida en backend que el plan de la empresa (y sucursal) autorice el módulo.
   * Nunca interrumpe el cierre de ventas activas ni caja por impago (`past_due` / `grace_period`).
   */
  assertModuleEntitled(
    organizationId: string,
    branchId: string,
    moduleKey: SaasModuleKey,
  ): void {
    const sub = this.getOrganizationSubscription(organizationId);
    const plan = this.getLatestPlanVersion(sub.planCode);
    const allowedModules = this.getAllowedModules(organizationId, branchId);

    if (!allowedModules.includes(moduleKey)) {
      throw new ForbiddenException({
        code: 'PLAN_MODULE_LOCKED',
        message: `Tu plan actual (${plan.name}) no incluye el módulo "${moduleKey}". Actualiza tu suscripción en /administracion/suscripcion para habilitarlo.`,
      });
    }

    // Protección de cierre de ventas activas ante impago: POS y Caja nunca se bloquean en grace_period/past_due
    const isCoreSalesClose = moduleKey === 'pos_mesas' || moduleKey === 'caja';
    if (
      (sub.status === 'canceled' || sub.status === 'expired') &&
      !isCoreSalesClose
    ) {
      throw new ForbiddenException({
        code: 'SUBSCRIPTION_INACTIVE',
        message:
          'Tu suscripción está vencida o cancelada. Conservas acceso de solo lectura para exportar datos y puedes reactivar en /administracion/suscripcion.',
      });
    }
  }

  getOrganizationUsage(organizationId: string): SaasUsageSummary {
    const db = this.store.getRawDatabase();
    const sub = this.getOrganizationSubscription(organizationId);
    const plan = this.getLatestPlanVersion(sub.planCode);
    const orgBranches = db.branches
      .filter((b) => b.organizationId === organizationId)
      .map((b) => b.id);

    const today = new Date();
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1).toISOString();
    let aiRunsUsed = 0;
    let whatsappMessagesUsed = 0;
    for (const bId of orgBranches) {
      // Un crédito = una respuesta del mes pagada por Restia; las claves propias no cuentan
      aiRunsUsed += (db.aiUsageMetricsByBranch[bId] ?? []).filter(
        (m) => m.keySource === 'restia' && m.createdAt >= monthStart,
      ).length;
      const convs = db.whatsappConversationsByBranch[bId] ?? [];
      for (const c of convs) {
        whatsappMessagesUsed += c.messages.length;
      }
    }
    const cfdiStampsUsed = (db.cfdiInvoicesByOrg[organizationId] ?? []).filter(
      (i) => i.scope === 'restaurant_to_guest' && i.status === 'timbrado',
    ).length + planStampsUsed(db, organizationId);

    const aiRunsQuota = plan.quotas.aiRunsMonthly * sub.branchCount;
    const whatsappMessagesQuota = plan.quotas.whatsappMessagesMonthly * sub.branchCount;
    const cfdiStampsQuota = plan.quotas.cfdiStampsMonthly * sub.branchCount;

    const overageBlocked =
      !plan.autoOverageEnabled &&
      ((aiRunsQuota > 0 && aiRunsUsed >= aiRunsQuota) ||
        (whatsappMessagesQuota > 0 && whatsappMessagesUsed >= whatsappMessagesQuota) ||
        (cfdiStampsQuota > 0 && cfdiStampsUsed >= cfdiStampsQuota));

    return {
      organizationId,
      periodLabel: today.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' }),
      aiRunsUsed,
      aiRunsQuota,
      aiOverageAllowed: plan.autoOverageEnabled,
      whatsappMessagesUsed,
      whatsappMessagesQuota,
      cfdiStampsUsed,
      cfdiStampsQuota,
      overageBlocked,
    };
  }

  // ==================== PORTAL DEL CLIENTE (DUEÑO DEL RESTAURANTE) ====================

  getTenantBillingOverview(session: SessionContext) {
    const db = this.store.getRawDatabase();
    const orgId = session.organization.id;
    const subscription = this.getOrganizationSubscription(orgId);
    const usage = this.getOrganizationUsage(orgId);
    const plans = (['basico', 'profesional', 'premium_ia'] as SaasPlanCode[]).map((c) =>
      this.getLatestPlanVersion(c),
    );
    const events = db.saasBillingEvents
      .filter((e) => e.organizationId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      subscription,
      usage,
      stripeSandbox: sandboxEnabled(),
      stripeSimulator: process.env.NODE_ENV !== 'production' && !sandboxEnabled() && session.role === 'owner' && !(subscription as SandboxSubscription).sandbox?.attempt,
      stripeLinked: Boolean((subscription as SandboxSubscription).sandbox?.subscription),
      stripeLocked: Boolean((subscription as SandboxSubscription).sandbox?.attempt),
      mercadoPagoAvailable: this.mercadoPagoAvailable(),
      plans,
      coupons: db.saasCoupons.filter((c) => c.active),
      events,
      policy: SAAS_DATA_RETENTION_POLICY,
    };
  }

  changePlan(
    session: SessionContext,
    input: ChangeSubscriptionPlanInput,
  ): { subscription: SaasSubscriptionRecord } {
    if (session.role !== 'owner' && session.role !== 'manager') {
      throw new ForbiddenException('Solo el dueño o gerente puede modificar la suscripción.');
    }
    const db = this.store.getRawDatabase();
    const sub = this.getOrganizationSubscription(session.organization.id);
    this.assertLocalBilling(sub);
    this.assertPaidChange();
    const newPlan = this.getLatestPlanVersion(input.planCode);
    const nextBranches = Math.max(
      1,
      Math.min(50, Math.round(input.branchCount ?? sub.branchCount)),
    );
    const nextCoupon =
      input.couponCode === undefined ? sub.couponCode : input.couponCode;
    const pricing = this.calculatePricing(newPlan, nextBranches, nextCoupon);

    // Prorrateo explícito basado en días restantes del ciclo de 30 días
    const remainingDays = Math.max(
      1,
      Math.min(30, Math.round(input.remainingDaysInCycle ?? 15)),
    );
    const prorationCreditCents = Math.round((sub.netBeforeIvaCents * remainingDays) / 30);
    const prorationChargeCents = Math.round(
      (pricing.netBeforeIvaCents * remainingDays) / 30,
    );
    const prorationDeltaCents = prorationChargeCents - prorationCreditCents;
    const nowIso = new Date().toISOString();

    sub.planCode = newPlan.code;
    sub.planVersionId = newPlan.id;
    sub.branchCount = nextBranches;
    sub.couponCode = pricing.appliedCoupon;
    sub.subtotalBeforeIvaCents = pricing.subtotalBeforeIvaCents;
    sub.discountCents = pricing.discountCents;
    sub.netBeforeIvaCents = pricing.netBeforeIvaCents;
    sub.ivaCents = pricing.ivaCents;
    sub.totalWithIvaCents = pricing.totalWithIvaCents;
    sub.prorationCreditCents = prorationCreditCents;
    sub.prorationChargeCents = prorationChargeCents;
    sub.lastProrationSummary = `Cambio a ${newPlan.name} (${nextBranches} sucursal(es), ${remainingDays}/30 días restantes): crédito ${formatMxn(prorationCreditCents)} vs cargo ${formatMxn(prorationChargeCents)} → ajuste neto ${formatMxn(prorationDeltaCents)} antes de IVA.`;
    sub.updatedAt = nowIso;

    db.saasBillingEvents.push({
      id: `sbe-${Date.now()}`,
      eventId: `evt_plan_change_${sub.organizationId}_${Date.now()}`,
      organizationId: sub.organizationId,
      type: 'subscription.plan_changed',
      amountCents: Math.max(0, prorationDeltaCents),
      detail: sub.lastProrationSummary,
      createdAt: nowIso,
    });

    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: null,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'saas.plan.changed',
      targetType: 'saas_subscription',
      targetId: sub.id,
      reason: sub.lastProrationSummary,
    });

    return { subscription: sub };
  }

  cancelSubscription(
    session: SessionContext,
    immediate = false,
  ): { subscription: SaasSubscriptionRecord } {
    if (session.role !== 'owner') {
      throw new ForbiddenException('Solo el dueño puede cancelar la suscripción.');
    }
    const db = this.store.getRawDatabase();
    const sub = this.getOrganizationSubscription(session.organization.id);
    this.assertLocalBilling(sub);
    const now = new Date();
    const nowIso = now.toISOString();
    const retentionUntil = new Date(
      now.getTime() + SAAS_DATA_RETENTION_POLICY.totalRetentionDaysBeforePurge * 86400000,
    ).toISOString();

    sub.cancelAtPeriodEnd = !immediate;
    sub.canceledAt = nowIso;
    sub.dataRetentionUntil = retentionUntil;
    if (immediate) {
      sub.status = 'canceled';
    }
    sub.updatedAt = nowIso;

    db.saasBillingEvents.push({
      id: `sbe-${Date.now()}`,
      eventId: `evt_cancel_${sub.organizationId}_${Date.now()}`,
      organizationId: sub.organizationId,
      type: 'subscription.canceled',
      amountCents: 0,
      detail: immediate
        ? `Suscripción cancelada de inmediato. Datos conservados hasta ${retentionUntil.slice(0, 10)}.`
        : `Cancelación programada al fin del periodo (${sub.currentPeriodEnd.slice(0, 10)}).`,
      createdAt: nowIso,
    });

    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: null,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'saas.subscription.canceled',
      targetType: 'saas_subscription',
      targetId: sub.id,
      reason: immediate ? 'Cancelación inmediata' : 'Cancelación al final del periodo',
    });

    return { subscription: sub };
  }

  reactivateSubscription(session: SessionContext): {
    subscription: SaasSubscriptionRecord;
  } {
    if (session.role !== 'owner') {
      throw new ForbiddenException('Solo el dueño puede reactivar la suscripción.');
    }
    const db = this.store.getRawDatabase();
    const sub = this.getOrganizationSubscription(session.organization.id);
    this.assertLocalBilling(sub);
    this.assertPaidChange();
    const nowIso = new Date().toISOString();

    sub.status = 'active';
    sub.cancelAtPeriodEnd = false;
    sub.canceledAt = null;
    sub.gracePeriodEndsAt = null;
    sub.paymentRetryCount = 0;
    sub.dataRetentionUntil = null;
    sub.updatedAt = nowIso;

    db.saasBillingEvents.push({
      id: `sbe-${Date.now()}`,
      eventId: `evt_reactivate_${sub.organizationId}_${Date.now()}`,
      organizationId: sub.organizationId,
      type: 'subscription.reactivated',
      amountCents: sub.totalWithIvaCents,
      detail: `Suscripción reactivada en plan ${sub.planCode} (${sub.branchCount} sucursal(es)).`,
      createdAt: nowIso,
    });

    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: null,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'saas.subscription.reactivated',
      targetType: 'saas_subscription',
      targetId: sub.id,
      reason: 'Reactivación desde portal del cliente',
    });

    return { subscription: sub };
  }

  exportTenantData(session: SessionContext) {
    const db = this.store.getRawDatabase();
    const orgId = session.organization.id;
    const branches = db.branches.filter((b) => b.organizationId === orgId);
    const orders = branches.flatMap((b) => db.ordersByBranch[b.id] ?? []);
    const invoices = db.cfdiInvoicesByOrg[orgId] ?? [];
    const customers = db.customersByOrg[orgId] ?? [];

    return {
      exportedAt: new Date().toISOString(),
      organization: session.organization,
      retentionPolicy: SAAS_DATA_RETENTION_POLICY,
      counts: {
        branches: branches.length,
        orders: orders.length,
        customers: customers.length,
        invoices: invoices.length,
      },
      data: {
        branches,
        customers,
        invoices,
      },
    };
  }

  // ==================== WEBHOOK STRIPE BILLING (MODO PRUEBA) ====================

  async openSandbox(session: SessionContext, action: string) {
    if (session.role !== 'owner') throw new ForbiddenException('Solo el dueño puede abrir Stripe.');
    const sub = this.getOrganizationSubscription(session.organization.id);
    return openStripe(sandboxClient(), sub, action, () => this.store.persistAndAudit());
  }

  private assertLocalBilling(sub: SandboxSubscription) {
    if (sub.mercadoPago && sub.mercadoPago.status !== 'cancelled') {
      throw new ConflictException('Tu suscripción se administra con Mercado Pago.');
    }
    if (sub.sandbox?.attempt || sub.sandbox?.subscription) {
      throw new ConflictException('Gestiona la suscripción en Stripe mientras exista un Checkout o contrato vinculado.');
    }
  }

  /** Con cobro activo, ningún plan se cambia ni se reactiva sin pagar */
  private assertPaidChange() {
    if (this.mercadoPagoAvailable()) {
      throw new ConflictException('Para cambiar o reactivar tu plan, paga con Mercado Pago.');
    }
  }

  simulateStripe(session: SessionContext, input: StripeTestWebhookInput) {
    if (process.env.NODE_ENV === 'production' || sandboxEnabled() ||
        session.role !== 'owner' || input.organizationId !== session.organization.id) {
      throw new ForbiddenException('Simulador no disponible.');
    }
    this.assertLocalBilling(this.getOrganizationSubscription(session.organization.id));
    return this.processStripeTestWebhook({ ...input, eventId: 'sim:' + session.organization.id + ':' + input.eventId });
  }

  async receiveStripe(raw?: Buffer, signature?: string) {
    const client = sandboxClient();
    const event = verifyEvent(client, raw, signature);
    const db = this.store.getRawDatabase();
    if (db.processedStripeEventIds[event.id]) return { received: true };
    const result = await currentBillingEvent(client, event);
    if (!result || db.processedStripeEventIds[event.id]) return { received: true };
    const { remote, customer, invoice } = result;
    const org = remote.metadata.restia_org!;
    const sub: SandboxSubscription | undefined = db.saasSubscriptionsByOrg[org];
    const state = sub?.sandbox;
    if (!sub || !state || state.customer !== customer || state.attempt !== remote.metadata.restia_attempt ||
        (state.subscription && state.subscription !== remote.id)) return { received: true };
    state.subscription = sub.stripeSubscriptionId = remote.id;
    delete state.checkout;
    const item = remote.items.data[0];
    if (item) {
      sub.currentPeriodStart = new Date(item.current_period_start * 1000).toISOString();
      sub.currentPeriodEnd = new Date(item.current_period_end * 1000).toISOString();
    }
    sub.cancelAtPeriodEnd = remote.cancel_at_period_end;
    if (remote.status === 'canceled' || remote.status === 'incomplete_expired') {
      delete state.attempt;
      delete state.subscription;
      this.processStripeTestWebhook({ organizationId: org, eventId: event.id, type: 'customer.subscription.deleted' });
    } else if (invoice && (event.type === 'invoice.paid' || event.type === 'invoice.payment_failed')) {
      this.processStripeTestWebhook({ organizationId: org, eventId: event.id, type: event.type,
        amountCents: event.type === 'invoice.paid' ? invoice.amount_paid : invoice.amount_due }, true);
    } else {
      db.processedStripeEventIds[event.id] = { type: event.type, receivedAt: new Date().toISOString() };
      this.store.persistAndAudit();
    }
    return { received: true };
  }

  private processStripeTestWebhook(input: StripeTestWebhookInput, fromStripe = false): {
    duplicateIgnored: boolean;
    subscription: SaasSubscriptionRecord;
    event: SaasBillingEvent | null;
    detail: string;
  } {
    const db = this.store.getRawDatabase();
    const sub = this.getOrganizationSubscription(input.organizationId);

    // Deduplicación estricta: un webhook duplicado NUNCA duplica licencias ni eventos
    if (db.processedStripeEventIds[input.eventId]) {
      return {
        duplicateIgnored: true,
        subscription: sub,
        event: null,
        detail: `Webhook Stripe duplicado (${input.eventId}) ignorado idempotentemente sin duplicar licencias.`,
      };
    }

    const now = new Date();
    const nowIso = now.toISOString();
    let eventType: SaasBillingEvent['type'] = 'invoice.paid';
    let detail = '';

    if (input.type === 'invoice.paid') {
      sub.status = 'active';
      sub.paymentRetryCount = 0;
      sub.gracePeriodEndsAt = null;
      sub.trialEndsAt = null;
      if (!fromStripe) {
        sub.cancelAtPeriodEnd = false;
        sub.currentPeriodStart = nowIso;
        sub.currentPeriodEnd = new Date(now.getTime() + 30 * 86400000).toISOString();
      }
      eventType = 'invoice.paid';
      detail = `Pago Stripe modo prueba confirmado (${formatMxn(input.amountCents ?? sub.totalWithIvaCents)}). Suscripción activa/renovada.`;
    } else if (input.type === 'invoice.payment_failed') {
      sub.paymentRetryCount += 1;
      sub.status = 'grace_period';
      if (!sub.gracePeriodEndsAt) {
        sub.gracePeriodEndsAt = new Date(
          now.getTime() + SAAS_DATA_RETENTION_POLICY.gracePeriodDays * 86400000,
        ).toISOString();
      }
      eventType = 'invoice.payment_failed';
      detail = `Intento de cobro #${sub.paymentRetryCount}/${sub.maxRetries} fallido. Periodo de gracia activo hasta ${sub.gracePeriodEndsAt.slice(0, 10)}; los turnos y cierres de caja activos NO se interrumpen.`;
    } else if (input.type === 'subscription.trial_expired') {
      sub.status = 'expired';
      sub.trialEndsAt = nowIso;
      eventType = 'subscription.trial_expired';
      detail = 'Periodo de prueba de 14 días expirado. Pendiente de suscripción activa.';
    } else if (input.type === 'customer.subscription.deleted') {
      sub.status = 'canceled';
      sub.canceledAt = nowIso;
      sub.dataRetentionUntil = new Date(
        now.getTime() + SAAS_DATA_RETENTION_POLICY.totalRetentionDaysBeforePurge * 86400000,
      ).toISOString();
      eventType = 'subscription.canceled';
      detail = 'Suscripción cancelada por webhook Stripe modo prueba.';
    }

    sub.updatedAt = nowIso;
    const event: SaasBillingEvent = {
      id: `sbe-${Date.now()}-${db.saasBillingEvents.length + 1}`,
      eventId: input.eventId,
      organizationId: sub.organizationId,
      type: eventType,
      amountCents: input.amountCents ?? sub.totalWithIvaCents,
      detail,
      createdAt: nowIso,
    };

    db.saasBillingEvents.push(event);
    db.processedStripeEventIds[input.eventId] = {
      type: input.type,
      receivedAt: nowIso,
    };
    this.store.persistAndAudit();

    return {
      duplicateIgnored: false,
      subscription: sub,
      event,
      detail,
    };
  }

  // ==================== PANEL /PLATAFORMA SEPARADO CON MFA ====================

  platformLoginStart(email: string, password: string): {
    challengeId: string;
    mfaRequired: true;
    hint: string;
  } {
    assertPlatformCredentialsConfigured();
    const configuredEmail = (
      process.env.PLATFORM_ADMIN_EMAIL || DEFAULT_PLATFORM_ADMIN_EMAIL
    )
      .trim()
      .toLowerCase();
    const configuredPassword = process.env.PLATFORM_ADMIN_PASSWORD?.trim() || '';
    const cleanEmail = email?.trim().toLowerCase();

    const emailOk = Boolean(cleanEmail) && safeStringEqual(cleanEmail, configuredEmail);
    const passwordOk = configuredPassword
      ? Boolean(password) && safeStringEqual(password, configuredPassword)
      : Boolean(password) && password.length >= 4;

    if (!emailOk || !passwordOk) {
      throw new UnauthorizedException(
        'Credenciales de propietario SaaS inválidas. Los dueños de restaurantes nunca tienen acceso a /plataforma.',
      );
    }
    const challengeId = `mfa-${crypto.randomBytes(8).toString('hex')}`;
    this.pendingMfaChallenges.set(challengeId, {
      email: cleanEmail,
      createdAt: Date.now(),
    });
    const isCustomMfa = Boolean(process.env.PLATFORM_MFA_CODE?.trim());
    return {
      challengeId,
      mfaRequired: true,
      hint: isCustomMfa
        ? 'Ingresa tu código MFA privado de 6 dígitos.'
        : 'Ingresa el código MFA de 6 dígitos (654321 en entorno local de pruebas).',
    };
  }

  platformVerifyMfa(challengeId: string, mfaCode: string): {
    platformToken: string;
    admin: { email: string; fullName: string; mfaVerified: true };
  } {
    assertPlatformCredentialsConfigured();
    const challenge = this.pendingMfaChallenges.get(challengeId);
    if (!challenge) {
      throw new UnauthorizedException('Desafío MFA inválido o expirado.');
    }
    const expectedMfa = (
      process.env.PLATFORM_MFA_CODE || DEFAULT_PLATFORM_TEST_MFA_CODE
    ).trim();
    if (!safeStringEqual(mfaCode.trim(), expectedMfa)) {
      throw new UnauthorizedException('Código MFA incorrecto.');
    }
    this.pendingMfaChallenges.delete(challengeId);
    const platformToken = `platform_${crypto.randomBytes(16).toString('hex')}`;
    this.activePlatformTokens.set(platformToken, {
      email: challenge.email,
      fullName: PLATFORM_ADMIN_NAME,
      verifiedAt: new Date().toISOString(),
    });
    return {
      platformToken,
      admin: {
        email: challenge.email,
        fullName: PLATFORM_ADMIN_NAME,
        mfaVerified: true,
      },
    };
  }

  assertPlatformAdmin(authHeader?: string): { email: string; fullName: string } {
    const token = (authHeader ?? '').replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      throw new UnauthorizedException('Autenticación MFA de /plataforma requerida.');
    }
    if (!token.startsWith('platform_')) {
      throw new ForbiddenException({
        code: 'PLATFORM_ACCESS_DENIED',
        message:
          'Acceso denegado: un dueño o usuario de restaurante nunca puede acceder al panel global /plataforma.',
      });
    }
    const admin = this.activePlatformTokens.get(token);
    if (!admin || Date.now() - Date.parse(admin.verifiedAt) > PLATFORM_SESSION_MS) {
      this.activePlatformTokens.delete(token);
      throw new UnauthorizedException('Sesión MFA de /plataforma inválida o expirada.');
    }
    return admin;
  }

  getPlatformOverview(authHeader?: string): PlatformOverviewResponse {
    this.assertPlatformAdmin(authHeader);
    const db = this.store.getRawDatabase();

    let mrrBeforeIvaCents = 0;
    let activeRestaurants = 0;
    let trialingRestaurants = 0;
    let pastDueRestaurants = 0;
    let canceledRestaurants = 0;

    const tenants = db.organizations.map((org) => {
      const sub = this.getOrganizationSubscription(org.id);
      const usage = this.getOrganizationUsage(org.id);
      const branchCount = Math.max(
        1,
        db.branches.filter((b) => b.organizationId === org.id).length,
      );

      if (sub.status === 'active') {
        activeRestaurants += 1;
        mrrBeforeIvaCents += sub.netBeforeIvaCents;
      } else if (sub.status === 'trialing') {
        trialingRestaurants += 1;
      } else if (sub.status === 'past_due' || sub.status === 'grace_period') {
        pastDueRestaurants += 1;
        mrrBeforeIvaCents += sub.netBeforeIvaCents;
      } else {
        canceledRestaurants += 1;
      }

      return {
        organizationId: org.id,
        organizationName: org.name,
        slug: org.slug,
        branchCount,
        subscription: sub,
        usage,
      };
    });

    const totalOrgs = Math.max(1, tenants.length);
    const churnRatePercent = Number(
      ((canceledRestaurants / totalOrgs) * 100).toFixed(1),
    );
    const estimatedMarginPercent = 78;
    const estimatedMarginCents = Math.round(
      (mrrBeforeIvaCents * estimatedMarginPercent) / 100,
    );

    const plans = (['basico', 'profesional', 'premium_ia'] as SaasPlanCode[]).map((c) =>
      this.getLatestPlanVersion(c),
    );

    return {
      mrrBeforeIvaCents,
      activeRestaurants,
      trialingRestaurants,
      pastDueRestaurants,
      canceledRestaurants,
      churnRatePercent,
      estimatedMarginPercent,
      estimatedMarginCents,
      plans,
      coupons: db.saasCoupons,
      tenants,
      integrationHealth: [
        {
          name: 'Stripe Billing',
          status: 'sandbox',
          detail: 'Modo prueba activo con deduplicación de webhooks y prorrateo explícito.',
        },
        {
          name: 'Mercado Pago',
          status: this.mercadoPagoAvailable() ? 'healthy' : 'sandbox',
          detail: this.mercadoPagoAvailable()
            ? 'Cobro de suscripciones activo.'
            : 'Faltan activar Mercado Pago o guardar el Access Token y la clave de avisos.',
        },
        {
          name: 'PAC CFDI 4.0',
          status: 'sandbox',
          detail: 'Entorno de pruebas con consulta previa ante timeout y exclusión en global.',
        },
        {
          name: 'WhatsApp / IA',
          status: 'sandbox',
          detail: 'Adaptador sandbox con cuotas mensuales por plan y control de gasto.',
        },
      ],
      supportGrants: [...db.platformSupportGrants].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      ),
      billingEvents: [...db.saasBillingEvents]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 30),
      globalPaymentConfig: this.getGlobalPaymentConfigInternal(),
      moduleEntitlements: db.saasModuleEntitlements ?? [],
    };
  }

  private getGlobalPaymentConfigInternal(): GlobalPaymentGatewayConfig {
    const db = this.store.getRawDatabase();
    if (!db.globalPaymentConfig) {
      db.globalPaymentConfig = {
        stripeEnabled: Boolean(process.env.STRIPE_SECRET_KEY),
        stripeMode: process.env.STRIPE_SECRET_KEY?.startsWith('sk_live_') ? 'live' : 'test',
        stripePublishableKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? '',
        hasStripeSecretKey: Boolean(process.env.STRIPE_SECRET_KEY),
        stripeSecretKeyMasked: process.env.STRIPE_SECRET_KEY ? 'sk_****env' : '',
        hasStripeWebhookSecret: Boolean(process.env.STRIPE_WEBHOOK_SECRET),
        stripeWebhookSecretMasked: process.env.STRIPE_WEBHOOK_SECRET ? 'whsec_****env' : '',
        mercadoPagoEnabled: Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN),
        mercadoPagoMode: 'sandbox',
        mercadoPagoPublicKey: process.env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY ?? '',
        hasMercadoPagoAccessToken: Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN),
        mercadoPagoAccessTokenMasked: process.env.MERCADOPAGO_ACCESS_TOKEN ? 'MP****env' : '',
        hasMercadoPagoWebhookSecret: Boolean(process.env.MERCADOPAGO_WEBHOOK_SECRET),
        mercadoPagoWebhookSecretMasked: process.env.MERCADOPAGO_WEBHOOK_SECRET
          ? 'wh****env'
          : '',
        updatedAt: new Date().toISOString(),
      };
    }
    return db.globalPaymentConfig;
  }

  updateGlobalPaymentConfig(
    authHeader: string | undefined,
    input: UpdateGlobalPaymentGatewayInput,
  ): GlobalPaymentGatewayConfig {
    const admin = this.assertPlatformAdmin(authHeader);
    const db = this.store.getRawDatabase();
    const cfg = this.getGlobalPaymentConfigInternal();
    db.encryptedPaymentSecrets = db.encryptedPaymentSecrets ?? {};

    const encryptGlobal = (plain: string) => encryptValue('payments', plain);

    if (typeof input.stripeEnabled === 'boolean') cfg.stripeEnabled = input.stripeEnabled;
    if (input.stripeMode === 'test' || input.stripeMode === 'live') {
      cfg.stripeMode = input.stripeMode;
    }
    if (typeof input.stripePublishableKey === 'string') {
      cfg.stripePublishableKey = input.stripePublishableKey.trim();
    }
    if (input.stripeSecretKey?.trim()) {
      const clean = input.stripeSecretKey.trim();
      db.encryptedPaymentSecrets['global:stripe:secret'] = encryptGlobal(clean);
      cfg.hasStripeSecretKey = true;
      cfg.stripeSecretKeyMasked = `${clean.slice(0, 7)}****${clean.slice(-4)}`;
    }
    if (input.stripeWebhookSecret?.trim()) {
      const clean = input.stripeWebhookSecret.trim();
      db.encryptedPaymentSecrets['global:stripe:webhook'] = encryptGlobal(clean);
      cfg.hasStripeWebhookSecret = true;
      cfg.stripeWebhookSecretMasked = `${clean.slice(0, 6)}****${clean.slice(-4)}`;
    }

    if (typeof input.mercadoPagoEnabled === 'boolean') {
      cfg.mercadoPagoEnabled = input.mercadoPagoEnabled;
    }
    if (input.mercadoPagoMode === 'sandbox' || input.mercadoPagoMode === 'live') {
      cfg.mercadoPagoMode = input.mercadoPagoMode;
    }
    if (typeof input.mercadoPagoPublicKey === 'string') {
      cfg.mercadoPagoPublicKey = input.mercadoPagoPublicKey.trim();
    }
    if (input.mercadoPagoAccessToken?.trim()) {
      const clean = input.mercadoPagoAccessToken.trim();
      db.encryptedPaymentSecrets['global:mp:access'] = encryptGlobal(clean);
      cfg.hasMercadoPagoAccessToken = true;
      cfg.mercadoPagoAccessTokenMasked = `${clean.slice(0, 5)}****${clean.slice(-4)}`;
    }
    if (input.mercadoPagoWebhookSecret?.trim()) {
      const clean = input.mercadoPagoWebhookSecret.trim();
      db.encryptedPaymentSecrets['global:mp:webhook'] = encryptGlobal(clean);
      cfg.hasMercadoPagoWebhookSecret = true;
      cfg.mercadoPagoWebhookSecretMasked = `${clean.slice(0, 6)}****${clean.slice(-4)}`;
    }

    if (typeof input.mercadoPagoAppId === 'string') {
      const clean = input.mercadoPagoAppId.trim();
      if (clean && !/^\d{6,25}$/.test(clean)) {
        throw new BadRequestException('El número de aplicación de Mercado Pago solo lleva dígitos.');
      }
      cfg.mercadoPagoAppId = clean;
    }
    if (input.mercadoPagoClientSecret?.trim()) {
      db.encryptedPaymentSecrets['global:mp:client-secret'] = encryptGlobal(
        input.mercadoPagoClientSecret.trim(),
      );
      cfg.hasMercadoPagoClientSecret = true;
    }
    if (input.storePaymentsMode && ['off', 'test', 'live'].includes(input.storePaymentsMode)) {
      if (
        input.storePaymentsMode !== 'off' &&
        !(cfg.mercadoPagoAppId && cfg.hasMercadoPagoClientSecret)
      ) {
        throw new BadRequestException(
          'Para activar el cobro en tiendas escribe el número de aplicación y el Client Secret.',
        );
      }
      cfg.storePaymentsMode = input.storePaymentsMode;
    }

    cfg.updatedAt = new Date().toISOString();
    this.store.persistAndAudit({
      organizationId: db.organizations[0]?.id ?? 'org-platform',
      branchId: null,
      actorUserId: admin.email,
      actorName: admin.fullName,
      action: 'platform.payment_gateways.updated',
      targetType: 'global_payment_config',
      targetId: 'global',
      reason: `Pasarelas globales actualizadas (Stripe: ${cfg.stripeEnabled ? 'activo' : 'inactivo'}, Mercado Pago: ${cfg.mercadoPagoEnabled ? 'activo' : 'inactivo'}, tiendas: ${cfg.storePaymentsMode ?? 'off'}).`,
    });
    return cfg;
  }

  updatePlanVersion(
    authHeader: string | undefined,
    planCode: SaasPlanCode,
    input: UpdatePlanPriceInput,
  ): SaasPlanVersion {
    const admin = this.assertPlatformAdmin(authHeader);
    const db = this.store.getRawDatabase();
    const current = this.getLatestPlanVersion(planCode);
    const nowIso = new Date().toISOString();

    const nextVersion: SaasPlanVersion = {
      ...current,
      id: `plan-${planCode}-v${current.version + 1}`,
      version: current.version + 1,
      monthlyPricePerBranchCents:
        typeof input.monthlyPricePerBranchCents === 'number' &&
        input.monthlyPricePerBranchCents >= 0
          ? Math.round(input.monthlyPricePerBranchCents)
          : current.monthlyPricePerBranchCents,
      trialDays:
        typeof input.trialDays === 'number' && input.trialDays >= 0
          ? Math.round(input.trialDays)
          : current.trialDays,
      published:
        typeof input.published === 'boolean' ? input.published : current.published,
      autoOverageEnabled:
        typeof input.autoOverageEnabled === 'boolean'
          ? input.autoOverageEnabled
          : current.autoOverageEnabled,
      modules:
        Array.isArray(input.modules) && input.modules.length > 0
          ? input.modules
          : current.modules,
      quotas: {
        aiRunsMonthly:
          typeof input.aiRunsMonthly === 'number'
            ? Math.max(0, Math.round(input.aiRunsMonthly))
            : current.quotas.aiRunsMonthly,
        whatsappMessagesMonthly:
          typeof input.whatsappMessagesMonthly === 'number'
            ? Math.max(0, Math.round(input.whatsappMessagesMonthly))
            : current.quotas.whatsappMessagesMonthly,
        cfdiStampsMonthly:
          typeof input.cfdiStampsMonthly === 'number'
            ? Math.max(0, Math.round(input.cfdiStampsMonthly))
            : current.quotas.cfdiStampsMonthly,
      },
      updatedAt: nowIso,
    };

    db.saasPlans.push(nextVersion);
    this.invalidatePermissionCache();
    this.store.persistAndAudit({
      organizationId: 'platform',
      branchId: null,
      actorUserId: admin.email,
      actorName: admin.fullName,
      action: 'platform.plan.versioned',
      targetType: 'saas_plan',
      targetId: nextVersion.id,
      reason: `Nueva versión v${nextVersion.version} del plan ${nextVersion.name} (${formatMxn(nextVersion.monthlyPricePerBranchCents)}/sucursal).`,
    });
    return nextVersion;
  }

  grantTemporarySupportAccess(
    authHeader: string | undefined,
    input: GrantSupportAccessInput,
  ): PlatformSupportAccessGrant {
    const admin = this.assertPlatformAdmin(authHeader);
    const db = this.store.getRawDatabase();
    const org = db.organizations.find((o) => o.id === input.organizationId);
    if (!org) {
      throw new NotFoundException('Restaurante no encontrado.');
    }
    const reason = input.reason?.trim();
    if (!reason || reason.length < 5) {
      throw new BadRequestException(
        'Debes indicar un motivo auditable para el acceso temporal de soporte.',
      );
    }
    const mins = Math.max(5, Math.min(120, Math.round(input.durationMinutes ?? 30)));
    const now = new Date();
    const grant: PlatformSupportAccessGrant = {
      id: `sup-${Date.now()}`,
      organizationId: org.id,
      organizationName: org.name,
      grantedByAdminEmail: admin.email,
      reason,
      expiresAt: new Date(now.getTime() + mins * 60000).toISOString(),
      revokedAt: null,
      createdAt: now.toISOString(),
    };
    db.platformSupportGrants.push(grant);
    this.store.persistAndAudit({
      organizationId: org.id,
      branchId: null,
      actorUserId: admin.email,
      actorName: admin.fullName,
      action: 'platform.support_access.granted',
      targetType: 'organization',
      targetId: org.id,
      reason: `Acceso temporal de soporte (${mins} min): ${reason}`,
    });
    return grant;
  }

  revokeSupportAccess(
    authHeader: string | undefined,
    grantId: string,
  ): PlatformSupportAccessGrant {
    const admin = this.assertPlatformAdmin(authHeader);
    const db = this.store.getRawDatabase();
    const grant = db.platformSupportGrants.find((g) => g.id === grantId);
    if (!grant) {
      throw new NotFoundException('Acceso de soporte no encontrado.');
    }
    grant.revokedAt = new Date().toISOString();
    this.store.persistAndAudit({
      organizationId: grant.organizationId,
      branchId: null,
      actorUserId: admin.email,
      actorName: admin.fullName,
      action: 'platform.support_access.revoked',
      targetType: 'organization',
      targetId: grant.organizationId,
      reason: `Revocado acceso temporal de soporte ${grant.id}.`,
    });
    return grant;
  }

  /** Evita seguir cobrando a un restaurante cancelado o eliminado */
  private assertNoRemoteCharge(sub: SaasSubscriptionRecord | undefined): void {
    if (sub?.mercadoPago && sub.mercadoPago.status !== 'cancelled') {
      throw new ConflictException(
        'Primero cancela su suscripción en Mercado Pago; de lo contrario se le seguiría cobrando.',
      );
    }
  }

  setTenantStatus(
    authHeader: string | undefined,
    organizationId: string,
    status: 'active' | 'past_due' | 'canceled',
    reason?: string,
  ): { organizationId: string; status: string } {
    const admin = this.assertPlatformAdmin(authHeader);
    const db = this.store.getRawDatabase();
    const org = db.organizations.find((o) => o.id === organizationId);
    if (!org) {
      throw new NotFoundException('Restaurante no encontrado.');
    }
    const sub = db.saasSubscriptionsByOrg[organizationId];
    if (!sub) {
      throw new NotFoundException('Suscripción del restaurante no encontrada.');
    }
    if (status === 'canceled') this.assertNoRemoteCharge(sub);
    sub.status = status;
    sub.updatedAt = new Date().toISOString();
    this.store.persistAndAudit({
      organizationId,
      branchId: null,
      actorUserId: admin.email,
      actorName: admin.fullName,
      action: `platform.tenant.status_${status}`,
      targetType: 'organization',
      targetId: organizationId,
      reason: reason?.trim() || `Estado de restaurante ${org.name} cambiado a ${status}.`,
    });
    return { organizationId, status };
  }

  deleteTenant(
    authHeader: string | undefined,
    organizationId: string,
  ): { deleted: true; organizationId: string; name: string } {
    const admin = this.assertPlatformAdmin(authHeader);
    const db = this.store.getRawDatabase();
    const orgIdx = db.organizations.findIndex((o) => o.id === organizationId);
    if (orgIdx < 0) {
      throw new NotFoundException('Restaurante no encontrado.');
    }
    this.assertNoRemoteCharge(db.saasSubscriptionsByOrg[organizationId]);
    const [removedOrg] = db.organizations.splice(orgIdx, 1);
    const branchIds = new Set(
      db.branches.filter((b) => b.organizationId === organizationId).map((b) => b.id),
    );
    db.branches = db.branches.filter((b) => b.organizationId !== organizationId);
    db.memberships = db.memberships.filter((m) => m.organizationId !== organizationId);
    db.invitations = db.invitations.filter((i) => i.organizationId !== organizationId);
    db.platformSupportGrants = db.platformSupportGrants.filter(
      (g) => g.organizationId !== organizationId,
    );
    delete db.saasSubscriptionsByOrg[organizationId];
    delete db.categoriesByOrg[organizationId];
    delete db.productsByOrg[organizationId];
    delete db.modifierTemplatesByOrg[organizationId];
    delete db.subRecipesByOrg[organizationId];
    delete db.productRecipesByOrg[organizationId];
    delete db.suppliersByOrg[organizationId];
    delete db.transfersByOrg[organizationId];
    delete db.bankAccountsByOrg[organizationId];
    delete db.bankMovementsByOrg[organizationId];
    delete db.expenseCategoriesByOrg?.[organizationId];
    delete db.paymentTermsByOrg?.[organizationId];
    delete db.receivableSettlementsByOrg?.[organizationId];
    delete db.otherTransactionsByOrg?.[organizationId];
    delete db.accountReconciliationsByOrg?.[organizationId];
    delete db.discountReasonsByOrg?.[organizationId];
    delete db.orderCostsByOrg?.[organizationId];
    delete db.customersByOrg[organizationId];
    delete db.emailConnectionByOrg?.[organizationId];
    delete db.encryptedProviderSecrets?.[mailjetSecretName(organizationId)];
    delete db.encryptedProviderSecrets?.[emailLinkSecretName(organizationId)];
    delete db.loyaltyConfigByOrg[organizationId];
    delete db.loyaltyLedgerByOrg[organizationId];
    delete db.cfdiInvoicesByOrg[organizationId];
    deleteInvoicingOf(db, organizationId, branchIds);

    for (const bId of branchIds) {
      delete db.floorsByBranch[bId];
      delete db.configByBranch[bId];
      delete db.ordersByBranch[bId];
      delete db.kdsTicketsByBranch[bId];
      delete db.notificationsByBranch[bId];
      delete db.cashSessionsByBranch[bId];
      delete db.paymentsByBranch[bId];
      delete db.refundsByBranch[bId];
      delete db.ingredientsByBranch[bId];
      delete db.ingredientCategoriesByBranch?.[bId];
      delete db.promoPagesByBranch?.[bId];
      delete db.emailCampaignsByBranch?.[bId];
      delete db.messageCampaignsByBranch?.[bId];
      delete db.sharedLinksByBranch?.[bId];
      delete db.socialConnectionByBranch?.[bId];
      delete db.socialContactsByBranch?.[bId];
      for (const name of socialSecretNames(bId)) delete db.encryptedProviderSecrets?.[name];
      delete db.flowsByBranch?.[bId];
      delete db.flowEnrollmentsByBranch?.[bId];
      delete db.formsByBranch?.[bId];
      delete db.formResponsesByBranch?.[bId];
      delete db.googleReviewByBranch?.[bId];
      delete db.purchasesByBranch[bId];
      delete db.expensesByBranch[bId];
      delete db.storefrontByBranch[bId];
      db.storeDesignByBranch?.[bId]?.images.forEach((image) => storeImageFiles.remove(image.id));
      delete db.storeDesignByBranch?.[bId];
    }

    this.store.persistAndAudit({
      organizationId,
      branchId: null,
      actorUserId: admin.email,
      actorName: admin.fullName,
      action: 'platform.tenant.deleted',
      targetType: 'organization',
      targetId: organizationId,
      reason: `Restaurante ${removedOrg?.name ?? organizationId} eliminado permanentemente por superadministrador.`,
    });

    return {
      deleted: true,
      organizationId,
      name: removedOrg?.name ?? organizationId,
    };
  }
}
