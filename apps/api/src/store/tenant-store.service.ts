import { Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'node:crypto';
import * as path from 'node:path';
import {
  ALL_USER_VIEWS,
  OPERATIONAL_PROFILE_DEFAULTS,
  evaluateProductSelection,
  resolveMemberAllowedViews,
  resolveOperationalProfile,
  resolveProductBasePriceCents,
  type AuditLogEntry,
  type BranchOperationalConfig,
  type PrepAreaConfig,
  type BranchSummary,
  subcategoriesOf,
  type CatalogCategory,
  type ComboLine,
  type SubcategoryInput,
  type CatalogProduct,
  type CsvImportPreviewRow,
  type FloorState,
  type InvitationRecord,
  type MemberRecord,
  type MembershipRole,
  type ModifierGroup,
  type OnboardingState,
  calculatePersistedOrderSubtotalCents,
  calculatePersistedOrderTotalCents,
  getProductPriceRangeCents,
  promoFieldsOf,
  isOrderSettled,
  isSoldAlone,
  isPromotionActiveOnDate,
  promotionRequiresManager,
  couponNeedsCheckout,
  type AppliedBenefit,
  type CouponInput,
  type DemoCoupon,
  type DemoPromotion,
  type DiningTable,
  type OperationalActionKey,
  type OperationalProfileConfig,
  type OperationalProfileKey,
  type OrderLineItem,
  type OrganizationSummary,
  type PersistedOrder,
  type PromotionScope,
  type SalesChannel,
  type TestAccountSummary,
  type UserViewKey,
} from '@mesa-norte/contracts';
import { createSeedDatabase, type PersistedTenantDatabase } from './seed-data';
import { cleanCoupons } from '../cash/coupons';
import { cleanPromotions } from '../cash/promotions';
import { describeRotation, rotateStoredSecrets } from '../common/data-cipher';
import { readStateFile, writeStateFile } from './state-file';
import { getStatePersistence, STATE_FILE } from './state-persistence';

/** PIN que estuvo publicado en pantalla y en el repositorio. */
const PUBLIC_DEMO_PIN = '1234';

function sameBenefit(
  a: AppliedBenefit,
  b: Pick<AppliedBenefit, 'percent' | 'fixedCents' | 'buyQty' | 'payQty' | 'gift'> & PromotionScope,
): boolean {
  const listed = (list?: string[]) => [...(list ?? [])].sort().join('|');
  return (
    (a.percent ?? null) === (b.percent ?? null) &&
    (a.fixedCents ?? null) === (b.fixedCents ?? null) &&
    (a.buyQty ?? null) === (b.buyQty ?? null) &&
    (a.payQty ?? null) === (b.payQty ?? null) &&
    (a.gift?.productId ?? null) === (b.gift?.productId ?? null) &&
    listed(a.gift?.categories) === listed(b.gift?.categories) &&
    listed(a.gift?.subcategories) === listed(b.gift?.subcategories) &&
    (a.gift?.buyQty ?? null) === (b.gift?.buyQty ?? null) &&
    listed(a.applicableCategories) === listed(b.applicableCategories) &&
    listed(a.applicableProductIds) === listed(b.applicableProductIds) &&
    listed(a.applicableSubcategories) === listed(b.applicableSubcategories)
  );
}

/** Cambia cuando se agregan pantallas que los gerentes ya usaban */
const VIEWS_VERSION = 2;

/** Líneas creadas al aumentar la cantidad de un platillo ya enviado */
const EXTRA_LINE_SUFFIX = /:mas\d+$/;

@Injectable()
export class TenantStoreService {
  private db: PersistedTenantDatabase;
  private readonly persistPath: string | null;
  private readonly isTest = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);

  private readonly persistence = getStatePersistence();

  constructor() {
    this.persistPath =
      this.isTest || this.persistence ? null : path.resolve(process.cwd(), STATE_FILE);
    this.db = this.persistence?.initialState ?? this.loadFromDiskOrSeed();
    this.normalizeStoredOrders(this.db);
    this.separateRepeatedCustomers(this.db);
    this.grantNewViews(this.db);
    this.persistence?.attach(
      () => this.db,
      (state) => {
        this.db = state;
      },
    );
    this.protectStoredSecrets();
  }

  /** Pasa lo cifrado con claves anteriores a APP_ENCRYPTION_KEY y avisa si algo no se puede leer */
  private protectStoredSecrets(): void {
    const result = rotateStoredSecrets(this.db);
    if (result.changed) this.saveToDisk(this.db);
    if (!this.isTest) describeRotation(result).forEach((line) => console.warn(line));
  }

  private loadFromDiskOrSeed(): PersistedTenantDatabase {
    if (!this.persistPath) return createSeedDatabase();
    const stored = readStateFile(this.persistPath);
    if (stored) return stored;
    const seed = createSeedDatabase();
    this.saveToDisk(seed);
    return seed;
  }

  /** Los gerentes con pantallas elegidas antes de que existieran Marketing y Copiloto no los pierden */
  private grantNewViews(db: PersistedTenantDatabase): void {
    for (const member of db.memberships) {
      if ((member.viewsVersion ?? 1) >= VIEWS_VERSION) continue;
      member.viewsVersion = VIEWS_VERSION;
      if (member.role !== 'manager' || !member.allowedViews?.length) continue;
      member.allowedViews = [...new Set([...member.allowedViews, 'marketing', 'copiloto'] as const)];
    }
  }

  /** Una importación podía dar la misma clave a varios clientes; editar uno cambiaba a todos */
  private separateRepeatedCustomers(db: PersistedTenantDatabase): void {
    for (const customers of Object.values(db.customersByOrg)) {
      const seen = new Set<string>();
      for (const customer of customers) {
        if (seen.has(customer.id)) customer.id = `cust-${crypto.randomUUID()}`;
        seen.add(customer.id);
      }
    }
  }

  /**
   * Datos guardados antes de fijar el descuento al cobrar y del estado «reembolsado».
   * Es idempotente: volver a ejecutarla no cambia nada.
   */
  private normalizeStoredOrders(db: PersistedTenantDatabase): void {
    for (const [branchId, orders] of Object.entries(db.ordersByBranch)) {
      for (const order of orders) {
        const products = db.productsByOrg[order.organizationId] ?? [];
        for (const item of order.items) {
          if (item.categoryId !== undefined) continue;
          const product = products.find((p) => p.id === item.productId);
          const fields = promoFieldsOf(product);
          item.categoryId = fields.categoryId;
          if (item.eligibleForPromos === undefined) Object.assign(item, fields);
        }
        const benefit = order.appliedBenefit;
        if (benefit && order.paymentStatus !== 'pendiente') {
          const subtotal = calculatePersistedOrderSubtotalCents(order.items);
          const charged = Math.min(
            subtotal,
            benefit.percent
              ? Math.round((subtotal * benefit.percent) / 100)
              : benefit.fixedCents || Math.max(0, order.discountCents),
          );
          order.discountCents = charged;
          order.appliedBenefit =
            charged > 0 ? { type: benefit.type, label: benefit.label, fixedCents: charged } : null;
        }

        if (isOrderSettled(order)) continue;
        const refunded = (db.refundsByBranch[branchId] ?? [])
          .filter((r) => r.orderId === order.id)
          .reduce((sum, r) => sum + r.amountCents, 0);
        if (refunded <= 0) continue;
        const paid = (db.paymentsByBranch[branchId] ?? [])
          .filter((p) => p.orderId === order.id)
          .reduce((sum, p) => sum + p.amountAppliedCents, 0);
        if (paid >= calculatePersistedOrderTotalCents(order)) {
          order.paymentStatus = paid - refunded <= 0 ? 'reembolsado' : 'pagado';
        }
      }
    }
  }

  private saveToDisk(data: PersistedTenantDatabase): void {
    if (this.persistence) {
      this.persistence.markDirty();
      return;
    }
    if (this.persistPath) writeStateFile(this.persistPath, data);
  }

  resetForTesting(): void {
    this.db = createSeedDatabase();
    this.saveToDisk(this.db);
  }

  listTestAccounts(): TestAccountSummary[] {
    return this.db.memberships.map((m) => {
      const org = this.db.organizations.find((o) => o.id === m.organizationId);
      const branchNames = this.db.branches
        .filter((b) => b.organizationId === m.organizationId && m.branchIds.includes(b.id))
        .map((b) => b.name);
      return {
        email: m.email,
        fullName: m.fullName,
        organizationName: org?.name ?? m.organizationId,
        role: m.role,
        branchNames,
        status: m.status,
      };
    });
  }

  findMembershipByEmail(email: string) {
    const clean = email.trim().toLowerCase();
    return this.db.memberships.find((m) => m.email.toLowerCase() === clean) ?? null;
  }

  ensureClerkMembership(email: string, fullName: string) {
    const cleanEmail = email.trim().toLowerCase();
    const displayName = fullName.trim() || cleanEmail.split('@')[0] || 'Administrador';
    const existing = this.findMembershipByEmail(cleanEmail);
    if (existing) {
      if (existing.fullName === cleanEmail.split('@')[0] && fullName.trim()) {
        existing.fullName = fullName.trim();
        this.saveToDisk(this.db);
      }
      return existing;
    }

    // Si el usuario tiene una invitación pendiente a un restaurante, unirlo a esa empresa
    const pendingInv = this.db.invitations.find(
      (i) => i.email.toLowerCase() === cleanEmail && i.status === 'pending',
    );
    if (pendingInv) {
      const stamp = Date.now().toString(36);
      const userId = `usr-clerk-${stamp}`;
      this.db.users.push({ id: userId, email: cleanEmail, fullName: displayName });
      const invitedMember = {
        membershipId: `mem-inv-${stamp}`,
        userId,
        organizationId: pendingInv.organizationId,
        email: cleanEmail,
        fullName: displayName,
        role: pendingInv.role,
        branchIds: pendingInv.branchIds,
        status: 'active' as const,
        pinCode: null,
        allowedViews: resolveMemberAllowedViews(pendingInv.role),
        revokedAt: null,
      };
      this.db.memberships.push(invitedMember);
      pendingInv.status = 'accepted';
      this.persistAndAudit({
        organizationId: pendingInv.organizationId,
        branchId: pendingInv.branchIds[0] ?? null,
        actorUserId: userId,
        actorName: displayName,
        action: 'invitation.accepted_via_clerk',
        targetType: 'membership',
        targetId: invitedMember.membershipId,
        reason: `Colaborador ${cleanEmail} aceptó invitación vía Clerk con rol ${pendingInv.role}`,
      });
      return invitedMember;
    }

    const stamp = Date.now().toString(36);
    const slugBase =
      displayName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'mi-restaurante';
    const orgId = `org-${slugBase}-${stamp}`;
    const branchId = `branch-${slugBase}-${stamp}`;
    const userId = `usr-clerk-${stamp}`;
    const nowIso = new Date().toISOString();
    const trialEndsAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

    const orgName = `Restaurante de ${displayName}`;

    // 1. Nueva organización y sucursal completamente en blanco (aisladas)
    this.db.organizations.push({
      id: orgId,
      externalOrgId: `clerk_${orgId}`,
      name: orgName,
      slug: `${slugBase}-${stamp}`,
      timezone: 'America/Mazatlan',
    });

    this.db.branches.push({
      id: branchId,
      organizationId: orgId,
      name: 'Sucursal Principal',
      city: 'México',
      timezone: 'America/Mazatlan',
      scheduleSummary: 'Lun–Dom 09:00–22:00',
    });

    this.db.users.push({
      id: userId,
      email: cleanEmail,
      fullName: displayName,
    });

    const created = {
      membershipId: `mem-clerk-${stamp}`,
      userId,
      organizationId: orgId,
      email: cleanEmail,
      fullName: displayName,
      role: 'owner' as MembershipRole,
      branchIds: [branchId],
      status: 'active' as const,
      pinCode: null,
      revokedAt: null,
    };
    this.db.memberships.push(created);

    // 2. Plano de salón en blanco (1 sala vacía lista para agregar mesas)
    this.db.floorsByBranch[branchId] = {
      version: 1,
      branch: {
        id: branchId,
        organizationName: orgName,
        branchName: 'Sucursal Principal',
        city: 'México',
        timezone: 'America/Mazatlan',
        shiftLabel: 'Turno actual',
        cashRegisterOpen: false,
        isDemo: false,
      },
      areas: [{ id: 'salon-principal', name: 'Salón Principal', sortOrder: 1 }],
      tables: [],
      catalog: [],
      waiters: [displayName],
      coupons: [],
      promotions: [],
    };

    // 3. Colecciones operativas vacías para la nueva empresa/sucursal
    this.db.categoriesByOrg[orgId] = [];
    this.db.productsByOrg[orgId] = [];
    this.db.modifierTemplatesByOrg[orgId] = [];
    this.db.ordersByBranch[branchId] = [];
    this.db.kdsTicketsByBranch[branchId] = [];
    this.db.notificationsByBranch[branchId] = [];
    this.db.cashSessionsByBranch[branchId] = [];
    this.db.paymentsByBranch[branchId] = [];
    this.db.refundsByBranch[branchId] = [];
    this.db.ingredientsByBranch[branchId] = [];
    this.db.subRecipesByOrg[orgId] = [];
    this.db.productRecipesByOrg[orgId] = [];
    this.db.suppliersByOrg[orgId] = [];
    this.db.purchasesByBranch[branchId] = [];
    this.db.inventoryMovementsByBranch[branchId] = [];
    this.db.expensesByBranch[branchId] = [];
    this.db.arApByBranch[branchId] = [];
    this.db.bankAccountsByOrg[orgId] = [];
    this.db.bankMovementsByOrg[orgId] = [];
    this.db.customersByOrg[orgId] = [];
    this.db.loyaltyLedgerByOrg[orgId] = [];
    this.db.loyaltyConfigByOrg[orgId] = {
      organizationId: orgId,
      enabled: true,
      pesosPerPoint: 10,
      rewards: [],
      updatedAt: nowIso,
    };
    this.db.reservationsByBranch[branchId] = [];
    this.db.storefrontByBranch[branchId] = {
      branchId,
      organizationId: orgId,
      slug: `${slugBase}-${stamp}`,
      subdomain: `${slugBase}.restia.mx`,
      customDomain: null,
      customDomainVerified: false,
      brandTitle: orgName,
      scheduleLabel: 'Lun–Dom 09:00 a 22:00',
      allowScheduledOrders: true,
      pickupEnabled: true,
      deliveryZones: [],
      connectors: [],
      updatedAt: nowIso,
    };

    // 4. Suscripción inicial de prueba (14 días Profesional) para operar todos los módulos
    const proPlan =
      this.db.saasPlans.find((p) => p.code === 'profesional') ?? this.db.saasPlans[0];
    if (proPlan) {
      this.db.saasSubscriptionsByOrg[orgId] = {
        id: `sub-${orgId}`,
        organizationId: orgId,
        organizationName: orgName,
        planCode: proPlan.code,
        planVersionId: proPlan.id,
        branchCount: 1,
        status: 'trialing',
        trialEndsAt,
        currentPeriodStart: nowIso,
        currentPeriodEnd: trialEndsAt,
        gracePeriodEndsAt: null,
        couponCode: null,
        subtotalBeforeIvaCents: proPlan.monthlyPricePerBranchCents,
        discountCents: 0,
        netBeforeIvaCents: proPlan.monthlyPricePerBranchCents,
        ivaCents: Math.round(proPlan.monthlyPricePerBranchCents * 0.16),
        totalWithIvaCents: Math.round(proPlan.monthlyPricePerBranchCents * 1.16),
        prorationCreditCents: 0,
        prorationChargeCents: 0,
        lastProrationSummary: 'Prueba gratuita de 14 días iniciada al crear cuenta.',
        paymentRetryCount: 0,
        maxRetries: 3,
        stripeCustomerId: `cus_${orgId}`,
        stripeSubscriptionId: `sub_live_${orgId}`,
        stripePortalUrl: `https://billing.stripe.com/p/session/${orgId}`,
        cancelAtPeriodEnd: false,
        canceledAt: null,
        dataRetentionUntil: null,
        branchModuleOverrides: {},
        updatedAt: nowIso,
      };
    }

    this.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: created.userId,
      actorName: created.fullName,
      action: 'auth.clerk_tenant_created',
      targetType: 'organization',
      targetId: orgId,
      reason: `Nueva empresa en blanco "${orgName}" creada automáticamente para usuario Clerk (${cleanEmail})`,
    });
    return created;
  }

  findMembershipById(membershipId: string) {
    return this.db.memberships.find((m) => m.membershipId === membershipId) ?? null;
  }

  findOrganizationById(organizationId: string): OrganizationSummary | null {
    return this.db.organizations.find((o) => o.id === organizationId) ?? null;
  }

  getBranchesForMembership(organizationId: string, role: MembershipRole, branchIds: string[]): BranchSummary[] {
    return this.db.branches.filter(
      (b) =>
        b.organizationId === organizationId &&
        (role === 'owner' || branchIds.includes(b.id)),
    );
  }

  findBranchScoped(organizationId: string, branchId: string): BranchSummary | null {
    return (
      this.db.branches.find(
        (b) => b.organizationId === organizationId && b.id === branchId,
      ) ?? null
    );
  }

  getFloorScoped(organizationId: string, branchId: string): FloorState | null {
    const branch = this.findBranchScoped(organizationId, branchId);
    if (!branch) return null;
    const floor = this.db.floorsByBranch[branch.id];
    if (!floor) return null;

    // Sincronizar catálogo del salón con el catálogo vivo de la empresa (incluyendo variantes y extras)
    const orgProducts = this.db.productsByOrg[organizationId];
    const orgCategories = this.db.categoriesByOrg[organizationId] ?? [];
    if (orgProducts && orgProducts.length > 0) {
      const catMap = new Map(orgCategories.map((c) => [c.id, c.name]));
      const liveCatalog = orgProducts
        .filter(isSoldAlone)
        .map((p) => ({
          id: p.id,
          name: p.name,
          category: catMap.get(p.categoryId) ?? 'General',
          priceCents: resolveProductBasePriceCents(p, branch.id, 'mesa'),
          ...promoFieldsOf(p),
          description: p.description,
          variants: p.variants,
          modifierGroups: p.modifierGroups,
        }));
      return { ...floor, catalog: liveCatalog };
    }

    return floor;
  }

  saveFloorScoped(
    organizationId: string,
    branchId: string,
    floor: FloorState,
    actor: { userId: string; fullName: string },
    canDiscount: boolean,
  ): { ok: boolean; error?: string; floor?: FloorState } {
    const branch = this.findBranchScoped(organizationId, branchId);
    if (!branch) return { ok: false, error: 'Sucursal no encontrada en tu empresa.' };

    // Rechazar mesa repetida en la misma zona (invariante Fase 03)
    const seen = new Set<string>();
    for (const table of floor.tables) {
      const key = `${table.areaId}::${table.number}`;
      if (seen.has(key)) {
        const areaName =
          floor.areas.find((a) => a.id === table.areaId)?.name ?? table.areaId;
        return {
          ok: false,
          error: `Mesa repetida: ya existe la mesa ${table.number} en ${areaName}.`,
        };
      }
      seen.add(key);
    }

    const current = this.db.floorsByBranch[branch.id];
    let tables = this.sanitizeFloorTables(organizationId, branch.id, floor.tables);
    if (!canDiscount) {
      const configured = [
        ...(current?.promotions ?? []).filter(
          (promo) => isPromotionActiveOnDate(promo) && !promotionRequiresManager(promo),
        ),
        ...(current?.coupons ?? []).filter((c) => !couponNeedsCheckout(c)),
      ];
      // Un descuento manual sin permiso no se guarda: la mesa conserva el que tenía
      // en el servidor, sin perder el resto de los cambios del mesero.
      tables = tables.map((table) => {
        const benefit = table.appliedBenefit;
        const discount = table.discountCents ?? 0;
        const fromCatalog = benefit
          ? configured.some((c) => sameBenefit(benefit, c)) &&
            discount === (benefit.fixedCents ?? 0)
          : discount === 0;
        if (fromCatalog) return table;
        const before = current?.tables.find((t) => t.id === table.id);
        return {
          ...table,
          discountCents: before?.discountCents ?? 0,
          appliedBenefit: before?.appliedBenefit ?? null,
        };
      });
    }

    const org = this.findOrganizationById(organizationId);
    const sanitized: FloorState = {
      ...floor,
      tables,
      catalog: current?.catalog ?? [],
      // Solo quien puede dar descuentos modifica promociones y cupones
      ...(canDiscount
        ? {}
        : { promotions: current?.promotions, coupons: current?.coupons }),
      branch: {
        ...floor.branch,
        id: branch.id,
        organizationName: org?.name ?? floor.branch.organizationName,
        branchName: branch.name,
        city: branch.city,
        timezone: branch.timezone,
        isDemo: false,
      },
    };

    this.db.floorsByBranch[branch.id] = sanitized;
    this.syncFloorOrdersToPersisted(
      organizationId,
      branch.id,
      sanitized,
      actor,
      current?.tables ?? [],
    );
    this.appendAudit({
      organizationId,
      branchId: branch.id,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'floor.updated',
      targetType: 'branch_floor',
      targetId: branch.id,
      reason: `Actualización de salón (${sanitized.tables.length} mesas, ${sanitized.areas.length} salas)`,
    });
    this.saveToDisk(this.db);
    return { ok: true, floor: sanitized };
  }

  /** Promociones y cupones aparte del salón: no toca el estado de las mesas */
  saveBenefits(
    organizationId: string,
    branchId: string,
    input: { promotions?: DemoPromotion[]; coupons?: CouponInput[] },
    actor: { userId: string; fullName: string },
  ): { promotions: DemoPromotion[]; coupons: DemoCoupon[] } {
    const floor = this.findBranchScoped(organizationId, branchId)
      ? this.db.floorsByBranch[branchId]
      : undefined;
    if (!floor) throw new NotFoundException('Sucursal no encontrada en tu empresa.');
    if (Array.isArray(input.coupons)) {
      floor.coupons = cleanCoupons(this.db, organizationId, input.coupons);
    }
    if (Array.isArray(input.promotions)) {
      floor.promotions = cleanPromotions(this.db, organizationId, input.promotions);
    }
    this.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'benefits.updated',
      targetType: 'branch_floor',
      targetId: branchId,
      reason: `Promociones (${floor.promotions?.length ?? 0}) y cupones (${floor.coupons?.length ?? 0}) actualizados`,
    });
    return { promotions: floor.promotions ?? [], coupons: floor.coupons ?? [] };
  }

  /**
   * El salón llega completo desde el navegador: precios, cantidades y líneas ya cobradas
   * se corrigen aquí contra el catálogo y los pedidos del servidor.
   */
  private sanitizeFloorTables(
    organizationId: string,
    branchId: string,
    tables: DiningTable[],
  ): DiningTable[] {
    const products = this.db.productsByOrg[organizationId] ?? [];
    const orders = this.db.ordersByBranch[branchId] ?? [];
    const known = new Map<string, { productId: string; name: string; unitPriceCents: number }>();
    for (const table of this.db.floorsByBranch[branchId]?.tables ?? []) {
      for (const item of table.orderItems) known.set(item.id, item);
    }
    const settledLineIds = new Set<string>();
    for (const order of orders) {
      for (const item of order.items) {
        if (isOrderSettled(order)) settledLineIds.add(item.id);
        else known.set(item.id, item);
      }
    }

    return tables.map((table) => {
      const fresh = table.orderItems.filter((item) => !settledLineIds.has(item.id));
      const orderItems = fresh.flatMap((item) => {
        if (!Number.isInteger(item.quantity) || item.quantity <= 0) return [];
        const product = products.find((p) => p.id === item.productId);
        const range = product && getProductPriceRangeCents(product, branchId, 'mesa');
        const promo = product
          ? { ...promoFieldsOf(product), minPriceCents: range!.minCents }
          : {};
        const previous = known.get(item.id);
        if (previous) {
          return [
            {
              ...item,
              ...promo,
              productId: previous.productId,
              name: previous.name,
              unitPriceCents: previous.unitPriceCents,
            },
          ];
        }
        if (!product) return products.length > 0 ? [] : [item];
        const price = Math.round(Number(item.unitPriceCents));
        const valid = price >= range!.minCents && price <= range!.maxCents;
        return [
          {
            ...item,
            ...promo,
            name: product.name,
            unitPriceCents: valid ? price : range!.baseCents,
          },
        ];
      });

      // Pantalla desactualizada: la cuenta ya se cobró y la mesa quedó libre
      if (orderItems.length === 0 && fresh.length < table.orderItems.length) {
        return {
          ...table,
          status: 'libre',
          guests: 0,
          waiterName: null,
          elapsedMinutes: null,
          orderItems: [],
          discountCents: 0,
          appliedBenefit: null,
          tipCents: 0,
        };
      }
      // Una mesa libre no hereda el descuento de los clientes anteriores
      if (table.status === 'libre' && orderItems.length === 0) {
        return { ...table, orderItems, discountCents: 0, appliedBenefit: null };
      }
      return { ...table, orderItems };
    });
  }

  resolvePrepAreaNameForFloorItem(
    organizationId: string,
    branchId: string,
    productId: string,
    itemName: string,
  ): string {
    const products = this.db.productsByOrg[organizationId] ?? [];
    const config = this.getBranchConfig(organizationId, branchId);
    const normalizedName = itemName.trim().toLowerCase();
    const product =
      products.find((p) => p.id === productId) ??
      products.find(
        (p) =>
          p.name.trim().toLowerCase() === normalizedName ||
          normalizedName.startsWith(p.name.trim().toLowerCase()),
      );
    const area = product
      ? config.prepAreas.find((a) => a.id === product.prepAreaId)
      : null;
    if (area) return area.name;
    if (/refresco|limonada|agua|cerveza|bebida|caf[eé]|jugo/i.test(itemName)) {
      const barArea = config.prepAreas.find((a) => a.kind === 'barra');
      if (barArea) return barArea.name;
    }
    return config.prepAreas[0]?.name ?? 'Cocina Principal';
  }

  /**
   * Subir la cantidad de un platillo ya enviado a cocina no cambia esa comanda:
   * las piezas de más entran como un borrador nuevo para enviarse y cobrarse.
   */
  private buildExtraQuantityDrafts(
    frozenItems: readonly OrderLineItem[],
    table: DiningTable,
  ): OrderLineItem[] {
    const baseId = (id: string) => id.replace(EXTRA_LINE_SUFFIX, '');
    const inTable = new Map(table.orderItems.map((item) => [item.id, item.quantity]));
    const families = new Map<string, OrderLineItem[]>();
    for (const item of frozenItems) {
      const key = baseId(item.id);
      families.set(key, [...(families.get(key) ?? []), item]);
    }

    return [...families].flatMap(([key, lines]) => {
      const shown = lines.reduce((sum, l) => sum + (inTable.get(l.id) ?? 0), 0);
      const sent = lines
        .filter((l) => l.elaborationStatus !== 'cancelado' || inTable.has(l.id))
        .reduce((sum, l) => sum + l.quantity, 0);
      const source = lines.find((l) => inTable.has(l.id));
      if (!source || shown <= sent) return [];
      return [
        {
          ...source,
          id: `${key}:mas${lines.length}`,
          quantity: shown - sent,
          isDraft: true,
          roundNumber: null,
          elaborationStatus: 'borrador',
          sentAt: null,
          canceledAt: null,
          cancelReason: null,
          canceledBy: null,
          stockUsed: undefined,
        },
      ];
    });
  }

  /** Sigue al folio más alto: contar pedidos repetía folios al descartarse un borrador. */
  nextOrderFolio(organizationId: string, branchId: string): string {
    const prefix =
      this.findOrganizationById(organizationId)
        ?.name.split(' ')
        .map((w) => w[0])
        .join('')
        .toUpperCase()
        .slice(0, 2) || 'RE';
    const last = (this.db.ordersByBranch[branchId] ?? []).reduce(
      (max, order) => Math.max(max, Number(/(\d+)$/.exec(order.folio)?.[1] ?? 0)),
      0,
    );
    return `${prefix}-${String(last + 1).padStart(4, '0')}`;
  }

  private syncFloorOrdersToPersisted(
    organizationId: string,
    branchId: string,
    floor: FloorState,
    actor: { userId: string; fullName: string },
    previousTables: readonly DiningTable[],
  ): void {
    const orders = this.db.ordersByBranch[branchId] ?? [];
    const now = new Date().toISOString();

    for (const table of floor.tables) {
      const openOrders = orders.filter(
        (o) =>
          o.channel === 'mesa' &&
          o.elaborationStatus !== 'cancelado' &&
          !isOrderSettled(o) &&
          (o.tableId ? o.tableId === table.id : o.tableNumber === table.number),
      );
      // Una cuenta entregada sin pagar sigue siendo la misma si comparte líneas con la mesa
      const lineIds = new Set(
        [
          ...table.orderItems,
          ...(previousTables.find((t) => t.id === table.id)?.orderItems ?? []),
        ].map((item) => item.id),
      );
      const existing =
        openOrders.find((o) => o.items.some((item) => lineIds.has(item.id))) ??
        openOrders.find((o) => o.elaborationStatus !== 'entregado');

      if (table.orderItems.length === 0) {
        if (
          existing &&
          existing.roundsSent === 0 &&
          existing.elaborationStatus === 'borrador' &&
          existing.paymentStatus === 'pendiente'
        ) {
          const idx = orders.indexOf(existing);
          if (idx >= 0) orders.splice(idx, 1);
        }
        continue;
      }

      if (!existing) {
        const newOrder: PersistedOrder = {
          id: `ord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          folio: this.nextOrderFolio(organizationId, branchId),
          organizationId,
          branchId,
          channel: 'mesa',
          tableId: table.id,
          tableNumber: table.number,
          guests: table.guests || 2,
          waiterName: table.waiterName || actor.fullName,
          customer: null,
          version: 1,
          elaborationStatus: 'borrador',
          paymentStatus: 'pendiente',
          roundsSent: 0,
          items: table.orderItems.map<OrderLineItem>((item) => ({
            id: item.id,
            productId: item.productId,
            name: item.name,
            unitPriceCents: item.unitPriceCents,
            quantity: item.quantity,
            note: item.note,
            subcategory: item.subcategory ?? null,
            categoryId: item.categoryId ?? null,
            eligibleForPromos: item.eligibleForPromos !== false,
            minPriceCents: item.minPriceCents,
            prepAreaName: this.resolvePrepAreaNameForFloorItem(
              organizationId,
              branchId,
              item.productId,
              item.name,
            ),
            isDraft: true,
            roundNumber: null,
            elaborationStatus: 'borrador',
            sentAt: null,
            canceledAt: null,
            cancelReason: null,
            canceledBy: null,
          })),
          kitchenTickets: [],
          corrections: [],
          discountCents: table.discountCents ?? 0,
          appliedBenefit: table.appliedBenefit ?? null,
          createdAt: now,
          updatedAt: now,
        };
        orders.unshift(newOrder);
      } else {
        const hasSentItems = existing.items.some((i) => !i.isDraft);
        const frozenItems = existing.items.filter(
          (i) => !i.isDraft || i.elaborationStatus === 'cancelado',
        );
        const frozenIds = new Set(frozenItems.map((i) => i.id));
        const syncedDrafts: OrderLineItem[] = table.orderItems
          .filter((item) => !frozenIds.has(item.id))
          .map((item) => {
            const prevDraft = existing.items.find((i) => i.id === item.id && i.isDraft);
            return {
              id: item.id,
              productId: item.productId,
              name: item.name,
              unitPriceCents: item.unitPriceCents,
              quantity: item.quantity,
              note: item.note,
              subcategory: item.subcategory ?? null,
              categoryId: item.categoryId ?? null,
              eligibleForPromos: item.eligibleForPromos !== false,
              minPriceCents: item.minPriceCents,
              prepAreaName:
                prevDraft?.prepAreaName ??
                this.resolvePrepAreaNameForFloorItem(
                  organizationId,
                  branchId,
                  item.productId,
                  item.name,
                ),
              isDraft: true,
              roundNumber: null,
              elaborationStatus: 'borrador',
              sentAt: null,
              canceledAt: null,
              cancelReason: null,
              canceledBy: null,
            };
          });

        // Solo sobreescribir borradores si el salón trae ítems distintos o adicionales
        if (!hasSentItems) {
          existing.items = [...frozenItems, ...syncedDrafts];
        } else {
          // Mantener congelados + borradores nuevos (repetir un platillo ya enviado es otra venta)
          const extraDrafts = [
            ...syncedDrafts,
            ...this.buildExtraQuantityDrafts(frozenItems, table),
          ];
          const existingPureDrafts = existing.items.filter(
            // Un borrador que estaba en la mesa y ya no viene fue quitado por el mesero
            (i) =>
              i.isDraft &&
              !frozenIds.has(i.id) &&
              !lineIds.has(i.id) &&
              !EXTRA_LINE_SUFFIX.test(i.id),
          );
          const mergedDraftMap = new Map<string, OrderLineItem>();
          for (const d of existingPureDrafts) mergedDraftMap.set(d.id, d);
          for (const d of extraDrafts) mergedDraftMap.set(d.id, d);
          existing.items = [...frozenItems, ...mergedDraftMap.values()];
        }

        existing.guests = table.guests || existing.guests;
        existing.waiterName = table.waiterName || existing.waiterName;
        // Tras el primer cobro el descuento lo fija la caja
        if (existing.paymentStatus === 'pendiente') {
          existing.discountCents = table.discountCents ?? 0;
          existing.appliedBenefit = table.appliedBenefit ?? null;
        }
        existing.updatedAt = now;
      }
    }

    this.db.ordersByBranch[branchId] = orders;
  }

  getBranchCatalog(organizationId: string, branchId: string) {
    const categories = this.db.categoriesByOrg[organizationId] ?? [];
    const products = this.db.productsByOrg[organizationId] ?? [];
    const modifierTemplates = this.db.modifierTemplatesByOrg[organizationId] ?? [];
    const config = this.getBranchConfig(organizationId, branchId);
    return {
      categories,
      products,
      modifierTemplates,
      prepAreas: config.prepAreas,
    };
  }

  saveModifierTemplate(
    organizationId: string,
    template: ModifierGroup,
    actor: { userId: string; fullName: string },
  ): { ok: boolean; error?: string; template?: ModifierGroup } {
    const name = (template.name ?? '').trim();
    if (name.length < 2) {
      return { ok: false, error: 'Escribe un nombre válido para el grupo de extras.' };
    }
    const list = this.db.modifierTemplatesByOrg[organizationId] ?? [];
    const existing = template.id ? list.find((t) => t.id === template.id) : null;
    const saved: ModifierGroup = {
      id: existing?.id ?? `tpl-${Date.now().toString(36)}`,
      name,
      required: Boolean(template.required),
      minSelect: template.required ? Math.max(1, template.minSelect ?? 1) : 0,
      maxSelect: Math.max(1, template.maxSelect || 1),
      options: (template.options ?? []).map((opt, idx) => ({
        id: opt.id || `tpl-opt-${Date.now().toString(36)}-${idx + 1}`,
        name: opt.name.trim(),
        priceCents: Math.max(0, Math.round(opt.priceCents || 0)),
        available: opt.available ?? true,
        ...(Array.isArray(opt.recipeLines) && opt.recipeLines.length > 0
          ? {
              recipeLines: opt.recipeLines
                .filter((l) => l && l.refId && Number(l.quantityBase) > 0)
                .map((l) => ({
                  kind: l.kind === 'subrecipe' ? ('subrecipe' as const) : ('ingredient' as const),
                  refId: String(l.refId),
                  quantityBase: Math.max(0.0001, Number(l.quantityBase)),
                })),
            }
          : {}),
      })),
    };

    this.db.modifierTemplatesByOrg[organizationId] = existing
      ? list.map((t) => (t.id === existing.id ? saved : t))
      : [...list, saved];

    this.appendAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'catalog.modifier_template_saved',
      targetType: 'modifier_template',
      targetId: saved.id,
      reason: `Plantilla de extras guardada: ${saved.name} (${saved.options.length} opciones)`,
    });
    this.saveToDisk(this.db);
    return { ok: true, template: saved };
  }

  deleteModifierTemplate(
    organizationId: string,
    templateId: string,
    actor: { userId: string; fullName: string },
  ): { ok: boolean; error?: string } {
    const list = this.db.modifierTemplatesByOrg[organizationId] ?? [];
    const target = list.find((t) => t.id === templateId);
    if (!target) {
      return { ok: false, error: 'Plantilla de extras no encontrada.' };
    }
    this.db.modifierTemplatesByOrg[organizationId] = list.filter(
      (t) => t.id !== templateId,
    );
    this.appendAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'catalog.modifier_template_deleted',
      targetType: 'modifier_template',
      targetId: templateId,
      reason: `Plantilla de extras eliminada: ${target.name}`,
    });
    this.saveToDisk(this.db);
    return { ok: true };
  }

  createCategory(
    organizationId: string,
    rawName: string,
    actor: { userId: string; fullName: string },
    subcategories?: SubcategoryInput[],
  ): { ok: boolean; error?: string; category?: CatalogCategory } {
    const name = rawName.trim();
    if (name.length < 2) {
      return { ok: false, error: 'Escribe un nombre de categoría de al menos 2 caracteres.' };
    }
    const list = this.db.categoriesByOrg[organizationId] ?? [];
    if (list.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      return { ok: false, error: `Ya existe la categoría «${name}».` };
    }

    const category: CatalogCategory = {
      id: `cat-${Date.now().toString(36)}`,
      name,
      sortOrder: list.length + 1,
      active: true,
    };
    if (subcategories) {
      const problem = this.saveSubcategories(organizationId, category, subcategories);
      if (problem) return { ok: false, error: problem };
    }
    this.db.categoriesByOrg[organizationId] = [...list, category];
    this.appendAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'catalog.category_created',
      targetType: 'category',
      targetId: category.id,
      reason: `Categoría creada: ${category.name}`,
    });
    this.saveToDisk(this.db);
    return { ok: true, category };
  }

  /**
   * Guarda las subcategorías; un cambio de nombre se lleva a sus productos y promociones.
   * Regresa el motivo si no se puede, sin haber cambiado nada.
   */
  private saveSubcategories(
    organizationId: string,
    category: CatalogCategory,
    input: SubcategoryInput[],
  ): string | null {
    const key = (value: unknown) => String(value ?? '').trim().toLowerCase();
    const next = input
      .map((s) => ({ name: String(s?.name ?? '').trim().slice(0, 40), was: key(s?.was) }))
      .filter((s) => s.name);
    if (next.length > 40) return 'Una categoría admite hasta 40 subcategorías.';
    const repeated = next.find((s, i) => next.findIndex((o) => key(o.name) === key(s.name)) !== i);
    if (repeated) return `La subcategoría «${repeated.name}» está repetida.`;

    const products = this.db.productsByOrg[organizationId] ?? [];
    // Las promociones buscan por nombre: dos categorías con la misma subcategoría se mezclarían
    for (const other of this.db.categoriesByOrg[organizationId] ?? []) {
      if (other.id === category.id) continue;
      const taken = new Set(subcategoriesOf(other, products).map(key));
      const clash = next.find((s) => taken.has(key(s.name)));
      if (clash) {
        return `«${clash.name}» ya es subcategoría de ${other.name}. Usa otro nombre, por ejemplo «${category.name} ${clash.name.toLowerCase()}».`;
      }
    }

    const before = subcategoriesOf(category, products).map(key);
    const renamed = new Map(next.filter((s) => s.was).map((s) => [s.was, s.name]));
    const kept = new Set(next.map((s) => key(s.name)));
    const removed = before.filter((name) => !renamed.has(name) && !kept.has(name));
    const promotions = this.promotionsOf(organizationId);
    for (const promo of promotions) {
      const used = [
        ...(promo.applicableSubcategories ?? []),
        ...(promo.gift?.subcategories ?? []),
      ].find((s) => removed.includes(key(s)));
      if (used) {
        return `La promoción «${promo.label}» usa la subcategoría «${used}». Quítala primero de la promoción.`;
      }
    }

    category.subcategories = next.map((s) => s.name);
    for (const product of products) {
      const current = key(product.subcategory);
      if (product.categoryId !== category.id || !current) continue;
      if (renamed.has(current)) product.subcategory = renamed.get(current)!;
      else if (removed.includes(current)) product.subcategory = null;
    }
    for (const promo of promotions) {
      const rename = (s: string) => (before.includes(key(s)) ? (renamed.get(key(s)) ?? s) : s);
      promo.applicableSubcategories = promo.applicableSubcategories?.map(rename);
      if (promo.gift?.subcategories) {
        promo.gift.subcategories = promo.gift.subcategories.map(rename);
      }
    }
    return null;
  }

  private promotionsOf(organizationId: string): DemoPromotion[] {
    return this.db.branches
      .filter((b) => b.organizationId === organizationId)
      .flatMap((b) => this.db.floorsByBranch[b.id]?.promotions ?? []);
  }

  /** Productos válidos de un combo; un combo no puede llevar otro combo ni a sí mismo */
  private comboLinesOf(
    products: readonly CatalogProduct[],
    lines: ComboLine[],
    ownId: string | undefined,
  ): { lines: ComboLine[]; error?: string } {
    const quantities = new Map<string, number>();
    for (const line of lines) {
      const part = products.find((p) => p.id === line?.productId);
      if (!part) return { lines: [], error: 'Un producto del combo ya no existe. Vuelve a elegirlo.' };
      if (part.id === ownId || part.isCombo) {
        return { lines: [], error: `«${part.name}» es un combo y no puede ir dentro de otro.` };
      }
      const quantity = Math.round(Number(line.quantity));
      if (!(quantity >= 1 && quantity <= 50)) {
        return { lines: [], error: `Revisa la cantidad de «${part.name}» en el combo.` };
      }
      quantities.set(part.id, (quantities.get(part.id) ?? 0) + quantity);
    }
    return { lines: [...quantities].map(([productId, quantity]) => ({ productId, quantity })) };
  }

  updateCategory(
    organizationId: string,
    categoryId: string,
    input: { name?: string; onlineVisible?: boolean; subcategories?: SubcategoryInput[] },
    actor: { userId: string; fullName: string },
  ): { ok: boolean; error?: string; category?: CatalogCategory } {
    const list = this.db.categoriesByOrg[organizationId] ?? [];
    const category = list.find((c) => c.id === categoryId);
    if (!category) return { ok: false, error: 'Categoría no encontrada.' };
    const name = (input.name ?? category.name).trim();
    if (name.length < 2) {
      return { ok: false, error: 'Escribe un nombre de categoría de al menos 2 caracteres.' };
    }
    if (list.some((c) => c.id !== categoryId && c.name.toLowerCase() === name.toLowerCase())) {
      return { ok: false, error: `Ya existe la categoría «${name}».` };
    }
    if (Array.isArray(input.subcategories)) {
      const problem = this.saveSubcategories(organizationId, category, input.subcategories);
      if (problem) return { ok: false, error: problem };
    }
    category.name = name;
    if (typeof input.onlineVisible === 'boolean') category.onlineVisible = input.onlineVisible;
    this.persistAndAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'catalog.category_updated',
      targetType: 'category',
      targetId: categoryId,
      reason: `Categoría ${name}: ${category.onlineVisible === false ? 'oculta' : 'visible'} en línea`,
    });
    return { ok: true, category };
  }

  deleteCategory(
    organizationId: string,
    categoryId: string,
    actor: { userId: string; fullName: string },
  ): { ok: boolean; error?: string } {
    const list = this.db.categoriesByOrg[organizationId] ?? [];
    const category = list.find((c) => c.id === categoryId);
    if (!category) return { ok: false, error: 'Categoría no encontrada.' };
    const used = (this.db.productsByOrg[organizationId] ?? []).filter(
      (p) => p.categoryId === categoryId,
    ).length;
    if (used > 0) {
      return {
        ok: false,
        error: `«${category.name}» tiene ${used} producto(s). Cámbialos de categoría antes de eliminarla.`,
      };
    }
    const promo = this.promotionsOf(organizationId).find(
      (p) =>
        p.applicableCategories?.includes(categoryId) || p.gift?.categories?.includes(categoryId),
    );
    if (promo) {
      return {
        ok: false,
        error: `La promoción «${promo.label}» usa la categoría «${category.name}». Quítala primero de la promoción.`,
      };
    }
    this.db.categoriesByOrg[organizationId] = list.filter((c) => c.id !== categoryId);
    this.persistAndAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'catalog.category_deleted',
      targetType: 'category',
      targetId: categoryId,
      reason: `Categoría eliminada: ${category.name}`,
    });
    return { ok: true };
  }

  /** Alta rápida de un área de preparación desde el producto */
  createPrepArea(
    organizationId: string,
    branchId: string,
    input: { name?: string; kind?: string },
    actor: { userId: string; fullName: string },
  ): { ok: boolean; error?: string; prepArea?: BranchOperationalConfig['prepAreas'][number] } {
    const config = this.getBranchConfig(organizationId, branchId);
    const name = (input.name ?? '').trim().slice(0, 40);
    if (name.length < 2) return { ok: false, error: 'Escribe el nombre del área.' };
    if (config.prepAreas.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      return { ok: false, error: `Ya existe el área «${name}».` };
    }
    const kind = (['cocina', 'barra', 'postres'] as const).find((k) => k === input.kind) ?? 'otro';
    const prepArea: PrepAreaConfig = { id: `prep-${crypto.randomUUID()}`, branchId, name, kind };
    this.saveBranchConfig(
      organizationId,
      branchId,
      { ...config, prepAreas: [...config.prepAreas, prepArea] },
      actor,
    );
    return { ok: true, prepArea };
  }

  upsertProduct(
    organizationId: string,
    input: Partial<CatalogProduct> & { id?: string },
    actor: { userId: string; fullName: string },
  ): { ok: boolean; error?: string; product?: CatalogProduct } {
    const list = this.db.productsByOrg[organizationId] ?? [];
    const existing = input.id ? list.find((p) => p.id === input.id) : null;

    const name = (input.name ?? existing?.name ?? '').trim();
    if (name.length < 2) {
      return { ok: false, error: 'El nombre del producto es obligatorio.' };
    }
    const basePriceCents = input.basePriceCents ?? existing?.basePriceCents ?? -1;
    if (!Number.isInteger(basePriceCents) || basePriceCents < 0) {
      return { ok: false, error: 'El precio base debe ser un importe válido en centavos.' };
    }

    const categories = this.db.categoriesByOrg[organizationId] ?? [];
    const categoryId = input.categoryId ?? existing?.categoryId ?? categories[0]?.id ?? 'cat-general';
    const sku = (input.sku ?? existing?.sku ?? `SKU-${Date.now().toString(36).toUpperCase()}`).trim().toUpperCase();

    const isCombo = input.isCombo ?? existing?.isCombo ?? false;
    let comboLines = isCombo ? (existing?.comboLines ?? []) : [];
    if (isCombo && Array.isArray(input.comboLines)) {
      const checked = this.comboLinesOf(list, input.comboLines, existing?.id);
      if (checked.error) return { ok: false, error: checked.error };
      comboLines = checked.lines;
    }
    if (isCombo && existing) {
      const parent = list.find((p) => p.comboLines?.some((l) => l.productId === existing.id));
      if (parent) {
        return {
          ok: false,
          error: `«${existing.name}» va dentro del combo «${parent.name}»: no puede ser también un combo.`,
        };
      }
    }
    const comboItems = comboLines.length
      ? comboLines.map(
          (l) => `${l.quantity}× ${list.find((p) => p.id === l.productId)?.name ?? 'Producto'}`,
        )
      : isCombo
        ? (input.comboItems ?? existing?.comboItems ?? [])
        : [];

    const now = new Date().toISOString();
    const nextProduct: CatalogProduct = {
      id: existing?.id ?? `prod-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      sku,
      name,
      categoryId,
      basePriceCents,
      costMode: input.costMode ?? existing?.costMode ?? 'manual',
      costCents:
        (input.costMode ?? existing?.costMode ?? 'manual') === 'auto_recipe'
          ? null
          : input.costCents !== undefined
            ? input.costCents
            : (existing?.costCents ?? null),
      branchChannelPrices: input.branchChannelPrices ?? existing?.branchChannelPrices ?? [],
      description: input.description ?? existing?.description ?? '',
      imageUrl: input.imageUrl !== undefined ? input.imageUrl : (existing?.imageUrl ?? null),
      prepTimeMinutes:
        input.prepTimeMinutes !== undefined
          ? input.prepTimeMinutes
          : (existing?.prepTimeMinutes ?? null),
      platformMarkupPercent:
        input.platformMarkupPercent !== undefined
          ? input.platformMarkupPercent
          : (existing?.platformMarkupPercent ?? 30),
      subcategory:
        input.subcategory !== undefined
          ? (input.subcategory ? input.subcategory.trim() : null)
          : (existing?.subcategory ?? null),
      eligibleForPromos:
        input.eligibleForPromos !== undefined
          ? input.eligibleForPromos
          : (existing?.eligibleForPromos ?? true),
      allowSellAlone: input.allowSellAlone ?? existing?.allowSellAlone ?? true,
      onlineVisibility: input.onlineVisibility ?? existing?.onlineVisibility ?? 'by_category',
      trackStock: input.trackStock ?? existing?.trackStock ?? false,
      sellWithoutStock: input.sellWithoutStock ?? existing?.sellWithoutStock ?? true,
      supplierId:
        input.supplierId !== undefined ? input.supplierId || null : (existing?.supplierId ?? null),
      isCombo,
      comboItems,
      comboLines,
      isFavorite: input.isFavorite ?? existing?.isFavorite ?? false,
      available: input.available ?? existing?.available ?? true,
      prepAreaId: input.prepAreaId !== undefined ? input.prepAreaId : (existing?.prepAreaId ?? null),
      variants: input.variants ?? existing?.variants ?? [],
      modifierGroups: input.modifierGroups ?? existing?.modifierGroups ?? [],
      updatedAt: now,
    };

    this.db.productsByOrg[organizationId] = existing
      ? list.map((p) => (p.id === existing.id ? nextProduct : p))
      : [...list, nextProduct];
    // Su existencia por pieza lleva el mismo nombre y costo que el producto
    if (existing) {
      const costCents = nextProduct.costMode === 'manual' ? nextProduct.costCents : null;
      for (const piece of this.piecesOfProduct(organizationId, existing.id)) {
        if (piece.name === existing.name) piece.name = name;
        if (costCents !== null && costCents !== existing.costCents) {
          piece.avgCostPerMajorUnitCents = costCents;
        }
      }
    }
    if (existing && existing.name !== name) {
      const renamedList = this.db.productsByOrg[organizationId]!;
      for (const combo of renamedList) {
        if (!combo.comboLines?.some((l) => l.productId === existing.id)) continue;
        combo.comboItems = combo.comboLines.map(
          (l) => `${l.quantity}× ${renamedList.find((p) => p.id === l.productId)?.name ?? 'Producto'}`,
        );
      }
    }

    this.appendAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: existing ? 'catalog.product_updated' : 'catalog.product_created',
      targetType: 'product',
      targetId: nextProduct.id,
      reason: `${existing ? 'Actualizado' : 'Creado'} producto ${nextProduct.name} (${nextProduct.sku})`,
    });
    this.saveToDisk(this.db);
    return { ok: true, product: nextProduct };
  }

  private piecesOfProduct(organizationId: string, productId: string) {
    return this.db.branches
      .filter((b) => b.organizationId === organizationId)
      .flatMap((b) => this.db.ingredientsByBranch[b.id] ?? [])
      .filter((i) => i.productId === productId);
  }

  /** Al borrar el producto se va su existencia; si otra receta la usa, queda como ingrediente */
  private removePiecesOfProduct(organizationId: string, productId: string): void {
    const recipes = this.db.productRecipesByOrg[organizationId] ?? [];
    const others = [
      ...recipes.filter((r) => r.productId !== productId),
      ...(this.db.subRecipesByOrg[organizationId] ?? []),
    ];
    const pieces = this.piecesOfProduct(organizationId, productId);
    if (pieces.length === 0) return;
    const ids = new Set(pieces.map((i) => i.id));
    const used = others.some((r) => r.lines.some((l) => ids.has(l.refId)));
    for (const piece of pieces) {
      if (used) delete piece.productId;
      else {
        this.db.ingredientsByBranch[piece.branchId] = this.db.ingredientsByBranch[
          piece.branchId
        ]!.filter((i) => i.id !== piece.id);
      }
    }
    this.db.productRecipesByOrg[organizationId] = recipes.filter(
      (r) => r.productId !== productId || r.lines.some((l) => !ids.has(l.refId)),
    );
  }

  deleteProduct(
    organizationId: string,
    productId: string,
    actor: { userId: string; fullName: string },
  ): { ok: boolean; error?: string } {
    const list = this.db.productsByOrg[organizationId] ?? [];
    const target = list.find((p) => p.id === productId);
    if (!target) {
      return { ok: false, error: 'Producto no encontrado en tu catálogo.' };
    }
    const combo = list.find((p) => p.comboLines?.some((l) => l.productId === productId));
    if (combo) {
      return {
        ok: false,
        error: `«${target.name}» va en el combo «${combo.name}». Quítalo primero del combo.`,
      };
    }
    // Sin su último producto, la promoción aplicaría a todo el menú
    const promo = this.promotionsOf(organizationId).find(
      (p) => p.gift?.productId === productId || p.applicableProductIds?.includes(productId),
    );
    if (promo) {
      return {
        ok: false,
        error: `La promoción «${promo.label}» usa «${target.name}». Quítalo primero de la promoción.`,
      };
    }
    this.db.productsByOrg[organizationId] = list.filter((p) => p.id !== productId);
    this.removePiecesOfProduct(organizationId, productId);
    this.appendAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'catalog.product_deleted',
      targetType: 'product',
      targetId: productId,
      reason: `Producto eliminado: ${target.name} (${target.sku})`,
    });
    this.saveToDisk(this.db);
    return { ok: true };
  }

  previewCsvImport(organizationId: string, csvText: string): CsvImportPreviewRow[] {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length === 0) return [];

    // Detectar si la primera línea es encabezado
    const firstLower = lines[0]!.toLowerCase();
    const hasHeader =
      firstLower.includes('sku') ||
      firstLower.includes('nombre') ||
      firstLower.includes('precio');
    const dataLines = hasHeader ? lines.slice(1) : lines;

    const categories = this.db.categoriesByOrg[organizationId] ?? [];
    const seenSkus = new Set<string>();

    return dataLines.map((line, index) => {
      const cols = line.split(',').map((c) => c.trim());
      const [skuRaw = '', name = '', categoryName = '', pricePesosRaw = '', isComboRaw = 'no'] = cols;
      const sku = skuRaw.toUpperCase();
      const errors: string[] = [];

      if (!sku) errors.push('Falta el SKU.');
      if (sku && seenSkus.has(sku)) errors.push(`SKU «${sku}» repetido dentro del archivo.`);
      if (sku) seenSkus.add(sku);

      if (name.length < 2) errors.push('Nombre de producto vacío o muy corto.');

      const parsedPesos = Number.parseFloat(pricePesosRaw.replace('$', ''));
      const parsedPriceCents =
        !Number.isNaN(parsedPesos) && parsedPesos > 0
          ? Math.round(parsedPesos * 100)
          : null;

      if (parsedPriceCents === null) {
        errors.push(`Precio inválido («${pricePesosRaw || 'vacío'}»). Debe ser mayor a 0.`);
      }

      if (!categoryName) {
        errors.push('Falta la categoría.');
      } else if (
        categories.length > 0 &&
        !categories.some((c) => c.name.toLowerCase() === categoryName.toLowerCase())
      ) {
        // Permitimos crear categoría nueva si no existe, pero avisamos solo si está vacía
      }

      return {
        rowNumber: hasHeader ? index + 2 : index + 1,
        sku,
        name,
        categoryName,
        pricePesosRaw,
        isComboRaw,
        valid: errors.length === 0,
        errors,
        parsedPriceCents,
      };
    });
  }

  commitCsvImport(
    organizationId: string,
    csvText: string,
    actor: { userId: string; fullName: string },
  ) {
    const rows = this.previewCsvImport(organizationId, csvText);
    const categories = [...(this.db.categoriesByOrg[organizationId] ?? [])];
    const products = [...(this.db.productsByOrg[organizationId] ?? [])];

    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const errors: Array<{ rowNumber: number; errors: string[] }> = [];
    const now = new Date().toISOString();

    for (const row of rows) {
      if (!row.valid || row.parsedPriceCents === null) {
        skippedCount += 1;
        errors.push({ rowNumber: row.rowNumber, errors: row.errors });
        continue;
      }

      let cat = categories.find(
        (c) => c.name.toLowerCase() === row.categoryName.toLowerCase(),
      );
      if (!cat) {
        cat = {
          id: `cat-${Date.now().toString(36)}-${categories.length + 1}`,
          name: row.categoryName,
          sortOrder: categories.length + 1,
          active: true,
        };
        categories.push(cat);
      }

      const existingIdx = products.findIndex(
        (p) =>
          p.sku.toLowerCase() === row.sku.toLowerCase() ||
          p.name.toLowerCase() === row.name.toLowerCase(),
      );
      const isCombo = ['si', 'sí', 'true', '1'].includes(row.isComboRaw.toLowerCase());

      if (existingIdx >= 0) {
        const prev = products[existingIdx]!;
        products[existingIdx] = {
          ...prev,
          sku: row.sku,
          name: row.name,
          categoryId: cat.id,
          basePriceCents: row.parsedPriceCents,
          isCombo,
          updatedAt: now,
        };
        updatedCount += 1;
      } else {
        products.push({
          id: `prod-csv-${Date.now().toString(36)}-${products.length + 1}`,
          sku: row.sku,
          name: row.name,
          categoryId: cat.id,
          basePriceCents: row.parsedPriceCents,
          costCents: null,
          costMode: 'auto_recipe',
          branchChannelPrices: [],
          description: 'Importado mediante CSV',
          imageUrl: null,
          prepTimeMinutes: null,
          platformMarkupPercent: 30,
          allowSellAlone: true,
          onlineVisibility: 'by_category',
          trackStock: false,
          sellWithoutStock: true,
          isCombo,
          comboItems: [],
          isFavorite: false,
          available: true,
          prepAreaId: null,
          variants: [],
          modifierGroups: [],
          updatedAt: now,
        });
        createdCount += 1;
      }
    }

    this.db.categoriesByOrg[organizationId] = categories;
    this.db.productsByOrg[organizationId] = products;

    this.appendAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'catalog.csv_imported',
      targetType: 'catalog',
      targetId: organizationId,
      reason: `Importación CSV: ${createdCount} creados, ${updatedCount} actualizados, ${skippedCount} con error`,
    });
    this.saveToDisk(this.db);

    return { createdCount, updatedCount, skippedCount, errors };
  }

  validateProductSelection(
    organizationId: string,
    branchId: string,
    payload: {
      productId: string;
      channel?: SalesChannel;
      variantId?: string | null;
      selectedOptionIds: string[];
    },
  ) {
    const products = this.db.productsByOrg[organizationId] ?? [];
    const product = products.find((p) => p.id === payload.productId);
    if (!product) {
      return { ok: false, error: 'Producto no encontrado en el catálogo de tu empresa.' };
    }
    if (!product.available) {
      return { ok: false, error: `El producto «${product.name}» está marcado como agotado.` };
    }
    return evaluateProductSelection(product, {
      branchId,
      channel: payload.channel ?? 'mesa',
      variantId: payload.variantId,
      selectedOptionIds: payload.selectedOptionIds,
    });
  }

  getBranchConfig(organizationId: string, branchId: string): BranchOperationalConfig {
    const branch = this.findBranchScoped(organizationId, branchId);
    if (!branch) {
      return { branchId, registers: [], shifts: [], prepAreas: [] };
    }
    const existing = this.db.configByBranch[branch.id];
    if (existing) return existing;

    const fresh: BranchOperationalConfig = {
      branchId: branch.id,
      registers: [{ id: `reg-${branch.id}-1`, branchId: branch.id, name: 'Caja Principal', active: true }],
      shifts: [{ id: `shift-${branch.id}-1`, branchId: branch.id, name: 'Turno Único', startTime: '12:00', endTime: '23:00' }],
      prepAreas: [{ id: `prep-${branch.id}-1`, branchId: branch.id, name: 'Cocina General', kind: 'cocina' }],
    };
    this.db.configByBranch[branch.id] = fresh;
    return fresh;
  }

  saveBranchConfig(
    organizationId: string,
    branchId: string,
    config: BranchOperationalConfig,
    actor: { userId: string; fullName: string },
  ): BranchOperationalConfig | null {
    const branch = this.findBranchScoped(organizationId, branchId);
    if (!branch) return null;

    const sanitized: BranchOperationalConfig = {
      branchId: branch.id,
      registers: config.registers.map((r) => ({ ...r, branchId: branch.id })),
      shifts: config.shifts.map((s) => ({ ...s, branchId: branch.id })),
      prepAreas: config.prepAreas.map((p) => ({ ...p, branchId: branch.id })),
    };

    this.db.configByBranch[branch.id] = sanitized;
    this.appendAudit({
      organizationId,
      branchId: branch.id,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'branch.config_updated',
      targetType: 'branch_config',
      targetId: branch.id,
      reason: `Configuración operativa guardada (${sanitized.registers.length} cajas, ${sanitized.shifts.length} turnos, ${sanitized.prepAreas.length} áreas)`,
    });
    this.saveToDisk(this.db);
    return sanitized;
  }

  listOrganizationMembers(organizationId: string): MemberRecord[] {
    return this.db.memberships
      .filter((m) => m.organizationId === organizationId)
      .map(({ organizationId: _org, ...rest }) => {
        void _org;
        return rest;
      });
  }

  listOrganizationInvitations(organizationId: string): InvitationRecord[] {
    return this.db.invitations.filter((inv) => inv.organizationId === organizationId);
  }

  createInvitation(params: {
    organizationId: string;
    email: string;
    fullName?: string;
    role: MembershipRole;
    branchIds: string[];
    allowedViews?: UserViewKey[];
    /** Gerente con todas las pantallas */
    administrator?: boolean;
    /** Falso: quien invita no puede dar ni quitar el copiloto */
    canGrantCopilot?: boolean;
    actor: { userId: string; fullName: string };
  }): InvitationRecord {
    const validBranchIds = this.db.branches
      .filter(
        (b) =>
          b.organizationId === params.organizationId &&
          params.branchIds.includes(b.id),
      )
      .map((b) => b.id);

    const sanitizedViews = Array.isArray(params.allowedViews)
      ? Array.from(
          new Set(
            params.allowedViews.filter((v): v is UserViewKey =>
              (ALL_USER_VIEWS as readonly string[]).includes(v),
            ),
          ),
        )
      : [];
    let resolvedViews =
      sanitizedViews.length > 0
        ? sanitizedViews
        : resolveMemberAllowedViews(params.role);

    const invitation: InvitationRecord = {
      id: `inv-${Date.now().toString(36)}`,
      organizationId: params.organizationId,
      email: params.email.trim().toLowerCase(),
      role: params.role,
      ...(params.administrator ? { administrator: true } : {}),
      branchIds: validBranchIds,
      status: 'pending',
      invitedByName: params.actor.fullName,
      createdAt: new Date().toISOString(),
    };

    this.db.invitations.unshift(invitation);

    // Crear o actualizar de inmediato la membresía del colaborador para configurar PIN y permisos de pantallas al instante
    const displayName =
      params.fullName?.trim() || invitation.email.split('@')[0] || 'Colaborador';
    const existingMember = this.db.memberships.find(
      (m) =>
        m.organizationId === params.organizationId &&
        m.email.toLowerCase() === invitation.email,
    );
    if (params.canGrantCopilot === false) {
      const had = existingMember
        ? resolveMemberAllowedViews(existingMember.role, existingMember.allowedViews).includes('copiloto')
        : params.role === 'manager';
      resolvedViews = resolvedViews.filter((v) => v !== 'copiloto');
      if (had) resolvedViews.push('copiloto');
    }
    const administratorProfile = params.administrator
      ? resolveOperationalProfile('manager', { profileKey: 'administrador' })
      : null;
    if (!existingMember) {
      const stamp = Date.now().toString(36);
      const userId = `usr-inv-${stamp}`;
      if (!this.db.users.some((u) => u.email.toLowerCase() === invitation.email)) {
        this.db.users.push({
          id: userId,
          email: invitation.email,
          fullName: displayName,
        });
      }
      this.db.memberships.push({
        membershipId: `mem-inv-${stamp}`,
        userId,
        organizationId: params.organizationId,
        email: invitation.email,
        fullName: displayName,
        role: params.role,
        branchIds: validBranchIds,
        status: 'active',
        pinCode: null,
        allowedViews: resolvedViews,
        viewsVersion: VIEWS_VERSION,
        ...(administratorProfile ? { operationalProfile: administratorProfile } : {}),
        revokedAt: null,
      });
    } else if (existingMember.role !== 'owner') {
      existingMember.role = params.role;
      existingMember.branchIds = validBranchIds;
      existingMember.allowedViews = resolvedViews;
      existingMember.viewsVersion = VIEWS_VERSION;
      if (administratorProfile) existingMember.operationalProfile = administratorProfile;
      else if (existingMember.operationalProfile?.profileKey === 'administrador') {
        existingMember.operationalProfile = null;
      }
      existingMember.status = 'active';
      existingMember.revokedAt = null;
      if (params.fullName?.trim()) {
        existingMember.fullName = params.fullName.trim();
      }
    }

    this.appendAudit({
      organizationId: params.organizationId,
      branchId: validBranchIds[0] ?? null,
      actorUserId: params.actor.userId,
      actorName: params.actor.fullName,
      action: 'invitation.created',
      targetType: 'invitation',
      targetId: invitation.id,
      reason: `Invitación a ${invitation.email} con rol ${invitation.role} (${resolvedViews.length} pantalla(s))`,
    });
    this.saveToDisk(this.db);
    return invitation;
  }

  updateRestaurantProfile(params: {
    organizationId: string;
    branchId: string;
    organizationName?: string;
    branchName?: string;
    brandTitle?: string;
    scheduleLabel?: string;
    slug?: string;
    actor: { userId: string; fullName: string };
  }): {
    organization: OrganizationSummary;
    branch: BranchSummary;
    storefrontSlug: string;
    storefrontSubdomain: string;
  } {
    const org = this.db.organizations.find((o) => o.id === params.organizationId);
    const branch = this.db.branches.find(
      (b) => b.id === params.branchId && b.organizationId === params.organizationId,
    );
    if (!org || !branch) {
      throw new Error('Organización o sucursal no encontrada.');
    }

    const cleanOrgName = params.organizationName?.trim();
    const cleanBranchName = params.branchName?.trim();
    const cleanBrandTitle = params.brandTitle?.trim();
    const cleanSchedule = params.scheduleLabel?.trim();

    if (cleanOrgName) {
      org.name = cleanOrgName;
      const sub = this.db.saasSubscriptionsByOrg[org.id];
      if (sub) {
        sub.organizationName = cleanOrgName;
      }
    }
    if (cleanBranchName) {
      branch.name = cleanBranchName;
    }

    const sf = this.db.storefrontByBranch[branch.id];
    const requestedSlug = params.slug
      ?.trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');

    if (sf) {
      if (cleanBrandTitle) {
        sf.brandTitle = cleanBrandTitle;
      } else if (cleanOrgName) {
        sf.brandTitle = cleanOrgName;
      }
      if (cleanSchedule) {
        sf.scheduleLabel = cleanSchedule;
      }
      if (requestedSlug && requestedSlug.length >= 3) {
        const collision = Object.values(this.db.storefrontByBranch).some(
          (other) => other.branchId !== branch.id && other.slug === requestedSlug,
        );
        if (!collision) {
          sf.slug = requestedSlug;
          sf.subdomain = `${requestedSlug}.restia.mx`;
          org.slug = requestedSlug;
        }
      }
      sf.updatedAt = new Date().toISOString();
    }

    this.appendAudit({
      organizationId: org.id,
      branchId: branch.id,
      actorUserId: params.actor.userId,
      actorName: params.actor.fullName,
      action: 'organization.profile_updated',
      targetType: 'organization',
      targetId: org.id,
      reason: `Perfil actualizado: "${org.name}" · Sucursal "${branch.name}"`,
    });
    this.saveToDisk(this.db);

    return {
      organization: org,
      branch,
      storefrontSlug: sf?.slug ?? org.slug,
      storefrontSubdomain: sf?.subdomain ?? `${org.slug}.restia.mx`,
    };
  }

  deleteMember(params: {
    organizationId: string;
    membershipId: string;
    actor: { userId: string; fullName: string };
  }): { ok: boolean; error?: string } {
    const idx = this.db.memberships.findIndex(
      (m) =>
        m.organizationId === params.organizationId &&
        m.membershipId === params.membershipId,
    );
    if (idx === -1) {
      return { ok: false, error: 'Miembro no encontrado en tu empresa.' };
    }
    const target = this.db.memberships[idx]!;
    if (target.role === 'owner') {
      return { ok: false, error: 'No se puede eliminar al dueño de la empresa.' };
    }

    this.db.memberships.splice(idx, 1);
    const normalizedEmail = target.email.toLowerCase();
    this.db.invitations = this.db.invitations.filter(
      (inv) =>
        !(
          inv.organizationId === params.organizationId &&
          inv.email.toLowerCase() === normalizedEmail
        ),
    );

    this.appendAudit({
      organizationId: params.organizationId,
      branchId: target.branchIds[0] ?? null,
      actorUserId: params.actor.userId,
      actorName: params.actor.fullName,
      action: 'membership.deleted',
      targetType: 'membership',
      targetId: target.membershipId,
      reason: `Usuario eliminado permanentemente: ${target.fullName} (${target.email})`,
    });
    this.saveToDisk(this.db);
    return { ok: true };
  }

  setMembershipStatus(params: {
    organizationId: string;
    membershipId: string;
    status: 'active' | 'revoked';
    reason: string;
    actor: { userId: string; fullName: string };
  }): { ok: boolean; error?: string; member?: MemberRecord } {
    const target = this.db.memberships.find(
      (m) =>
        m.organizationId === params.organizationId &&
        m.membershipId === params.membershipId,
    );

    if (!target) {
      return { ok: false, error: 'Miembro no encontrado en tu empresa.' };
    }
    if (target.role === 'owner' && params.status === 'revoked') {
      return { ok: false, error: 'No se puede revocar al dueño de la empresa.' };
    }

    target.status = params.status;
    target.revokedAt = params.status === 'revoked' ? new Date().toISOString() : null;
    // Al reactivarlo tendrá que entrar de nuevo: sus dispositivos anteriores no reviven
    if (params.status === 'revoked') target.sessionsValidAfter = target.revokedAt;

    this.appendAudit({
      organizationId: params.organizationId,
      branchId: target.branchIds[0] ?? null,
      actorUserId: params.actor.userId,
      actorName: params.actor.fullName,
      action:
        params.status === 'revoked' ? 'membership.revoked' : 'membership.restored',
      targetType: 'membership',
      targetId: target.membershipId,
      reason: params.reason || `Cambio de estado a ${params.status} para ${target.email}`,
    });
    this.saveToDisk(this.db);
    const { organizationId: _org, ...clean } = target;
    void _org;
    return { ok: true, member: clean };
  }

  /** Cierra las sesiones de un colaborador o, sin `membershipId`, las de toda la empresa. */
  closeSessions(params: {
    organizationId: string;
    membershipId?: string;
    actor: { userId: string; fullName: string };
  }): number {
    const targets = this.db.memberships.filter(
      (m) =>
        m.organizationId === params.organizationId &&
        (!params.membershipId || m.membershipId === params.membershipId),
    );
    if (targets.length === 0) return 0;
    const now = new Date().toISOString();
    for (const target of targets) target.sessionsValidAfter = now;
    this.appendAudit({
      organizationId: params.organizationId,
      branchId: null,
      actorUserId: params.actor.userId,
      actorName: params.actor.fullName,
      action: 'membership.sessions_closed',
      targetType: params.membershipId ? 'membership' : 'organization',
      targetId: params.membershipId ?? params.organizationId,
      reason: params.membershipId
        ? `Sesiones cerradas en todos los dispositivos de ${targets[0]!.email}`
        : 'Sesiones cerradas en todos los dispositivos de la empresa',
    });
    this.saveToDisk(this.db);
    return targets.length;
  }

  updateMembershipBranches(params: {
    organizationId: string;
    membershipId: string;
    branchIds: string[];
    actor: { userId: string; fullName: string };
  }): { ok: boolean; error?: string; member?: MemberRecord } {
    const target = this.db.memberships.find(
      (m) =>
        m.organizationId === params.organizationId &&
        m.membershipId === params.membershipId,
    );
    if (!target) {
      return { ok: false, error: 'Miembro no encontrado en tu empresa.' };
    }

    const validBranchIds = this.db.branches
      .filter(
        (b) =>
          b.organizationId === params.organizationId &&
          params.branchIds.includes(b.id),
      )
      .map((b) => b.id);

    target.branchIds = validBranchIds;
    this.appendAudit({
      organizationId: params.organizationId,
      branchId: validBranchIds[0] ?? null,
      actorUserId: params.actor.userId,
      actorName: params.actor.fullName,
      action: 'membership.branches_updated',
      targetType: 'membership',
      targetId: target.membershipId,
      reason: `Sucursales asignadas actualizadas (${validBranchIds.length})`,
    });
    this.saveToDisk(this.db);
    const { organizationId: _org, ...clean } = target;
    void _org;
    return { ok: true, member: clean };
  }

  getOnboarding(organizationId: string): OnboardingState {
    const existing = this.db.onboardingByOrg[organizationId];
    if (existing) return existing;

    const org = this.findOrganizationById(organizationId);
    const fresh: OnboardingState = {
      organizationId,
      currentStep: 1,
      completedSteps: [],
      businessName: org?.name ?? 'Mi Restaurante',
      city: 'Mazatlán, Sinaloa',
      timezone: org?.timezone ?? 'America/Mazatlan',
      openTime: '12:00',
      closeTime: '23:00',
      workDays: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'],
      completedAt: null,
      updatedAt: new Date().toISOString(),
    };
    this.db.onboardingByOrg[organizationId] = fresh;
    return fresh;
  }

  updateOnboarding(
    organizationId: string,
    patch: Partial<OnboardingState> & { markCompleted?: boolean },
    actor: { userId: string; fullName: string },
  ): OnboardingState {
    const current = this.getOnboarding(organizationId);
    const now = new Date().toISOString();

    const completedSet = new Set<number>([
      ...current.completedSteps,
      ...(patch.completedSteps ?? []),
    ]);

    const next: OnboardingState = {
      ...current,
      currentStep: patch.currentStep ?? current.currentStep,
      completedSteps: Array.from(completedSet).sort((a, b) => a - b),
      businessName: patch.businessName?.trim() || current.businessName,
      city: patch.city?.trim() || current.city,
      timezone: patch.timezone || current.timezone,
      openTime: patch.openTime || current.openTime,
      closeTime: patch.closeTime || current.closeTime,
      workDays: patch.workDays ?? current.workDays,
      completedAt: patch.markCompleted ? now : current.completedAt,
      updatedAt: now,
    };

    this.db.onboardingByOrg[organizationId] = next;

    // Actualizar nombre en organización si cambió en paso 1
    const org = this.findOrganizationById(organizationId);
    if (org && patch.businessName?.trim()) {
      org.name = patch.businessName.trim();
    }

    this.appendAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: patch.markCompleted ? 'onboarding.completed' : 'onboarding.step_saved',
      targetType: 'onboarding',
      targetId: organizationId,
      reason: `Paso ${next.currentStep} guardado en alta guiada`,
    });
    this.saveToDisk(this.db);
    return next;
  }

  listAuditLogs(organizationId: string): AuditLogEntry[] {
    return this.db.auditLogs
      .filter((log) => log.organizationId === organizationId)
      .slice(0, 50);
  }

  getRawDatabase(): PersistedTenantDatabase {
    return this.db;
  }

  updateMemberPin(
    organizationId: string,
    membershipId: string,
    pinCode: string | null,
    actor: { userId: string; fullName: string },
  ): MemberRecord {
    const target = this.db.memberships.find(
      (m) => m.organizationId === organizationId && m.membershipId === membershipId,
    );
    if (!target) {
      throw new Error('Miembro no encontrado en la organización.');
    }
    const cleanPin = pinCode?.trim() || null;
    if (cleanPin && !/^\d{4,6}$/.test(cleanPin)) {
      throw new Error('El PIN de autorización debe tener entre 4 y 6 dígitos numéricos.');
    }
    if (cleanPin === PUBLIC_DEMO_PIN) {
      throw new Error('Ese PIN es público (venía de fábrica). Elige otro.');
    }
    // El PIN anterior pudo quedar como PIN operativo; al cambiarlo deja de servir.
    const previousSecret = this.db.operationalPinSecretsByMembershipId?.[membershipId];
    if (
      previousSecret &&
      target.pinCode &&
      target.pinCode !== cleanPin &&
      this.verifyHashedOperationalPin(target.pinCode, previousSecret.hash)
    ) {
      delete this.db.operationalPinSecretsByMembershipId?.[membershipId];
      target.operationalPinConfigured = false;
    }
    target.pinCode = cleanPin;
    this.appendAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'team.member_pin_updated',
      targetType: 'membership',
      targetId: membershipId,
      reason: cleanPin
        ? `PIN de autorización asignado a ${target.fullName}`
        : `PIN de autorización removido de ${target.fullName}`,
    });
    this.saveToDisk(this.db);
    return target;
  }

  updateMemberViews(
    organizationId: string,
    membershipId: string,
    allowedViews: UserViewKey[],
    actor: { userId: string; fullName: string },
  ): MemberRecord {
    const target = this.db.memberships.find(
      (m) => m.organizationId === organizationId && m.membershipId === membershipId,
    );
    if (!target) {
      throw new Error('Miembro no encontrado en la organización.');
    }
    if (target.role === 'owner') {
      throw new Error('El Dueño siempre mantiene acceso a todas las pantallas.');
    }
    const valid = Array.from(
      new Set(
        allowedViews.filter((v): v is UserViewKey =>
          (ALL_USER_VIEWS as readonly string[]).includes(v),
        ),
      ),
    );
    if (valid.length === 0) {
      throw new Error('Selecciona al menos una pantalla visible para el colaborador.');
    }
    target.allowedViews = valid;
    target.viewsVersion = VIEWS_VERSION;
    this.appendAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'team.member_views_updated',
      targetType: 'membership',
      targetId: membershipId,
      reason: `Permisos de pantallas actualizados para ${target.fullName}: ${valid.join(', ')}`,
    });
    this.saveToDisk(this.db);
    return target;
  }

  private hashOperationalPin(pin: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
    return `scrypt$${salt}$${derived}`;
  }

  private verifyHashedOperationalPin(pin: string, stored: string): boolean {
    const parts = stored.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;
    const derived = crypto.scryptSync(pin, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  /** Compara el PIN de autorización (o el operativo) de un miembro; nunca acepta el PIN de fábrica. */
  matchesApprovalPin(membershipId: string, pin: string): boolean {
    if (!/^\d{4,6}$/.test(pin) || pin === PUBLIC_DEMO_PIN) return false;
    const member = this.findMembershipById(membershipId);
    if (!member) return false;
    if (member.pinCode && member.pinCode === pin) return true;
    const secret = this.db.operationalPinSecretsByMembershipId?.[membershipId];
    return Boolean(secret?.hash && this.verifyHashedOperationalPin(pin, secret.hash));
  }

  updateMemberOperationalProfile(
    organizationId: string,
    membershipId: string,
    input: {
      profileKey: OperationalProfileKey;
      homeRoute?: string;
      allowedZones?: string[];
      allowedStations?: string[];
      allowedActions?: OperationalActionKey[];
      accessStartTime?: string | null;
      accessEndTime?: string | null;
      validFrom?: string | null;
      validUntil?: string | null;
      strictWorkspaceMode?: boolean;
      deviceCode?: string | null;
      operationalPin?: string | null;
    },
    actor: { userId: string; fullName: string },
  ): MemberRecord {
    const target = this.db.memberships.find(
      (m) => m.organizationId === organizationId && m.membershipId === membershipId,
    );
    if (!target) {
      throw new Error('Miembro no encontrado en la organización.');
    }
    if (!OPERATIONAL_PROFILE_DEFAULTS[input.profileKey]) {
      throw new Error('Perfil operativo no reconocido.');
    }

    const cleanCode =
      input.deviceCode !== undefined
        ? input.deviceCode?.trim().toUpperCase() || null
        : (target.deviceCode ?? null);
    if (cleanCode) {
      const collision = this.db.memberships.find(
        (m) =>
          m.organizationId === organizationId &&
          m.membershipId !== membershipId &&
          m.deviceCode?.toLowerCase() === cleanCode.toLowerCase(),
      );
      if (collision) {
        throw new Error(
          `El código de empleado «${cleanCode}» ya está asignado a ${collision.fullName}.`,
        );
      }
    }

    // «Administrador» es un gerente con todo: elegirlo también cambia el rol
    if (input.profileKey === 'administrador') target.role = 'manager';
    const resolved: OperationalProfileConfig = resolveOperationalProfile(target.role, {
      profileKey: input.profileKey,
      homeRoute: input.homeRoute,
      allowedZones: (input.allowedZones ?? []).map((z) => z.trim()).filter(Boolean),
      allowedStations: (input.allowedStations ?? []).map((s) => s.trim()).filter(Boolean),
      allowedActions: input.allowedActions,
      accessStartTime: input.accessStartTime?.trim() || null,
      accessEndTime: input.accessEndTime?.trim() || null,
      validFrom: input.validFrom?.trim() || null,
      validUntil: input.validUntil?.trim() || null,
      strictWorkspaceMode: input.strictWorkspaceMode,
    });

    target.operationalProfile = resolved;
    target.deviceCode = cleanCode;

    if (input.operationalPin !== undefined) {
      this.db.operationalPinSecretsByMembershipId =
        this.db.operationalPinSecretsByMembershipId ?? {};
      const cleanPin = input.operationalPin?.trim() || null;
      if (cleanPin) {
        if (!/^\d{4,6}$/.test(cleanPin)) {
          throw new Error('El PIN operativo debe tener entre 4 y 6 dígitos numéricos.');
        }
        this.db.operationalPinSecretsByMembershipId[membershipId] = {
          hash: this.hashOperationalPin(cleanPin),
          failedAttempts: 0,
          lockedUntil: null,
        };
        target.operationalPinConfigured = true;
      } else {
        delete this.db.operationalPinSecretsByMembershipId[membershipId];
        target.operationalPinConfigured = false;
      }
    }

    this.appendAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'team.operational_profile_updated',
      targetType: 'membership',
      targetId: membershipId,
      reason: `Perfil operativo de ${target.fullName} actualizado a ${resolved.profileKey} (${resolved.homeRoute})`,
    });
    this.saveToDisk(this.db);
    return target;
  }

  verifyOperationalPinSwitch(
    organizationId: string,
    identifier: string,
    pin: string,
    actor: { userId: string; fullName: string; membershipId?: string },
    deviceLabel?: string,
  ): { membershipId: string } {
    const cleanId = identifier.trim().toLowerCase();
    const cleanPin = pin.trim();
    if (!cleanId || !/^\d{4,6}$/.test(cleanPin)) {
      throw new Error('Ingresa el código o correo del empleado y un PIN de 4 a 6 dígitos.');
    }

    const target = this.db.memberships.find(
      (m) =>
        m.organizationId === organizationId &&
        (m.deviceCode?.toLowerCase() === cleanId || m.email.toLowerCase() === cleanId),
    );
    if (!target) {
      throw new Error('Empleado no encontrado en esta empresa.');
    }
    if (target.status !== 'active') {
      throw new Error('El acceso de este empleado está revocado.');
    }

    const nowMs = Date.now();
    const todayIso = new Date(nowMs).toISOString().slice(0, 10);
    const prof = target.operationalProfile;
    if (prof?.validFrom && todayIso < prof.validFrom) {
      throw new Error('El acceso operativo de este empleado aún no inicia vigencia.');
    }
    if (prof?.validUntil && todayIso > prof.validUntil) {
      throw new Error('La vigencia de acceso operativo de este empleado ha expirado.');
    }

    this.db.operationalPinSecretsByMembershipId =
      this.db.operationalPinSecretsByMembershipId ?? {};
    const secret = this.db.operationalPinSecretsByMembershipId[target.membershipId];

    if (secret?.lockedUntil && new Date(secret.lockedUntil).getTime() > nowMs) {
      throw new Error('PIN bloqueado temporalmente por intentos fallidos. Intenta en 5 minutos.');
    }

    let valid = false;
    if (secret?.hash) {
      valid = this.verifyHashedOperationalPin(cleanPin, secret.hash);
    } else if (target.pinCode && target.pinCode === cleanPin) {
      valid = true;
      this.db.operationalPinSecretsByMembershipId[target.membershipId] = {
        hash: this.hashOperationalPin(cleanPin),
        failedAttempts: 0,
        lockedUntil: null,
      };
      target.operationalPinConfigured = true;
    }

    if (!valid) {
      if (secret) {
        secret.failedAttempts += 1;
        if (secret.failedAttempts >= 5) {
          secret.lockedUntil = new Date(nowMs + 5 * 60 * 1000).toISOString();
        }
        this.saveToDisk(this.db);
      }
      throw new Error('PIN incorrecto.');
    }

    if (secret) {
      secret.failedAttempts = 0;
      secret.lockedUntil = null;
    }

    this.appendAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'auth.device_employee_switched',
      targetType: 'membership',
      targetId: target.membershipId,
      reason: `Cambio de empleado en dispositivo${deviceLabel ? ` (${deviceLabel})` : ''}: ${actor.fullName} → ${target.fullName}`,
    });
    this.saveToDisk(this.db);
    return { membershipId: target.membershipId };
  }

  persistAndAudit(
    entry?: Omit<AuditLogEntry, 'id' | 'createdAt'>,
  ): void {
    if (entry) {
      this.appendAudit(entry);
    }
    this.saveToDisk(this.db);
  }

  private appendAudit(entry: Omit<AuditLogEntry, 'id' | 'createdAt'>): void {
    this.db.auditLogs.unshift({
      ...entry,
      id: `audit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    });
  }
}
