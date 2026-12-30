import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { CostingBudgetRecord } from '@mesa-norte/contracts';
import { ComboRealProfit, comboRealProfit } from './ComboRealProfit';

const budget = {
  channelCommissionRateDecimal: 0,
  openDaysPerMonth: 25,
  dailyUnitsLow: 20,
  dailyUnitsBase: 40,
  dailyUnitsHigh: 80,
  allocationMethod: 'simple',
  semaphoreLowMarginPct: 20,
  semaphoreHealthyMarginPct: 35,
  overheadItems: [
    { id: 'renta', concept: 'Renta', amountMxn: 20_000, frequency: 'mensual', classification: 'fijo', branchSharePercent: 100, source: 'manual', active: true },
    { id: 'gas', concept: 'Gas', amountMxn: 5_000, frequency: 'mensual', classification: 'variable', branchSharePercent: 100, source: 'manual', active: true },
  ],
  recipes: [],
} as unknown as CostingBudgetRecord;

it('resta IVA, ingredientes y gastos fijos y variables', () => {
  // 1,000 ventas al mes: renta $20 y gas $5 por combo, más $5 de consumo por pieza
  const { combo } = comboRealProfit(budget, 'base', 'combo', 23_200, 8_000);
  expect(combo).toMatchObject({
    netPriceMxn: 200,
    otherVariableCostMxn: 10,
    allocatedFixedUnitMxn: 20,
    unitOperatingResultMxn: 90,
    operatingMarginPct: 45,
  });
});

it('usa lo que hay en pantalla y no el precio guardado', () => {
  const saved = comboRealProfit(budget, 'base', 'combo', 11_600, 8_000).input;
  const { combo } = comboRealProfit({ ...budget, recipes: [saved] }, 'base', 'combo', 23_200, 8_000);
  expect(combo.unitOperatingResultMxn).toBe(90);
});

it('avisa cuando no hay gastos capturados', () => {
  render(
    <ComboRealProfit
      budget={{ ...budget, overheadItems: [] }}
      loading={false}
      scenario="base"
      onScenario={() => undefined}
      productId="combo"
      priceCents={23_200}
      costCents={8_000}
    />,
  );
  expect(screen.getByText('$115.00')).toBeTruthy();
  expect(screen.getByText(/No tienes gastos del local capturados/)).toBeTruthy();
});
