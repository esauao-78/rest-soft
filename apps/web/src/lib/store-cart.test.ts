import { describe, expect, it } from 'vitest';
import { offerPriceCents, storeDiscount, type CatalogProduct, type DemoPromotion } from '@mesa-norte/contracts';
import { cartSuggestions, rebuildCart } from './store-cart';

const product = (id: string, extra: Partial<CatalogProduct> = {}) =>
  ({
    id,
    name: id,
    categoryId: 'platos',
    basePriceCents: 10000,
    subcategory: null,
    variants: [],
    modifierGroups: [],
    branchChannelPrices: [],
    isCombo: false,
    ...extra,
  }) as unknown as CatalogProduct;
const categories = [
  { id: 'platos', name: 'Platos' },
  { id: 'bebidas', name: 'Bebidas frías' },
  { id: 'postres', name: 'Postres' },
] as never;
const menu = [
  product('ceviche'),
  product('coca', { categoryId: 'bebidas' }),
  product('jamaica', { categoryId: 'bebidas' }),
  product('flan', { categoryId: 'postres' }),
  product('combo', { isCombo: true }),
];

describe('Sugerencias del carrito', () => {
  it('ofrece una bebida, un postre y un combo, primero lo más pedido', () => {
    const ids = cartSuggestions(categories, menu, ['ceviche'], ['jamaica']).map((p) => p.id);
    expect(ids).toEqual(['jamaica', 'flan', 'combo']);
  });
  it('no insiste con lo que ya lleva ni con el carrito vacío', () => {
    expect(cartSuggestions(categories, menu, ['ceviche', 'coca'], []).map((p) => p.id)).toEqual(['flan', 'combo']);
    expect(cartSuggestions(categories, menu, [], [])).toEqual([]);
  });
});

describe('Pedir otra vez', () => {
  it('usa el precio de hoy y avisa de lo que ya no se puede repetir', () => {
    const line = { quantity: 2, selectedOptionIds: [] };
    const { ready, missing } = rebuildCart(
      [
        { ...line, productId: 'ceviche', name: 'Ceviche' },
        { ...line, productId: 'viejo', name: 'Platillo viejo' },
        { ...line, productId: 'coca', name: 'Coca con extra', selectedOptionIds: ['borrada'] },
      ],
      menu,
    );
    expect(ready).toMatchObject([{ productId: 'ceviche', quantity: 2, unitPriceCents: 10000 }]);
    expect(missing).toEqual(['Platillo viejo', 'Coca con extra']);
  });
});

describe('Promociones de la tienda', () => {
  const promo = (extra: Partial<DemoPromotion>) => ({ id: 'p', label: 'Promo', description: '', ...extra });
  it('cobra por pieza el mismo precio que muestra', () => {
    const offers = [promo({ percent: 15 })];
    const line = { unitPriceCents: 9995, quantity: 3 };
    const shown = offerPriceCents(offers, {}, 9995);
    expect(9995 * 3 - storeDiscount([line], offers).cents).toBe(shown * 3);
  });
  it('no suma promociones: gana la que más conviene', () => {
    const lines = [{ unitPriceCents: 10000, quantity: 2 }];
    const result = storeDiscount(lines, [promo({ percent: 10 }), promo({ label: '2x1', buyQty: 2, payQty: 1 })]);
    expect(result).toEqual({ cents: 10000, label: '2x1' });
  });
  it('respeta subcategorías y productos sin promoción', () => {
    const offers = [promo({ percent: 50, applicableSubcategories: ['Naturales'] })];
    expect(offerPriceCents(offers, { subcategory: 'naturales' }, 10000)).toBe(5000);
    expect(offerPriceCents(offers, { subcategory: 'Empanizados' }, 10000)).toBe(10000);
    expect(offerPriceCents(offers, { subcategory: 'Naturales', eligibleForPromos: false }, 10000)).toBe(10000);
  });
});
