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

  it('sin existencia capturada empieza en cero', () => {
    const blank = { ...saleValuesOf(null), trackStock: true };
    expect(stockInput(blank, null)).toEqual({ onHand: 0 });
    expect(stockInput(blank, saleValuesOf(null))).toEqual({ onHand: 0 });
  });

  it('registra como compra solo las piezas que se agregan', () => {
    const bought = {
      ...before,
      onHand: '16',
      origin: 'compra' as const,
      unitCost: '20.50',
      supplierId: 'sup-1',
      purchaseKey: 'k',
    };
    expect(stockInput(bought, before)).toEqual({
      purchase: {
        quantity: 6,
        unitCostCents: 2050,
        supplierId: 'sup-1',
        paymentMode: 'contado',
        idempotencyKey: 'k',
      },
    });
    expect(stockInput({ ...bought, onHand: '7' }, before)).toEqual({ onHand: 7 });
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
