import { describe, expect, it } from 'vitest';
import { unitCostCents } from '@mesa-norte/contracts';
import { costPerMajorCents, inUnit, parseQuantity } from './inventory-units';
import { productMargin } from './product-margin';

describe('Cantidades y costos', () => {
  it('lee cantidades escritas a mano', () => {
    expect(parseQuantity('1,250.5')).toBe(1250.5);
    expect(parseQuantity('0,75')).toBe(0.75);
    expect(parseQuantity('.5')).toBe(0.5);
    expect(parseQuantity('-2')).toBeNull();
    expect(parseQuantity('dos')).toBeNull();
    expect(parseQuantity('')).toBeNull();
    expect(inUnit(1500, 'kg')).toBe(1.5);
    expect(inUnit(1500, 'g')).toBe(1500);
  });

  it('calcula el costo por kilo contando lo que se pierde al limpiar', () => {
    expect(costPerMajorCents(20_000, 2, 'kg', 0)).toBe(10_000);
    expect(costPerMajorCents(20_000, 2, 'kg', 50)).toBe(20_000);
    expect(costPerMajorCents(12_000, 24, 'pza', 0)).toBe(500);
    expect(costPerMajorCents(12_000, 0, 'pza', 0)).toBe(0);
  });

  it('margen sobre el precio y markup sobre el costo', () => {
    expect(productMargin(10_000, 4_000)).toEqual({
      marginCents: 6_000,
      marginPercent: 60,
      markupPercent: 150,
    });
    expect(productMargin(10_000, 0)).toMatchObject({ marginPercent: 100, markupPercent: null });
    expect(productMargin(10_000, null)).toBeNull();
  });

  it('el costo sale de la receta, de lo capturado o de los productos del combo', () => {
    const recipes = [{ productId: 'a', computedCostCents: 900 }];
    const a = { id: 'a', costMode: 'auto_recipe' as const, costCents: 1, isCombo: false };
    const b = { id: 'b', costMode: 'manual' as const, costCents: 100, isCombo: false };
    const unknown = { id: 'c', costMode: 'manual' as const, costCents: null, isCombo: false };
    const combo = {
      ...unknown,
      id: 'combo',
      isCombo: true,
      comboLines: [
        { productId: 'a', quantity: 2 },
        { productId: 'b', quantity: 1 },
      ],
    };
    const products = [a, b, unknown, combo];
    expect(unitCostCents(a, products, recipes)).toBe(900);
    expect(unitCostCents({ ...a, costMode: 'manual' }, products, recipes)).toBe(1);
    expect(unitCostCents(unknown, products, recipes)).toBeNull();
    expect(unitCostCents(combo, products, recipes)).toBe(1_900);
  });
});
