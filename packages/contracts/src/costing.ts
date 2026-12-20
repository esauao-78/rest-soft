export type CostingChannel =
  | 'mesa_domicilio'
  | 'tienda_propia'
  | 'plataformas';

export type CostingScenarioKey = 'bajo' | 'base' | 'alto' | 'real';

export type CostingAllocationMethod = 'simple' | 'ponderado';

export type CostingExpenseFrequency =
  | 'diario'
  | 'semanal'
  | 'quincenal'
  | 'mensual'
  | 'anual';

export type CostingExpenseClassification = 'fijo' | 'variable' | 'mixto';

export interface CostingOverheadItem {
  id: string;
  concept: string;
  amountMxn: number;
  frequency: CostingExpenseFrequency;
  classification: CostingExpenseClassification;
  /** Para gastos mixtos: porción fija base al mes (MXN); el resto se trata como variable */
  fixedBaseAmountMxn?: number;
  /** Si es gasto corporativo compartido entre varias sucursales, porcentaje asignado a esta sucursal (1..100) */
  branchSharePercent: number;
  source: 'manual' | 'importado_finanzas' | 'supuesto';
  sourceExpenseId?: string | null;
  categoryLabel?: string;
  active: boolean;
}

export interface CostingRecipeInput {
  productId: string;
  productName: string;
  categoryName: string;
  /** Precio de lista publicado (MXN) */
  listPriceMxn: number;
  /** Descuento promedio esperado (%) */
  discountPercent: number;
  /** Tasa de IVA trasladado incluida en precio de lista (ej. 0.16 en México) */
  taxRateDecimal: number;
  /** Costo de ingredientes (ya considerando rendimiento/merma) */
  ingredientsCostMxn: number;
  /** Merma normal adicional si no estaba incluida en rendimiento */
  extraWasteMxn: number;
  /** Empaque unitario (MXN) */
  packagingCostMxn: number;
  /** Consumo variable adicional unitario (gas, luz incremental, desechable) */
  variableExtraCostMxn: number;
  /** Unidades mensuales estimadas de este producto (para método ponderado y mezcla) */
  estimatedMonthlyUnits: number;
  /** Peso relativo para método ponderado (ej. 1 para bebida, 4 para platillo fuerte) */
  allocationWeight: number;
  /** Margen operativo objetivo deseado (decimal, ej. 0.40 para 40%) */
  targetMarginDecimal: number;
}

export interface CostingBudgetRecord {
  id: string;
  organizationId: string;
  branchId: string;
  periodMonth: string; // YYYY-MM
  channel: CostingChannel;
  channelCommissionRateDecimal: number; // ej. 0.00 en mesa, 0.30 en Uber/DiDi
  openDaysPerMonth: number;
  /** Unidades elegibles por día para escenarios Bajo / Base / Alto */
  dailyUnitsLow: number;
  dailyUnitsBase: number;
  dailyUnitsHigh: number;
  allocationMethod: CostingAllocationMethod;
  semaphoreLowMarginPct: number; // ej. 20
  semaphoreHealthyMarginPct: number; // ej. 35
  overheadItems: CostingOverheadItem[];
  recipes: CostingRecipeInput[];
  version: number;
  updatedBy: string;
  updatedAt: string;
}

export interface CostingRecipeEvaluation {
  productId: string;
  productName: string;
  categoryName: string;
  listPriceMxn: number;
  netPriceMxn: number;
  ingredientsCostMxn?: number;
  otherVariableCostMxn?: number;
  targetMarginPct?: number;
  variableCostIndepMxn: number;
  channelCommissionMxn: number;
  totalVariableCostMxn: number;
  allocatedFixedUnitMxn: number;
  totalEstimatedCostMxn: number;
  unitContributionMxn: number;
  contributionMarginPct: number | null;
  unitOperatingResultMxn: number;
  operatingMarginPct: number | null;
  markupOverCostPct: number | null;
  targetNetPriceMxn: number | null;
  targetPriceBlockedReason: string | null;
  suggestedListPriceMxn: number | null;
  semaphore: 'rojo' | 'amarillo' | 'verde' | 'no_calculable';
  formulaSummary: string;
}

export interface CostingScenarioEvaluation {
  scenario: CostingScenarioKey;
  dailyUnits: number;
  monthlyUnits: number;
  totalFixedPoolMxn: number;
  assignedFixedTotalMxn: number;
  unassignedFixedMxn: number;
  weightedAvgContributionMxn: number;
  breakEvenMonthlyUnits: number | null;
  breakEvenMessage: string;
  modeledOperatingResultMxn: number;
  recipes: CostingRecipeEvaluation[];
  warnings: string[];
}

export interface CostingOverviewResponse {
  requestId: string;
  branchId: string;
  branchName: string;
  budget: CostingBudgetRecord;
  posHistoricalSuggestion: {
    daysAnalyzed: number;
    avgDailyUnits: number;
    realPeriodUnitsToDate: number;
    realPeriodNetSalesMxn: number;
    realPeriodCogsMxn: number;
    realPeriodWasteMxn: number;
    isPeriodOpen: boolean;
  };
  scenarios: Record<CostingScenarioKey, CostingScenarioEvaluation>;
}

/** Normaliza cualquier frecuencia de gasto al equivalente mensual exacto */
export function normalizeExpenseToMonthlyMxn(
  amountMxn: number,
  frequency: CostingExpenseFrequency,
  openDaysPerMonth = 25,
): number {
  const safeAmount = Math.max(0, Number(amountMxn) || 0);
  switch (frequency) {
    case 'diario':
      return safeAmount * Math.max(1, openDaysPerMonth);
    case 'semanal':
      return (safeAmount * 52) / 12;
    case 'quincenal':
      return safeAmount * 2;
    case 'mensual':
      return safeAmount;
    case 'anual':
      return safeAmount / 12;
    default:
      return safeAmount;
  }
}

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function ceil2(val: number): number {
  return Math.ceil((val - 1e-12) * 100) / 100;
}

/**
 * Motor puro de cálculo de Costeo y Rentabilidad (Fase 28A).
 * Trabaja con precisión decimal interna en MXN, redondea al mostrar y jamás crea gastos en Finanzas.
 */
export function evaluateCostingScenario(params: {
  scenario: CostingScenarioKey;
  budget: CostingBudgetRecord;
  overrideDailyUnits?: number;
  overrideMonthlyUnits?: number;
}): CostingScenarioEvaluation {
  const { scenario, budget } = params;
  const warnings: string[] = [];

  const openDays = Math.max(1, Math.round(budget.openDaysPerMonth || 25));
  const dailyUnits =
    typeof params.overrideDailyUnits === 'number'
      ? Math.max(0, params.overrideDailyUnits)
      : scenario === 'bajo'
        ? Math.max(0, budget.dailyUnitsLow)
        : scenario === 'alto'
          ? Math.max(0, budget.dailyUnitsHigh)
          : Math.max(0, budget.dailyUnitsBase);

  const monthlyUnitsSimple =
    typeof params.overrideMonthlyUnits === 'number'
      ? Math.max(0, params.overrideMonthlyUnits)
      : dailyUnits * openDays;

  // 1. Calcular bolsa de gastos fijos mensuales F y bolsa variable/mixta mensual V_pool (evitando duplicados exactos)
  const seenKey = new Set<string>();
  let totalFixedPoolMxn = 0;
  let totalVariablePoolMxn = 0;

  for (const item of budget.overheadItems) {
    if (!item.active) continue;
    const dedupKey = `${item.concept.trim().toLowerCase()}|${round2(item.amountMxn)}|${item.frequency}`;
    if (seenKey.has(dedupKey)) {
      warnings.push(
        `Posible gasto duplicado ignorado en bolsa fija: «${item.concept}» ($${round2(item.amountMxn)}).`,
      );
      continue;
    }
    seenKey.add(dedupKey);

    const shareRatio = Math.max(0, Math.min(100, item.branchSharePercent ?? 100)) / 100;
    const monthlyNormalized =
      normalizeExpenseToMonthlyMxn(item.amountMxn, item.frequency, openDays) * shareRatio;

    if (item.classification === 'fijo') {
      totalFixedPoolMxn += monthlyNormalized;
    } else if (item.classification === 'variable') {
      totalVariablePoolMxn += monthlyNormalized;
    } else if (item.classification === 'mixto') {
      const base =
        typeof item.fixedBaseAmountMxn === 'number' && item.fixedBaseAmountMxn >= 0
          ? item.fixedBaseAmountMxn
          : item.amountMxn * 0.5;
      const fixedPortion = Math.min(
        monthlyNormalized,
        normalizeExpenseToMonthlyMxn(base, item.frequency, openDays) * shareRatio,
      );
      totalFixedPoolMxn += fixedPortion;
      totalVariablePoolMxn += Math.max(0, monthlyNormalized - fixedPortion);
      if (item.source === 'supuesto') {
        warnings.push(`Gasto mixto «${item.concept}» usa supuesto estimado de parte fija.`);
      }
    }
  }

  const commissionRate = Math.max(
    0,
    Math.min(0.99, Number(budget.channelCommissionRateDecimal) || 0),
  );

  // 2. Determinar denominador ponderado si aplica
  const totalWeightedUnits =
    budget.allocationMethod === 'ponderado'
      ? budget.recipes.reduce(
          (acc, r) =>
            acc + Math.max(0, r.estimatedMonthlyUnits) * Math.max(0, r.allocationWeight),
          0,
        )
      : 0;

  const totalMixUnits =
    budget.allocationMethod === 'ponderado'
      ? budget.recipes.reduce((acc, r) => acc + Math.max(0, r.estimatedMonthlyUnits), 0)
      : monthlyUnitsSimple;

  if (totalMixUnits <= 0) {
    warnings.push(
      'Volumen de unidades en cero: la bolsa de gastos fijos queda sin asignar.',
    );
  }

  // 3. Evaluar cada receta
  let assignedFixedTotalMxn = 0;
  let weightedContributionNumerator = 0;
  let weightedContributionDenominator = 0;

  const recipes: CostingRecipeEvaluation[] = budget.recipes.map((r) => {
    const discountFactor = 1 - Math.max(0, Math.min(100, r.discountPercent || 0)) / 100;
    const taxDivisor = 1 + Math.max(0, r.taxRateDecimal || 0);
    // P: ingreso neto después de descuentos y sin impuestos trasladados
    const netPriceMxn = (Math.max(0, r.listPriceMxn) * discountFactor) / taxDivisor;

    let allocatedFixedUnitMxn = 0;
    let allocatedVariablePoolUnitMxn = 0;
    if (budget.allocationMethod === 'ponderado') {
      if (totalWeightedUnits > 0 && r.allocationWeight > 0) {
        allocatedFixedUnitMxn =
          (totalFixedPoolMxn * r.allocationWeight) / totalWeightedUnits;
        allocatedVariablePoolUnitMxn =
          (totalVariablePoolMxn * r.allocationWeight) / totalWeightedUnits;
      }
      assignedFixedTotalMxn +=
        allocatedFixedUnitMxn * Math.max(0, r.estimatedMonthlyUnits);
    } else {
      if (monthlyUnitsSimple > 0) {
        allocatedFixedUnitMxn = totalFixedPoolMxn / monthlyUnitsSimple;
        allocatedVariablePoolUnitMxn = totalVariablePoolMxn / monthlyUnitsSimple;
      }
    }

    const variableCostIndepMxn =
      Math.max(0, r.ingredientsCostMxn) +
      Math.max(0, r.extraWasteMxn) +
      Math.max(0, r.packagingCostMxn) +
      Math.max(0, r.variableExtraCostMxn) +
      allocatedVariablePoolUnitMxn;

    const channelCommissionMxn = netPriceMxn * commissionRate;
    const totalVariableCostMxn = variableCostIndepMxn + channelCommissionMxn;

    const totalEstimatedCostMxn = totalVariableCostMxn + allocatedFixedUnitMxn;
    const unitContributionMxn = netPriceMxn - totalVariableCostMxn;
    const unitOperatingResultMxn = netPriceMxn - totalEstimatedCostMxn;

    const contributionMarginPct =
      netPriceMxn > 0 ? round2((unitContributionMxn / netPriceMxn) * 100) : null;
    const operatingMarginPct =
      netPriceMxn > 0 ? round2((unitOperatingResultMxn / netPriceMxn) * 100) : null;
    const markupOverCostPct =
      totalEstimatedCostMxn > 0
        ? round2((unitOperatingResultMxn / totalEstimatedCostMxn) * 100)
        : null;

    // Precio neto objetivo: (V_indep + F_unit) / (1 - margen_objetivo - comision_proporcional)
    const targetDenom = 1 - Math.max(0, r.targetMarginDecimal || 0) - commissionRate;
    let targetNetPriceMxn: number | null = null;
    let targetPriceBlockedReason: string | null = null;
    let suggestedListPriceMxn: number | null = null;

    if (targetDenom <= 0) {
      targetPriceBlockedReason =
        'Denominador <= 0: la suma de margen objetivo y comisión de canal alcanza o supera 100%.';
    } else {
      const rawTargetNet = (variableCostIndepMxn + allocatedFixedUnitMxn) / targetDenom;
      targetNetPriceMxn = ceil2(rawTargetNet);
      suggestedListPriceMxn = ceil2(
        (targetNetPriceMxn * taxDivisor) / Math.max(0.01, discountFactor),
      );
    }

    const semaphore: CostingRecipeEvaluation['semaphore'] =
      operatingMarginPct === null
        ? 'no_calculable'
        : operatingMarginPct < budget.semaphoreLowMarginPct
          ? 'rojo'
          : operatingMarginPct < budget.semaphoreHealthyMarginPct
            ? 'amarillo'
            : 'verde';

    const weightUnits =
      budget.allocationMethod === 'ponderado'
        ? Math.max(0, r.estimatedMonthlyUnits)
        : 1;
    weightedContributionNumerator += unitContributionMxn * weightUnits;
    weightedContributionDenominator += weightUnits;

    return {
      productId: r.productId,
      productName: r.productName,
      categoryName: r.categoryName,
      listPriceMxn: round2(r.listPriceMxn),
      netPriceMxn: round2(netPriceMxn),
      ingredientsCostMxn: round2(Math.max(0, r.ingredientsCostMxn)),
      otherVariableCostMxn: round2(
        Math.max(0, totalVariableCostMxn - Math.max(0, r.ingredientsCostMxn)),
      ),
      targetMarginPct: round2(Math.max(0, r.targetMarginDecimal || 0) * 100),
      variableCostIndepMxn: round2(variableCostIndepMxn),
      channelCommissionMxn: round2(channelCommissionMxn),
      totalVariableCostMxn: round2(totalVariableCostMxn),
      allocatedFixedUnitMxn: round2(allocatedFixedUnitMxn),
      totalEstimatedCostMxn: round2(totalEstimatedCostMxn),
      unitContributionMxn: round2(unitContributionMxn),
      contributionMarginPct,
      unitOperatingResultMxn: round2(unitOperatingResultMxn),
      operatingMarginPct,
      markupOverCostPct,
      targetNetPriceMxn,
      targetPriceBlockedReason,
      suggestedListPriceMxn,
      semaphore,
      formulaSummary: `P=$${round2(netPriceMxn)} − V=$${round2(totalVariableCostMxn)} − F_unit=$${round2(allocatedFixedUnitMxn)} = $${round2(unitOperatingResultMxn)}`,
    };
  });

  if (budget.allocationMethod === 'simple') {
    assignedFixedTotalMxn = monthlyUnitsSimple > 0 ? totalFixedPoolMxn : 0;
  }

  const unassignedFixedMxn = Math.max(
    0,
    round2(totalFixedPoolMxn - assignedFixedTotalMxn),
  );

  const weightedAvgContributionMxn =
    weightedContributionDenominator > 0
      ? weightedContributionNumerator / weightedContributionDenominator
      : 0;

  let breakEvenMonthlyUnits: number | null = null;
  let breakEvenMessage = 'Sin equilibrio con estos supuestos';
  if (weightedAvgContributionMxn > 0 && totalFixedPoolMxn > 0) {
    breakEvenMonthlyUnits = Math.ceil(totalFixedPoolMxn / weightedAvgContributionMxn);
    breakEvenMessage = `${breakEvenMonthlyUnits.toLocaleString('es-MX')} unidades/mes (~${Math.ceil(
      breakEvenMonthlyUnits / openDays,
    )} por día)`;
  } else if (totalFixedPoolMxn === 0) {
    breakEvenMonthlyUnits = 0;
    breakEvenMessage = 'Sin gastos fijos capturados en el periodo';
  }

  const modeledOperatingResultMxn = round2(
    totalMixUnits * weightedAvgContributionMxn - totalFixedPoolMxn,
  );

  return {
    scenario,
    dailyUnits: round2(dailyUnits),
    monthlyUnits: round2(totalMixUnits),
    totalFixedPoolMxn: round2(totalFixedPoolMxn),
    assignedFixedTotalMxn: round2(assignedFixedTotalMxn),
    unassignedFixedMxn,
    weightedAvgContributionMxn: round2(weightedAvgContributionMxn),
    breakEvenMonthlyUnits,
    breakEvenMessage,
    modeledOperatingResultMxn,
    recipes,
    warnings,
  };
}
