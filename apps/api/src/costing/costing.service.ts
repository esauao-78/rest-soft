import {
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import {
  computeIngredientLineCostCents,
  evaluateCostingScenario,
  resolveProductBasePriceCents,
  round2,
  unitCostCents,
  type CostingAllocationMethod,
  type CostingBudgetRecord,
  type CostingChannel,
  type CostingOverheadItem,
  type CostingOverviewResponse,
  type CostingRecipeInput,
  type ProductRecipe,
  type SessionContext,
} from '@mesa-norte/contracts';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';

export interface SaveCostingBudgetInput {
  periodMonth: string;
  channel: CostingChannel;
  channelCommissionRateDecimal?: number;
  openDaysPerMonth?: number;
  dailyUnitsLow?: number;
  dailyUnitsBase?: number;
  dailyUnitsHigh?: number;
  allocationMethod?: CostingAllocationMethod;
  semaphoreLowMarginPct?: number;
  semaphoreHealthyMarginPct?: number;
  overheadItems?: CostingOverheadItem[];
  recipes?: CostingRecipeInput[];
}

@Injectable()
export class CostingService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
  ) {}

  private assertAccess(session: SessionContext, branchId: string): void {
    // Funciona con recetas.costeo SIN requerir contratar RH ni nómina
    this.saas.assertModuleEnabled(session.organization.id, branchId, 'recetas.costeo');
    const allowedRoles = ['owner', 'manager', 'accounting', 'inventory'];
    if (!allowedRoles.includes(session.role)) {
      throw new ForbiddenException(
        'Solo Dueño, Gerente, Contabilidad o Almacén pueden acceder a Costeo y Rentabilidad.',
      );
    }
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('No tienes acceso a esta sucursal.');
    }
  }

  private computeLiveRecipeCostCents(
    organizationId: string,
    branchId: string,
    recipe: ProductRecipe,
  ): number {
    const db = this.store.getRawDatabase();
    const ingredients = db.ingredientsByBranch[branchId] ?? [];
    const subRecipes = db.subRecipesByOrg[organizationId] ?? [];
    const safeYield = Math.min(100, Math.max(1, recipe.yieldPercent || 100));
    const yieldFactor = 100 / safeYield;

    const expand = (
      lines: ProductRecipe['lines'],
      factor: number,
      visited = new Set<string>(),
    ): number => {
      let total = 0;
      for (const line of lines) {
        const qty = line.quantityBase * factor;
        if (line.kind === 'ingredient') {
          const ing = ingredients.find((i) => i.id === line.refId);
          if (ing) total += computeIngredientLineCostCents(ing, qty);
        } else if (!visited.has(line.refId)) {
          const sub = subRecipes.find((s) => s.id === line.refId);
          if (sub && sub.yieldBaseQty > 0) {
            const nextVisited = new Set(visited);
            nextVisited.add(sub.id);
            const subYield = Math.min(100, Math.max(1, sub.yieldPercent || 100));
            const ratio = (qty / sub.yieldBaseQty) * (100 / subYield);
            total += expand(sub.lines, ratio, nextVisited);
          }
        }
      }
      return total;
    };

    const computed = expand(recipe.lines, yieldFactor);
    return computed > 0 ? computed : recipe.computedCostCents;
  }

  /** Costo al día de la receta de cada producto; las viejas se ligan por nombre */
  private liveRecipeCosts(organizationId: string, branchId: string) {
    const db = this.store.getRawDatabase();
    const recipes = db.productRecipesByOrg[organizationId] ?? [];
    return (db.productsByOrg[organizationId] ?? []).flatMap((p) => {
      const name = p.name.trim().toLowerCase();
      const recipe =
        recipes.find((r) => r.productId === p.id) ??
        recipes.find((r) => r.recipeName?.trim().toLowerCase() === name);
      if (!recipe) return [];
      return [
        {
          productId: p.id,
          computedCostCents: this.computeLiveRecipeCostCents(organizationId, branchId, recipe),
        },
      ];
    });
  }

  /** Lo que deja cada producto: precio menos ingredientes, y lo que dejó en total con sus ventas */
  profitability(organizationId: string, branchId: string, days = 30, now = Date.now()) {
    const db = this.store.getRawDatabase();
    const products = db.productsByOrg[organizationId] ?? [];
    const categories = db.categoriesByOrg[organizationId] ?? [];
    const recipes = this.liveRecipeCosts(organizationId, branchId);
    const since = now - days * 86_400_000;
    const paid = new Set(
      (db.paymentsByBranch[branchId] ?? [])
        .filter((p) => Date.parse(p.createdAt) >= since)
        .map((p) => p.orderId),
    );
    const sold = new Map<string, { units: number; salesCents: number }>();
    for (const order of db.ordersByBranch[branchId] ?? []) {
      if (!paid.has(order.id) || order.paymentStatus === 'reembolsado') continue;
      for (const item of order.items) {
        if (item.elaborationStatus === 'cancelado') continue;
        const entry = sold.get(item.productId) ?? { units: 0, salesCents: 0 };
        entry.units += item.quantity;
        entry.salesCents += item.quantity * item.unitPriceCents;
        sold.set(item.productId, entry);
      }
    }
    const rows: Array<{
      productId: string;
      name: string;
      category: string;
      priceCents: number;
      costCents: number;
      profitCents: number;
      marginPercent: number;
      units: number;
      totalProfitCents: number;
    }> = [];
    const withoutCost: string[] = [];
    for (const p of products) {
      const costCents = unitCostCents(p, products, recipes);
      // Un costo en cero casi siempre es un costo sin capturar: daría 100 % de ganancia
      if (!costCents || p.basePriceCents <= 0) {
        if (p.available && p.basePriceCents > 0) withoutCost.push(p.name);
        continue;
      }
      const { units, salesCents } = sold.get(p.id) ?? { units: 0, salesCents: 0 };
      const profitCents = p.basePriceCents - costCents;
      rows.push({
        productId: p.id,
        name: p.name,
        category: categories.find((c) => c.id === p.categoryId)?.name ?? 'General',
        priceCents: p.basePriceCents,
        costCents,
        profitCents,
        marginPercent: Math.round((profitCents / p.basePriceCents) * 1000) / 10,
        units,
        totalProfitCents: salesCents - units * costCents,
      });
    }
    return { days, rows, withoutCost };
  }

  private buildDefaultBudget(
    organizationId: string,
    branchId: string,
    periodMonth: string,
    channel: CostingChannel,
    actorName: string,
  ): CostingBudgetRecord {
    const db = this.store.getRawDatabase();
    const products = db.productsByOrg[organizationId] ?? [];
    const categories = db.categoriesByOrg[organizationId] ?? [];
    const recipes = this.liveRecipeCosts(organizationId, branchId);
    const branchExpenses = (db.expensesByBranch[branchId] ?? []).filter(
      (e) => e.organizationId === organizationId && e.isOperating,
    );

    const overheadItems: CostingOverheadItem[] = branchExpenses.map((e) => ({
      id: `ovh-fin-${e.id}`,
      concept: e.description,
      amountMxn: round2(e.amountCents / 100),
      frequency:
        e.recurrencePeriod === 'semanal'
          ? 'semanal'
          : e.recurrencePeriod === 'quincenal'
            ? 'quincenal'
            : 'mensual',
      classification: 'fijo',
      branchSharePercent: 100,
      source: 'importado_finanzas',
      sourceExpenseId: e.id,
      categoryLabel: e.category,
      active: true,
    }));

    const recipeInputs: CostingRecipeInput[] = products.map((p) => {
      const cat = categories.find((c) => c.id === p.categoryId);
      const costCents = unitCostCents(p, products, recipes) ?? 0;
      const listPriceCents =
        channel === 'plataformas'
          ? resolveProductBasePriceCents(p, branchId, 'domicilio')
          : channel === 'tienda_propia'
            ? resolveProductBasePriceCents(p, branchId, 'tienda')
            : p.basePriceCents;
      const isDrink = (cat?.name ?? '').toLowerCase().includes('bebida');

      return {
        productId: p.id,
        productName: p.name,
        categoryName: cat?.name ?? 'General',
        listPriceMxn: round2(listPriceCents / 100),
        discountPercent: 0,
        taxRateDecimal: 0.16,
        ingredientsCostMxn: round2(costCents / 100),
        extraWasteMxn: 0,
        packagingCostMxn: channel === 'mesa_domicilio' ? 0 : 8,
        variableExtraCostMxn: 5,
        estimatedMonthlyUnits: 100,
        allocationWeight: isDrink ? 1 : 4,
        targetMarginDecimal: 0.35,
      };
    });

    return {
      id: `cbg-${branchId}-${periodMonth}-${channel}`,
      organizationId,
      branchId,
      periodMonth,
      channel,
      channelCommissionRateDecimal: channel === 'plataformas' ? 0.3 : 0,
      openDaysPerMonth: 25,
      dailyUnitsLow: 60,
      dailyUnitsBase: 100,
      dailyUnitsHigh: 150,
      allocationMethod: 'simple',
      semaphoreLowMarginPct: 20,
      semaphoreHealthyMarginPct: 35,
      overheadItems,
      recipes: recipeInputs,
      version: 1,
      updatedBy: actorName,
      updatedAt: new Date().toISOString(),
    };
  }

  private computePosHistorical(
    organizationId: string,
    branchId: string,
    periodMonth: string,
  ) {
    const db = this.store.getRawDatabase();
    const orders = (db.ordersByBranch[branchId] ?? []).filter(
      (o) =>
        o.organizationId === organizationId &&
        o.createdAt.startsWith(periodMonth),
    );
    const products = db.productsByOrg[organizationId] ?? [];
    const recipes = db.productRecipesByOrg[organizationId] ?? [];

    const activeDays = new Set<string>();
    let units = 0;
    let netSalesCents = 0;
    let cogsCents = 0;

    for (const order of orders) {
      activeDays.add(order.createdAt.slice(0, 10));
      for (const item of order.items) {
        // Excluir cancelados antes de elaborar
        if (item.elaborationStatus === 'cancelado') continue;
        units += item.quantity;
        netSalesCents += item.unitPriceCents * item.quantity;
        const prod = products.find((p) => p.id === item.productId);
        const unitCost = (prod && unitCostCents(prod, products, recipes)) ?? 0;
        cogsCents += unitCost * item.quantity;
      }
      netSalesCents = Math.max(0, netSalesCents - (order.discountCents ?? 0));
    }

    // Mermas reales registradas por separado (incluye devoluciones después de cocinar)
    const movements = (db.inventoryMovementsByBranch[branchId] ?? []).filter(
      (m) =>
        m.organizationId === organizationId &&
        m.createdAt.startsWith(periodMonth) &&
        (m.type === 'merma_cancelacion' || m.type === 'merma_manual'),
    );
    const wasteCents = movements.reduce((sum, m) => {
      const qtyAbs = Math.abs(m.deltaOnHandBase);
      return sum + Math.round((qtyAbs * m.unitCostPerMajorCents) / 1000);
    }, 0);

    const daysAnalyzed = activeDays.size;
    const currentMonth = new Date().toISOString().slice(0, 7);

    return {
      daysAnalyzed,
      avgDailyUnits: daysAnalyzed > 0 ? round2(units / daysAnalyzed) : 0,
      realPeriodUnitsToDate: units,
      realPeriodNetSalesMxn: round2(netSalesCents / 100),
      realPeriodCogsMxn: round2(cogsCents / 100),
      realPeriodWasteMxn: round2(wasteCents / 100),
      isPeriodOpen: periodMonth === currentMonth,
    };
  }

  getOverview(
    session: SessionContext,
    branchId: string,
    periodMonthParam?: string,
    channelParam?: CostingChannel,
    requestId = 'req-cost-ov',
  ): CostingOverviewResponse {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const branch = session.allowedBranches.find((b) => b.id === branchId);
    const periodMonth =
      (periodMonthParam ?? '').trim() || new Date().toISOString().slice(0, 7);
    const channel: CostingChannel =
      channelParam === 'plataformas' || channelParam === 'tienda_propia'
        ? channelParam
        : 'mesa_domicilio';

    const db = this.store.getRawDatabase();
    db.costingBudgetsByBranch = db.costingBudgetsByBranch ?? {};
    const list = db.costingBudgetsByBranch[branchId] ?? [];
    let budget = list.find(
      (b) =>
        b.organizationId === orgId &&
        b.periodMonth === periodMonth &&
        b.channel === channel,
    );
    if (!budget) {
      budget = this.buildDefaultBudget(
        orgId,
        branchId,
        periodMonth,
        channel,
        session.user.fullName,
      );
    } else {
      // Sincronizar en vivo costos de recetas y agregar productos nuevos del catálogo
      // que todavía no estaban en este presupuesto/canal guardado
      const catalogProducts = db.productsByOrg[orgId] ?? [];
      const catalogCategories = db.categoriesByOrg[orgId] ?? [];
      const catalogRecipes = this.liveRecipeCosts(orgId, branchId);
      for (const rInput of budget.recipes) {
        const prod = catalogProducts.find((p) => p.id === rInput.productId);
        if (!prod) continue;
        const isCombo = prod.isCombo && Boolean(prod.comboLines?.length);
        const liveCents = isCombo
          ? unitCostCents(prod, catalogProducts, catalogRecipes)
          : catalogRecipes.find((r) => r.productId === prod.id)?.computedCostCents;
        const liveCostMxn = round2((liveCents ?? 0) / 100);
        if (
          liveCostMxn > 0 &&
          (isCombo || prod.costMode === 'auto_recipe' || rInput.ingredientsCostMxn <= 0)
        ) {
          rInput.ingredientsCostMxn = liveCostMxn;
        }
      }
      const isSyntheticOnly =
        budget.recipes.length > 0 &&
        !budget.recipes.some((r) => catalogProducts.some((p) => p.id === r.productId));
      const existingProductIds = new Set(budget.recipes.map((r) => r.productId));
      if (!isSyntheticOnly) {
        for (const p of catalogProducts) {
          if (existingProductIds.has(p.id)) continue;
          const cat = catalogCategories.find((c) => c.id === p.categoryId);
          const costCents = unitCostCents(p, catalogProducts, catalogRecipes) ?? 0;
          const listPriceCents =
            channel === 'plataformas'
              ? resolveProductBasePriceCents(p, branchId, 'domicilio')
              : channel === 'tienda_propia'
                ? resolveProductBasePriceCents(p, branchId, 'tienda')
                : p.basePriceCents;
          const isDrink = (cat?.name ?? '').toLowerCase().includes('bebida');
          budget.recipes.push({
            productId: p.id,
            productName: p.name,
            categoryName: cat?.name ?? 'General',
            listPriceMxn: round2(listPriceCents / 100),
            discountPercent: 0,
            taxRateDecimal: 0.16,
            ingredientsCostMxn: round2(costCents / 100),
            extraWasteMxn: 0,
            packagingCostMxn: channel === 'mesa_domicilio' ? 0 : 8,
            variableExtraCostMxn: 5,
            estimatedMonthlyUnits: 100,
            allocationWeight: isDrink ? 1 : 4,
            targetMarginDecimal: 0.35,
          });
        }
      }
    }

    const posHistoricalSuggestion = this.computePosHistorical(
      orgId,
      branchId,
      periodMonth,
    );

    const scenarios = {
      bajo: evaluateCostingScenario({ scenario: 'bajo', budget }),
      base: evaluateCostingScenario({ scenario: 'base', budget }),
      alto: evaluateCostingScenario({ scenario: 'alto', budget }),
      real: evaluateCostingScenario({
        scenario: 'real',
        budget,
        overrideDailyUnits: posHistoricalSuggestion.avgDailyUnits,
        overrideMonthlyUnits: posHistoricalSuggestion.realPeriodUnitsToDate,
      }),
    };

    return {
      requestId,
      branchId,
      branchName: branch?.name ?? branchId,
      budget,
      posHistoricalSuggestion,
      scenarios,
    };
  }

  saveBudget(
    session: SessionContext,
    branchId: string,
    input: SaveCostingBudgetInput,
    requestId = 'req-cost-save',
  ): CostingOverviewResponse {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const periodMonth =
      (input.periodMonth ?? '').trim() || new Date().toISOString().slice(0, 7);
    const channel: CostingChannel = input.channel ?? 'mesa_domicilio';

    const db = this.store.getRawDatabase();
    db.costingBudgetsByBranch = db.costingBudgetsByBranch ?? {};
    const list = db.costingBudgetsByBranch[branchId] ?? [];
    const existingIdx = list.findIndex(
      (b) =>
        b.organizationId === orgId &&
        b.periodMonth === periodMonth &&
        b.channel === channel,
    );
    const base =
      existingIdx !== -1
        ? list[existingIdx]!
        : this.buildDefaultBudget(
            orgId,
            branchId,
            periodMonth,
            channel,
            session.user.fullName,
          );

    const updated: CostingBudgetRecord = {
      ...base,
      channelCommissionRateDecimal:
        typeof input.channelCommissionRateDecimal === 'number'
          ? Math.max(0, Math.min(0.95, input.channelCommissionRateDecimal))
          : base.channelCommissionRateDecimal,
      openDaysPerMonth:
        typeof input.openDaysPerMonth === 'number' && input.openDaysPerMonth >= 1
          ? Math.min(31, Math.round(input.openDaysPerMonth))
          : base.openDaysPerMonth,
      dailyUnitsLow:
        typeof input.dailyUnitsLow === 'number'
          ? Math.max(0, input.dailyUnitsLow)
          : base.dailyUnitsLow,
      dailyUnitsBase:
        typeof input.dailyUnitsBase === 'number'
          ? Math.max(0, input.dailyUnitsBase)
          : base.dailyUnitsBase,
      dailyUnitsHigh:
        typeof input.dailyUnitsHigh === 'number'
          ? Math.max(0, input.dailyUnitsHigh)
          : base.dailyUnitsHigh,
      allocationMethod: input.allocationMethod ?? base.allocationMethod,
      semaphoreLowMarginPct:
        typeof input.semaphoreLowMarginPct === 'number'
          ? input.semaphoreLowMarginPct
          : base.semaphoreLowMarginPct,
      semaphoreHealthyMarginPct:
        typeof input.semaphoreHealthyMarginPct === 'number'
          ? input.semaphoreHealthyMarginPct
          : base.semaphoreHealthyMarginPct,
      overheadItems: Array.isArray(input.overheadItems)
        ? input.overheadItems
        : base.overheadItems,
      recipes: Array.isArray(input.recipes) ? input.recipes : base.recipes,
      version: base.version + 1,
      updatedBy: session.user.fullName,
      updatedAt: new Date().toISOString(),
    };

    if (existingIdx !== -1) {
      list[existingIdx] = updated;
    } else {
      list.unshift(updated);
    }
    db.costingBudgetsByBranch[branchId] = list;

    // Una asignación analítica JAMÁS crea gastos en Finanzas ni altera precios publicados
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'costing.budget.saved',
      targetType: 'costing_budget',
      targetId: updated.id,
      reason: `Presupuesto de costeo ${periodMonth} (${channel}) v${updated.version} guardado (analítico, sin afectar Finanzas).`,
    });

    return this.getOverview(session, branchId, periodMonth, channel, requestId);
  }
}
