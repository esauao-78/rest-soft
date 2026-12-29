export type SalesChannel = 'mesa' | 'mostrador' | 'domicilio' | 'tienda';

export const CHANNEL_LABELS: Record<SalesChannel, string> = {
  mesa: 'Mesa / Domicilio',
  mostrador: 'Mostrador',
  domicilio: 'Precio Plataformas',
  tienda: 'Tienda en línea',
};

export type ProductCostMode = 'manual' | 'auto_recipe';

export type OnlineVisibility = 'by_category' | 'visible' | 'hidden';

export interface CatalogCategory {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
  /** Sin valor = visible en la tienda en línea, la app Restia y WhatsApp */
  onlineVisible?: boolean;
  /** Divisiones de la categoría (ej. Horneados, Empanizados) para ordenar el menú y las promociones */
  subcategories?: string[];
}

/** Las subcategorías guardadas en la categoría más las que ya usan sus productos */
export function subcategoriesOf(
  category: Pick<CatalogCategory, 'id' | 'subcategories'>,
  products: readonly Pick<CatalogProduct, 'categoryId' | 'subcategory'>[],
): string[] {
  const names = new Map<string, string>();
  const used = products.filter((p) => p.categoryId === category.id).map((p) => p.subcategory ?? '');
  for (const raw of [...(category.subcategories ?? []), ...used]) {
    const name = raw.trim();
    if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  }
  return [...names.values()];
}

/** Subcategoría como la edita el restaurante; `was` es su nombre anterior */
export interface SubcategoryInput {
  name: string;
  was?: string;
}

export interface ProductVariant {
  id: string;
  name: string;
  /** Diferencia de precio en centavos MXN enteros respecto al precio base */
  priceDeltaCents: number;
}

export interface ModifierRecipeLine {
  kind: 'ingredient' | 'subrecipe';
  refId: string;
  /** Cantidad requerida en unidad base (g, ml o pza) */
  quantityBase: number;
}

export interface ModifierOption {
  id: string;
  name: string;
  /** Precio adicional en centavos MXN enteros */
  priceCents: number;
  available: boolean;
  /** Insumos o subrecetas que se descuentan automáticamente del inventario al elegir este extra */
  recipeLines?: ModifierRecipeLine[];
}

export interface ModifierGroup {
  id: string;
  name: string;
  required: boolean;
  minSelect: number;
  maxSelect: number;
  options: ModifierOption[];
}

/** Cuántas opciones hay que elegir por fuerza en un grupo */
export function requiredChoices(group: Pick<ModifierGroup, 'required' | 'minSelect'>): number {
  return group.required ? Math.max(1, group.minSelect) : group.minSelect;
}

export interface BranchChannelPrice {
  branchId: string;
  channel: SalesChannel;
  priceCents: number;
}

/** Producto que va dentro de un combo */
export interface ComboLine {
  productId: string;
  quantity: number;
}

export interface CatalogProduct {
  id: string;
  sku: string;
  name: string;
  categoryId: string;
  /** Subcategoría opcional (ej. Naturales, Empanizados, Horneados) para filtrar promociones */
  subcategory?: string | null;
  /** true = participa en promociones (3x2, 2x1, etc.); false = excluido */
  eligibleForPromos?: boolean;
  /** Precio base en centavos MXN enteros (Mesa / Domicilio) */
  basePriceCents: number;
  /** Costo del producto en centavos MXN enteros (null si es automático por ingredientes) */
  costCents: number | null;
  /** Modo de cálculo del costo: manual o automático por ingredientes (Fase 08) */
  costMode: ProductCostMode;
  branchChannelPrices: BranchChannelPrice[];
  description: string;
  imageUrl: string | null;
  /** Tiempo promedio de preparación en minutos (para KDS / cocina) */
  prepTimeMinutes: number | null;
  /** Porcentaje de incremento automático para Precio Plataformas */
  platformMarkupPercent?: number;
  allowSellAlone: boolean;
  onlineVisibility: OnlineVisibility;
  trackStock: boolean;
  sellWithoutStock: boolean;
  /** Proveedor habitual */
  supplierId?: string | null;
  isCombo: boolean;
  /** Lo que incluye el combo, en texto; se arma solo con comboLines */
  comboItems: string[];
  /** Productos del combo: de aquí salen su costo y lo que descuenta del inventario */
  comboLines?: ComboLine[];
  isFavorite: boolean;
  available: boolean;
  prepAreaId: string | null;
  variants: ProductVariant[];
  modifierGroups: ModifierGroup[];
  updatedAt: string;
}

type CostedProduct = Pick<
  CatalogProduct,
  'id' | 'costMode' | 'costCents' | 'isCombo' | 'comboLines'
>;

/**
 * Lo que cuesta una pieza: la suma de sus productos si es un combo, su receta si el costo es
 * automático, o el costo capturado. null = sin costo.
 */
export function unitCostCents(
  product: CostedProduct,
  products: readonly CostedProduct[],
  recipes: readonly { productId: string; computedCostCents: number }[],
): number | null {
  const own = (p: CostedProduct): number | null => {
    const recipe = recipes.find((r) => r.productId === p.id);
    if (p.costMode === 'auto_recipe' && recipe) return recipe.computedCostCents;
    return p.costCents ?? recipe?.computedCostCents ?? null;
  };
  if (!product.isCombo || !product.comboLines?.length) return own(product);
  const costs = product.comboLines.map((line) => {
    const part = products.find((p) => p.id === line.productId);
    const cost = part ? own(part) : null;
    return cost === null ? null : cost * line.quantity;
  });
  return costs.every((c) => c === null)
    ? null
    : costs.reduce<number>((sum, cost) => sum + (cost ?? 0), 0);
}

export interface CashRegisterConfig {
  id: string;
  branchId: string;
  name: string;
  active: boolean;
}

export interface ShiftConfig {
  id: string;
  branchId: string;
  name: string;
  startTime: string;
  endTime: string;
}

export interface PrepAreaConfig {
  id: string;
  branchId: string;
  name: string;
  kind: 'cocina' | 'barra' | 'postres' | 'otro';
}

export interface BranchOperationalConfig {
  branchId: string;
  registers: CashRegisterConfig[];
  shifts: ShiftConfig[];
  prepAreas: PrepAreaConfig[];
}

export interface CsvImportPreviewRow {
  rowNumber: number;
  sku: string;
  name: string;
  categoryName: string;
  pricePesosRaw: string;
  isComboRaw: string;
  valid: boolean;
  errors: string[];
  parsedPriceCents: number | null;
}

export interface CsvImportPreviewResponse {
  requestId: string;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  rows: CsvImportPreviewRow[];
}

export interface CsvImportCommitResponse {
  requestId: string;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  errors: Array<{ rowNumber: number; errors: string[] }>;
}

export interface ProductSelectionResult {
  ok: boolean;
  error?: string;
  unitPriceCents?: number;
  summaryNote?: string;
}

/** Se puede pedir por sí mismo: activo en el menú y no exclusivo de combos o extras */
export function isSoldAlone(
  product: Pick<CatalogProduct, 'available' | 'allowSellAlone'>,
): boolean {
  return product.available && product.allowSellAlone !== false;
}

/** Se ofrece fuera del restaurante: tienda en línea, app Restia y WhatsApp */
export function isSoldOnline(
  product: Pick<
    CatalogProduct,
    'available' | 'allowSellAlone' | 'onlineVisibility' | 'categoryId'
  >,
  categories: readonly Pick<CatalogCategory, 'id' | 'onlineVisible'>[],
): boolean {
  if (!isSoldAlone(product) || product.onlineVisibility === 'hidden') return false;
  return (
    product.onlineVisibility === 'visible' ||
    categories.find((c) => c.id === product.categoryId)?.onlineVisible !== false
  );
}

/**
 * Resuelve el precio unitario de un producto para una sucursal y canal específicos.
 */
export function resolveProductBasePriceCents(
  product: CatalogProduct,
  branchId?: string,
  channel: SalesChannel = 'mesa',
): number {
  if (branchId) {
    const specific = product.branchChannelPrices.find(
      (p) => p.branchId === branchId && p.channel === channel,
    );
    if (specific) return specific.priceCents;
  }
  return product.basePriceCents;
}

/**
 * Precio mínimo y máximo que puede alcanzar un producto combinando variantes y extras.
 */
export function getProductPriceRangeCents(
  product: CatalogProduct,
  branchId?: string,
  channel: SalesChannel = 'mesa',
): { minCents: number; maxCents: number; baseCents: number } {
  const baseCents = resolveProductBasePriceCents(product, branchId, channel);
  const deltas = [0, ...(product.variants ?? []).map((v) => v.priceDeltaCents)];
  let minCents = baseCents + Math.min(...deltas);
  let maxCents = baseCents + Math.max(...deltas);
  for (const group of product.modifierGroups ?? []) {
    const prices = group.options.map((o) => o.priceCents).sort((a, b) => a - b);
    const minRequired = requiredChoices(group);
    minCents += prices.slice(0, minRequired).reduce((sum, c) => sum + c, 0);
    maxCents += prices
      .slice(-Math.max(1, group.maxSelect))
      .reduce((sum, c) => sum + Math.max(0, c), 0);
  }
  return { minCents: Math.max(0, minCents), maxCents: Math.max(0, maxCents), baseCents };
}

/**
 * Valida variantes y extras (obligatorios, mínimos y máximos) y calcula el precio exacto en centavos MXN.
 */
export function evaluateProductSelection(
  product: CatalogProduct,
  params: {
    branchId?: string;
    channel?: SalesChannel;
    variantId?: string | null;
    selectedOptionIds: readonly string[];
  },
): ProductSelectionResult {
  let totalCents = resolveProductBasePriceCents(
    product,
    params.branchId,
    params.channel ?? 'mesa',
  );
  const noteParts: string[] = [];

  if (params.variantId) {
    const variant = product.variants.find((v) => v.id === params.variantId);
    if (!variant) {
      return { ok: false, error: 'La variante seleccionada no pertenece a este producto.' };
    }
    totalCents += variant.priceDeltaCents;
    noteParts.push(variant.name);
  }

  const selectedSet = new Set(params.selectedOptionIds);
  for (const group of product.modifierGroups) {
    const chosen = group.options.filter((opt) => selectedSet.has(opt.id));
    const minRequired = requiredChoices(group);

    if (chosen.length < minRequired) {
      return {
        ok: false,
        error: `Selecciona al menos ${minRequired} opción(es) en «${group.name}».`,
      };
    }
    if (chosen.length > group.maxSelect) {
      return {
        ok: false,
        error: `Solo puedes elegir máximo ${group.maxSelect} extra(s) en «${group.name}».`,
      };
    }

    for (const opt of chosen) {
      if (!opt.available) {
        return {
          ok: false,
          error: `El extra «${opt.name}» no está disponible actualmente.`,
        };
      }
      totalCents += opt.priceCents;
      noteParts.push(opt.priceCents > 0 ? `+ ${opt.name}` : opt.name);
    }
  }

  return {
    ok: true,
    unitPriceCents: Math.max(0, totalCents),
    summaryNote: noteParts.join(' · '),
  };
}
