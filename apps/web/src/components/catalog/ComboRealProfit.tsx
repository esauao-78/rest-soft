'use client';

import Link from 'next/link';
import {
  evaluateCostingScenario,
  formatMxn,
  type CostingBudgetRecord,
  type CostingRecipeInput,
} from '@mesa-norte/contracts';

export type ComboScenario = 'bajo' | 'base' | 'alto';

/** Mismos supuestos que usa Costeo avanzado para un producto recién creado */
const NEW_COMBO: Omit<CostingRecipeInput, 'productId' | 'listPriceMxn' | 'ingredientsCostMxn'> = {
  productName: 'Combo',
  categoryName: 'Combos',
  discountPercent: 0,
  taxRateDecimal: 0.16,
  extraWasteMxn: 0,
  packagingCostMxn: 0,
  variableExtraCostMxn: 5,
  estimatedMonthlyUnits: 100,
  allocationWeight: 4,
  targetMarginDecimal: 0.35,
};

/** Evalúa el combo con el precio y los productos que hay en pantalla, aunque no se hayan guardado */
export function comboRealProfit(
  budget: CostingBudgetRecord,
  scenario: ComboScenario,
  productId: string,
  priceCents: number,
  costCents: number,
) {
  const saved = budget.recipes.find((r) => r.productId === productId);
  const input: CostingRecipeInput = {
    ...(saved ?? { ...NEW_COMBO, productId }),
    listPriceMxn: priceCents / 100,
    ingredientsCostMxn: costCents / 100,
  };
  const recipes = saved
    ? budget.recipes.map((r) => (r === saved ? input : r))
    : [...budget.recipes, input];
  const result = evaluateCostingScenario({ scenario, budget: { ...budget, recipes } });
  return { input, result, combo: result.recipes.find((r) => r.productId === productId)! };
}

/** Lo que deja el combo después de IVA y de los gastos fijos y variables del negocio */
export function ComboRealProfit({
  budget,
  loading,
  error,
  scenario,
  onScenario,
  productId,
  priceCents,
  costCents,
}: {
  budget: CostingBudgetRecord | null;
  loading: boolean;
  error?: string | null;
  scenario: ComboScenario;
  onScenario: (scenario: ComboScenario) => void;
  productId: string;
  priceCents: number;
  costCents: number;
}) {
  if (loading) return <p className="text-sm text-[#48606A]">Cargando gastos del negocio…</p>;
  if (!budget)
    return (
      <p className="text-sm text-[#48606A]">
        La utilidad de arriba no incluye los gastos del negocio.{' '}
        {error ?? 'No se pudieron cargar; vuelve a abrir el combo.'}
      </p>
    );
  if (priceCents <= 0) return null;

  const { input, result, combo } = comboRealProfit(budget, scenario, productId, priceCents, costCents);
  const money = (mxn: number) => formatMxn(Math.round(mxn * 100));
  const hasExpenses = budget.overheadItems.some((i) => i.active && i.amountMxn > 0);
  const lost = combo.unitOperatingResultMxn < 0;
  const rows: Array<[string, number]> = [
    [
      input.discountPercent > 0 ? 'IVA y descuento promedio' : 'IVA incluido en el precio',
      combo.listPriceMxn - combo.netPriceMxn,
    ],
    ['Ingredientes', costCents / 100],
    ['Gastos variables', combo.otherVariableCostMxn ?? 0],
    ['Gastos fijos', combo.allocatedFixedUnitMxn],
  ];

  return (
    <section aria-label="Utilidad con gastos" className="space-y-2 rounded-xl border border-[#DFE5E8] p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">Con los gastos del negocio</h3>
        <select
          aria-label="Nivel de ventas"
          value={scenario}
          onChange={(e) => onScenario(e.target.value as ComboScenario)}
          className="h-11 rounded-lg border border-[#DFE5E8] bg-white px-2 text-sm"
        >
          <option value="bajo">Ventas bajas</option>
          <option value="base">Ventas medias</option>
          <option value="alto">Ventas altas</option>
        </select>
      </div>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
        <dt>Precio del combo</dt>
        <dd className="text-right">{money(combo.listPriceMxn)}</dd>
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-[#48606A]">{label}</dt>
            <dd className="text-right text-[#48606A]">−{money(value)}</dd>
          </div>
        ))}
        <dt className="border-t border-[#DFE5E8] pt-1.5 font-bold">Utilidad después de gastos</dt>
        <dd
          className={`border-t border-[#DFE5E8] pt-1.5 text-right font-bold ${lost ? 'text-[#9B1C1C]' : 'text-[#0B6640]'}`}
        >
          {money(combo.unitOperatingResultMxn)}
        </dd>
        <dt className="font-bold">Margen sobre precio sin IVA</dt>
        <dd className="text-right font-bold">
          {combo.operatingMarginPct === null ? '—' : `${combo.operatingMarginPct.toFixed(1)}%`}
        </dd>
      </dl>
      {hasExpenses ? (
        <p className="text-xs text-[#48606A]">
          Reparto calculado con {result.monthlyUnits.toLocaleString('es-MX')} productos vendidos al
          mes. El combo cuenta como uno.
        </p>
      ) : (
        <p className="text-xs font-semibold text-[#8C4300]">
          No tienes gastos del local capturados, por eso los fijos salen en cero.
        </p>
      )}
      <Link
        href="/administracion/costeo"
        className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[#134B9A] underline"
      >
        Editar gastos en Costeo avanzado
      </Link>
    </section>
  );
}
