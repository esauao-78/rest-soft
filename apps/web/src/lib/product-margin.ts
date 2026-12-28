import type { CatalogProduct, ProductRecipe } from '@mesa-norte/contracts';

/** Lo que cuesta el producto: su receta si así está configurado, o el costo capturado. null = sin costo */
export function productCostCents(
  product: Pick<CatalogProduct, 'id' | 'costMode' | 'costCents'>,
  recipes: readonly Pick<ProductRecipe, 'productId' | 'computedCostCents'>[],
): number | null {
  if (product.costMode === 'auto_recipe') {
    const recipe = recipes.find((r) => r.productId === product.id);
    if (recipe) return recipe.computedCostCents;
  }
  return product.costCents ?? null;
}

export interface ProductMargin {
  marginCents: number;
  /** Qué parte del precio es ganancia */
  marginPercent: number | null;
  /** Cuánto se le sube al costo */
  markupPercent: number | null;
}

export function productMargin(priceCents: number, costCents: number | null): ProductMargin | null {
  if (costCents === null) return null;
  const marginCents = priceCents - costCents;
  const percent = (of: number) => (of > 0 ? Math.round((marginCents / of) * 1000) / 10 : null);
  return { marginCents, marginPercent: percent(priceCents), markupPercent: percent(costCents) };
}
