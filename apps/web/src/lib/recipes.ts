import {
  computeIngredientLineCostCents,
  type InventoryIngredient,
  type SubRecipe,
} from '@mesa-norte/contracts';

/** Ingredientes agrupados por categoría para los menús desplegables */
export function groupByCategory(
  ingredients: readonly InventoryIngredient[],
): Array<[string, InventoryIngredient[]]> {
  const map = new Map<string, InventoryIngredient[]>();
  for (const ing of ingredients) {
    const category = ing.category?.trim() || 'General';
    map.set(category, [...(map.get(category) ?? []), ing]);
  }
  return [...map.entries()];
}

/** Costo de toda la cantidad preparada, con su rendimiento */
export function subRecipeCostCents(
  sub: SubRecipe,
  ingredients: readonly InventoryIngredient[],
): number {
  const raw = sub.lines.reduce((sum, line) => {
    const ing =
      line.kind === 'ingredient' ? ingredients.find((i) => i.id === line.refId) : undefined;
    return ing ? sum + computeIngredientLineCostCents(ing, line.quantityBase) : sum;
  }, 0);
  return Math.round((raw * 100) / Math.min(100, Math.max(1, sub.yieldPercent || 100)));
}
