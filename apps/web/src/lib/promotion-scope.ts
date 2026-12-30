import {
  promotionIncludes,
  type CatalogCategory,
  type CatalogProduct,
  type PromotionScope,
} from '@mesa-norte/contracts';

/** Lo que participa, en palabras; null = todo el menú */
export function describeScope(
  scope: PromotionScope,
  categories: readonly CatalogCategory[],
  products: readonly CatalogProduct[],
): string | null {
  const nameIn = (list: readonly { id: string; name: string }[], ids: string[] = []) =>
    ids.flatMap((id) => list.find((x) => x.id === id)?.name ?? []);
  const names = [
    ...nameIn(categories, scope.applicableCategories),
    ...(scope.applicableSubcategories ?? []),
    ...nameIn(products, scope.applicableProductIds),
  ];
  return names.length > 0 ? names.join(', ') : null;
}

export interface GiftProfit {
  product: CatalogProduct;
  priceCents: number;
  costCents: number;
  giftCostCents: number;
  profitCents: number;
}

/** Utilidad de la venta que gana el regalo, con el producto participante que menos deja */
export function lowestGiftProfit(
  scope: PromotionScope,
  gift: CatalogProduct,
  buyQty: number,
  products: readonly CatalogProduct[],
  costOf: (product: CatalogProduct) => number | null,
): GiftProfit | null {
  const giftCostCents = costOf(gift);
  if (giftCostCents === null) return null;
  return (
    products
      .filter((p) => p.available && promotionIncludes(scope, { ...p, productId: p.id }))
      .flatMap((product) => {
        const cost = costOf(product);
        if (cost === null) return [];
        const priceCents = product.basePriceCents * buyQty;
        const costCents = cost * buyQty;
        return [
          { product, priceCents, costCents, giftCostCents, profitCents: priceCents - costCents - giftCostCents },
        ];
      })
      .sort((a, b) => a.profitCents - b.profitCents)[0] ?? null
  );
}
