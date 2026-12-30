import {
  evaluateProductSelection,
  type CatalogCategory,
  type CatalogProduct,
} from '@mesa-norte/contracts';
import { needsChoice } from '@/components/store/StoreProductCard';
import type { SavedLine } from '@/lib/restia-app';

const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const DRINKS = /\b(bebidas?|refrescos?|aguas?|jugos?|limonadas?|cafes?|tes?|smoothies?|malteadas?)\b/;
const DESSERTS = /\b(postres?|dulces?|helados?|pasteles?|reposteria)\b/;

/** Una bebida, un postre y un combo que falten en el carrito; primero lo más pedido */
export function cartSuggestions(
  categories: readonly CatalogCategory[],
  products: readonly CatalogProduct[],
  inCart: readonly string[],
  popularIds: readonly string[],
): CatalogProduct[] {
  if (inCart.length === 0) return [];
  const names = new Map(categories.map((c) => [c.id, plain(c.name)]));
  const isKind = (kind: RegExp) => (p: CatalogProduct) =>
    !p.isCombo && kind.test(`${names.get(p.categoryId) ?? ''} ${plain(p.subcategory ?? '')}`);
  const rank = (p: CatalogProduct) => {
    const place = popularIds.indexOf(p.id);
    // Lo que se agrega de un toque va antes que lo que pide elegir opciones
    return (place === -1 ? 100 : place) + (needsChoice(p) ? 50 : 0);
  };
  const cart = products.filter((p) => inCart.includes(p.id));
  return [isKind(DRINKS), isKind(DESSERTS), (p: CatalogProduct) => p.isCombo].flatMap((kind) =>
    cart.some(kind)
      ? []
      : products
          .filter(kind)
          .sort((a, b) => rank(a) - rank(b))
          .slice(0, 1),
  );
}

/** Rehace un pedido anterior con los precios y las opciones de hoy */
export function rebuildCart(lines: readonly SavedLine[], products: readonly CatalogProduct[]) {
  const missing: string[] = [];
  const ready = lines.flatMap((line) => {
    const product = products.find((p) => p.id === line.productId);
    const choice = product
      ? evaluateProductSelection(product, {
          channel: 'mostrador',
          variantId: line.variantId ?? null,
          selectedOptionIds: line.selectedOptionIds,
        })
      : null;
    const known = new Set(product?.modifierGroups.flatMap((g) => g.options.map((o) => o.id)));
    const sameOptions = line.selectedOptionIds.every((id) => known.has(id));
    const variantOk = !product || product.variants.length === 0 || Boolean(line.variantId);
    if (!product || !choice?.ok || !sameOptions || !variantOk) {
      missing.push(line.name);
      return [];
    }
    return [
      {
        productId: product.id,
        quantity: line.quantity,
        variantId: line.variantId ?? null,
        selectedOptionIds: line.selectedOptionIds,
        unitPriceCents: choice.unitPriceCents ?? product.basePriceCents,
        summaryLabel: choice.summaryNote ?? '',
      },
    ];
  });
  return { ready, missing };
}
