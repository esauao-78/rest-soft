import { describe, expect, it } from 'vitest';
import type { InventoryIngredient, ProductRecipe } from '@mesa-norte/contracts';
import { saleValuesOf, stockInput, usesInputs } from './ProductSaleFields';

describe('stock del producto', () => {
  const before = { ...saleValuesOf(null), trackStock: true, onHand: '10', min: '2' };

  it('solo envía la existencia que se cambió', () => {
    expect(stockInput(before, before)).toBeNull();
    expect(stockInput({ ...before, min: '3' }, before)).toEqual({ onHand: undefined, min: 3 });
    expect(stockInput({ ...before, onHand: '0' }, before)).toEqual({ onHand: 0, min: undefined });
    expect(stockInput({ ...before, trackStock: false, onHand: '5' }, before)).toBeNull();
  });

  it('distingue piezas propias de insumos de receta', () => {
    const own = { id: 'i1', productId: 'p1' } as InventoryIngredient;
    const flour = { id: 'i2' } as InventoryIngredient;
    const recipe = (refId: string) =>
      ({ lines: [{ kind: 'ingredient', refId, quantityBase: 1 }] }) as ProductRecipe;
    expect(usesInputs(null, [own], 'p1')).toBe(false);
    expect(usesInputs(recipe('i1'), [own, flour], 'p1')).toBe(false);
    expect(usesInputs(recipe('i2'), [own, flour], 'p1')).toBe(true);
  });
});
