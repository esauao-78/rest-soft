import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  computeIngredientLineCostCents,
  convertToBaseUnit,
  getIngredientAvailableBaseQty,
  type InventoryBaseUnit,
  type InventoryIngredient,
  type InventoryInputUnit,
  type InventoryMovement,
  type InventoryTransferRecord,
  type OrderInventoryEventAction,
  type ProductRecipe,
  type PurchaseLineItem,
  type PurchaseRecord,
  type RecipeLine,
  type SubRecipe,
  type SupplierRecord,
  type TechnicalSheet,
  recipeOfProduct,
  tracksStock,
} from '@mesa-norte/contracts';
import { removeBankMovements } from '../finance/bank-ledger';
import { TenantStoreService } from '../store/tenant-store.service';
import { expandRecipeLines } from './order-stock';

export interface UpsertIngredientInput {
  id?: string;
  sku?: string;
  name: string;
  category?: string;
  quantityInput: number;
  unit: InventoryInputUnit;
  minStockInput: number;
  minStockUnit?: InventoryInputUnit;
  wastePercent?: number;
  avgCostPerMajorUnitCents: number;
  trackStock?: boolean;
}

export interface SaveSubRecipeInput {
  id?: string;
  name: string;
  yieldBaseQty: number;
  yieldUnit: InventoryBaseUnit;
  yieldPercent?: number;
  lines: RecipeLine[];
  /** Sin valor se conserva la ficha guardada */
  sheet?: Partial<TechnicalSheet>;
}

export interface SaveProductRecipeInput {
  recipeName?: string;
  requiresPreparation: boolean;
  yieldPercent?: number;
  lines: RecipeLine[];
  /** Sin valor se conserva la ficha guardada */
  sheet?: Partial<TechnicalSheet>;
}

const sheetText = (value: unknown, max = 1000): string =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

const sheetMinutes = (value: unknown): number | null => {
  const minutes = Math.round(Number(value));
  return minutes > 0 ? Math.min(minutes, 6000) : null;
};

function cleanSheet(input: Partial<TechnicalSheet>): TechnicalSheet {
  const columns = (Array.isArray(input.columns) ? input.columns : [])
    .map((n) => Math.round(Number(n) * 100) / 100)
    .filter((n) => n > 0 && n <= 1000);
  return {
    prepMinutes: sheetMinutes(input.prepMinutes),
    cookMinutes: sheetMinutes(input.cookMinutes),
    steps: (Array.isArray(input.steps) ? input.steps : [])
      .map((step) => sheetText(step))
      .filter(Boolean)
      .slice(0, 60),
    presentation: sheetText(input.presentation, 2000),
    columns: [...new Set([1, ...columns])].slice(0, 8),
    portion: sheetText(input.portion, 200),
    equipment: sheetText(input.equipment),
    storage: sheetText(input.storage),
    allergens: sheetText(input.allergens),
    notes: sheetText(input.notes, 2000),
  };
}

export interface CreateSupplierInput {
  name: string;
  category?: string;
  rfc?: string;
  phone?: string;
  email?: string;
  address?: string;
  active?: boolean;
}

export interface RecordPurchaseInput {
  type: 'compra' | 'devolucion';
  supplierId: string;
  invoiceRef: string;
  paymentMode?: 'contado' | 'credito';
  dueDate?: string;
  paidCents?: number;
  /** IVA de la factura; se suma a los renglones, que van sin IVA */
  taxCents?: number;
  items: Array<{
    ingredientId: string;
    quantityInput: number;
    unit: InventoryInputUnit;
    unitCostPerMajorCents: number;
  }>;
}

export interface RecordStockCountInput {
  ingredientId: string;
  countedInput: number;
  unit: InventoryInputUnit;
  reason?: string;
  /** Corrige también el costo por kg, L o pieza */
  unitCostPerMajorCents?: number;
}

export interface ProductStockInput {
  onHand?: number;
  min?: number;
  /** Las piezas nuevas se compraron: entran como compra y no como conteo */
  purchase?: {
    quantity: number;
    unitCostCents: number;
    supplierId: string;
    paymentMode: 'contado' | 'credito';
    dueDate?: string;
    idempotencyKey?: string;
  };
}

export interface RecordWasteInput {
  ingredientId: string;
  quantityInput: number;
  unit: InventoryInputUnit;
  reason: string;
}

export interface TransferInventoryInput {
  toBranchId: string;
  ingredientId: string;
  quantityInput: number;
  unit: InventoryInputUnit;
  reason: string;
}

export interface ApplyOrderInventoryEventInput {
  eventKey: string;
  action: OrderInventoryEventAction;
  orderFolio: string;
  productId: string;
  quantity: number;
  /** Insumos o subrecetas adicionales provenientes de los extras seleccionados en el pedido */
  selectedModifierLines?: Array<{
    kind: 'ingredient' | 'subrecipe';
    refId: string;
    quantityBase: number;
  }>;
  /** Obligatorio cuando action === 'cancel_after_prep' */
  cancelDisposition?: 'recuperacion' | 'merma';
  reason?: string;
}

const GENERAL_CATEGORY = 'General';
const MAX_INGREDIENT_CATEGORIES = 60;
const DEFAULT_INGREDIENT_CATEGORIES = [
  'Proteína',
  'Vegetales',
  'Abarrotes',
  'Salsas y Aderezos',
  'Bebidas',
  'Empaques',
];

@Injectable()
export class InventoryService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
  ) {}

  private executeIdempotent<T>(
    organizationId: string,
    operation: string,
    idempotencyKey: string | undefined,
    payload: unknown,
    handler: () => T,
  ): T {
    if (!idempotencyKey || !idempotencyKey.trim()) {
      return handler();
    }

    const db = this.store.getRawDatabase();
    const compositeKey = `${organizationId}::${operation}::${idempotencyKey.trim()}`;
    const requestHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(payload ?? {}))
      .digest('hex');

    const existing = db.idempotencyStore[compositeKey];
    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictException(
          'Conflicto de idempotencia: la misma clave fue enviada con datos distintos.',
        );
      }
      return existing.response as T;
    }

    const result = handler();
    db.idempotencyStore[compositeKey] = {
      requestHash,
      response: result,
    };
    this.store.persistAndAudit();
    return result;
  }

  pushMovement(
    organizationId: string,
    branchId: string,
    movement: Omit<InventoryMovement, 'id' | 'organizationId' | 'branchId' | 'createdAt'>,
  ): InventoryMovement {
    const db = this.store.getRawDatabase();
    const entry: InventoryMovement = {
      id: `imov-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      organizationId,
      branchId,
      ...movement,
      createdAt: new Date().toISOString(),
    };
    db.inventoryMovementsByBranch[branchId] = [
      entry,
      ...(db.inventoryMovementsByBranch[branchId] ?? []),
    ];
    return entry;
  }

  private expandRecipeLinesToIngredients(
    organizationId: string,
    lines: readonly RecipeLine[],
    yieldPercent: number,
    visitedSubRecipes?: ReadonlySet<string>,
  ): Map<string, number> {
    const subRecipes = this.store.getRawDatabase().subRecipesByOrg[organizationId] ?? [];
    return expandRecipeLines(subRecipes, lines, yieldPercent, visitedSubRecipes);
  }

  private recomputeProductRecipeCost(
    organizationId: string,
    branchId: string,
    recipe: ProductRecipe,
  ): number {
    const db = this.store.getRawDatabase();
    const ingredients = db.ingredientsByBranch[branchId] ?? [];
    const expanded = this.expandRecipeLinesToIngredients(
      organizationId,
      recipe.lines,
      recipe.yieldPercent,
    );
    let costCents = 0;
    for (const [ingId, baseQty] of expanded.entries()) {
      const ing = ingredients.find((i) => i.id === ingId);
      if (ing) {
        costCents += computeIngredientLineCostCents(ing, baseQty);
      }
    }
    recipe.computedCostCents = costCents;

    // Sincronizar con el producto si su costo es automático por receta
    const products = db.productsByOrg[organizationId] ?? [];
    const prod = products.find((p) => p.id === recipe.productId);
    if (prod && prod.costMode === 'auto_recipe' && recipe.lines.length > 0) {
      prod.costCents = costCents;
      prod.updatedAt = new Date().toISOString();
    }
    return costCents;
  }

  /** Un producto que se vende por pieza cuesta lo que cuesta su pieza */
  private syncPieceCost(organizationId: string, ingredient: InventoryIngredient): void {
    if (!ingredient.productId) return;
    const db = this.store.getRawDatabase();
    const product = (db.productsByOrg[organizationId] ?? []).find(
      (p) => p.id === ingredient.productId,
    );
    if (!product || product.isCombo || product.costMode !== 'manual') return;
    const recipe = recipeOfProduct(db.productRecipesByOrg[organizationId] ?? [], product);
    const pieces = this.piecesOf(organizationId, product.id);
    if (recipe?.lines.some((l) => !pieces.some((i) => i.id === l.refId))) return;
    product.costCents = ingredient.avgCostPerMajorUnitCents;
    product.updatedAt = new Date().toISOString();
  }

  /** La existencia propia del producto en cada sucursal */
  private piecesOf(organizationId: string, productId: string): InventoryIngredient[] {
    const db = this.store.getRawDatabase();
    return db.branches
      .filter((b) => b.organizationId === organizationId)
      .flatMap((b) => db.ingredientsByBranch[b.id] ?? [])
      .filter((i) => i.productId === productId);
  }

  getBranchInventoryState(organizationId: string, branchId: string) {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada en tu empresa.');

    const db = this.store.getRawDatabase();
    const ingredients = (db.ingredientsByBranch[branchId] ?? []).filter(
      (i) => i.organizationId === organizationId,
    );
    const lowStockAlerts = ingredients
      .filter((i) => tracksStock(i) && getIngredientAvailableBaseQty(i) <= i.minStockBaseQty)
      .map((i) => ({
        ingredientId: i.id,
        name: i.name,
        availableBaseQty: getIngredientAvailableBaseQty(i),
        minStockBaseQty: i.minStockBaseQty,
        baseUnit: i.baseUnit,
      }));

    const subRecipes = db.subRecipesByOrg[organizationId] ?? [];
    const productRecipes = db.productRecipesByOrg[organizationId] ?? [];
    for (const rec of productRecipes) {
      this.recomputeProductRecipeCost(organizationId, branchId, rec);
    }
    const suppliers = db.suppliersByOrg[organizationId] ?? [];
    const purchases = (db.purchasesByBranch[branchId] ?? []).filter(
      (p) => p.organizationId === organizationId,
    );
    const transfers = (db.transfersByOrg[organizationId] ?? []).filter(
      (t) => t.fromBranchId === branchId || t.toBranchId === branchId,
    );
    const movements = (db.inventoryMovementsByBranch[branchId] ?? []).filter(
      (m) => m.organizationId === organizationId,
    );
    const products = db.productsByOrg[organizationId] ?? [];
    const orgBranches = db.branches.filter((b) => b.organizationId === organizationId);

    return {
      branchId,
      ingredients,
      ingredientCategories: this.ingredientCategories(organizationId, branchId),
      lowStockAlerts,
      subRecipes,
      productRecipes,
      suppliers,
      purchases,
      transfers,
      movements,
      products,
      orgBranches,
    };
  }

  // ---------- Categorías de ingredientes ----------

  /** Lo que se compra para cocinar; los productos de reventa usan la categoría del menú */
  private categorized(organizationId: string, branchId: string): InventoryIngredient[] {
    return (this.store.getRawDatabase().ingredientsByBranch[branchId] ?? []).filter(
      (i) => i.organizationId === organizationId && !i.productId,
    );
  }

  /** Las guardadas más las que ya usa algún ingrediente */
  private ingredientCategories(organizationId: string, branchId: string): string[] {
    const saved =
      this.store.getRawDatabase().ingredientCategoriesByBranch?.[branchId] ??
      DEFAULT_INGREDIENT_CATEGORIES;
    const used = this.categorized(organizationId, branchId).map(
      (i) => i.category?.trim() || GENERAL_CATEGORY,
    );
    return [...new Set([GENERAL_CATEGORY, ...saved, ...used])].sort((a, b) =>
      a.localeCompare(b, 'es'),
    );
  }

  private storeIngredientCategories(
    organizationId: string,
    branchId: string,
    categories: string[],
    actor: { userId: string; fullName: string },
    reason: string,
  ): { categories: string[] } {
    (this.store.getRawDatabase().ingredientCategoriesByBranch ??= {})[branchId] = categories;
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'inventory.ingredient_categories_updated',
      targetType: 'ingredient_category',
      targetId: branchId,
      reason,
    });
    return { categories: this.ingredientCategories(organizationId, branchId) };
  }

  private moveCategory(organizationId: string, branchId: string, from: string, to: string): void {
    for (const item of this.categorized(organizationId, branchId)) {
      if ((item.category?.trim() || GENERAL_CATEGORY) === from) item.category = to;
    }
  }

  private editableCategory(categories: string[], name: string): string {
    if (name === GENERAL_CATEGORY) {
      throw new BadRequestException(`«${GENERAL_CATEGORY}» no se puede cambiar ni eliminar.`);
    }
    if (!categories.includes(name)) throw new NotFoundException('Esa categoría ya no existe.');
    return name;
  }

  saveIngredientCategory(
    organizationId: string,
    branchId: string,
    input: { name?: unknown; previous?: unknown },
    actor: { userId: string; fullName: string },
  ): { categories: string[] } {
    const name = typeof input.name === 'string' ? input.name.replace(/\s+/g, ' ').trim() : '';
    if (name.length < 2 || name.length > 40) {
      throw new BadRequestException('Escribe un nombre de 2 a 40 letras para la categoría.');
    }
    const current = this.ingredientCategories(organizationId, branchId);
    const previous =
      typeof input.previous === 'string' ? this.editableCategory(current, input.previous) : null;
    const same = current.find(
      (c) => c !== previous && c.localeCompare(name, 'es', { sensitivity: 'base' }) === 0,
    );
    if (same) throw new ConflictException(`Ya tienes la categoría «${same}».`);
    if (!previous && current.length >= MAX_INGREDIENT_CATEGORIES) {
      throw new BadRequestException(
        `Puedes tener hasta ${MAX_INGREDIENT_CATEGORIES} categorías. Elimina alguna.`,
      );
    }
    if (previous) this.moveCategory(organizationId, branchId, previous, name);
    return this.storeIngredientCategories(
      organizationId,
      branchId,
      [...current.filter((c) => c !== previous), name],
      actor,
      previous
        ? `Cambió la categoría de ingredientes «${previous}» a «${name}»`
        : `Agregó la categoría de ingredientes «${name}»`,
    );
  }

  /** Sus ingredientes no se borran: pasan a General */
  deleteIngredientCategory(
    organizationId: string,
    branchId: string,
    name: string,
    actor: { userId: string; fullName: string },
  ): { categories: string[] } {
    const current = this.ingredientCategories(organizationId, branchId);
    this.editableCategory(current, name);
    this.moveCategory(organizationId, branchId, name, GENERAL_CATEGORY);
    return this.storeIngredientCategories(
      organizationId,
      branchId,
      current.filter((c) => c !== name),
      actor,
      `Eliminó la categoría de ingredientes «${name}»`,
    );
  }

  upsertIngredient(
    organizationId: string,
    branchId: string,
    input: UpsertIngredientInput,
    actor: { userId: string; fullName: string },
  ): { ingredient: InventoryIngredient } {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada en tu empresa.');

    const name = (input.name ?? '').trim();
    if (name.length < 2) {
      throw new BadRequestException('Escribe un nombre válido para el ingrediente.');
    }

    const { baseQty, baseUnit } = convertToBaseUnit(input.quantityInput, input.unit);
    const minConverted = convertToBaseUnit(
      input.minStockInput,
      input.minStockUnit ?? input.unit,
    );
    if (minConverted.baseUnit !== baseUnit) {
      throw new BadRequestException(
        'La unidad del stock mínimo debe ser compatible con la unidad del ingrediente.',
      );
    }

    const db = this.store.getRawDatabase();
    const list = db.ingredientsByBranch[branchId] ?? [];
    const existing = input.id ? list.find((i) => i.id === input.id) : null;
    const now = new Date().toISOString();
    if (input.id && !existing) {
      throw new NotFoundException('Este ingrediente ya no existe. Actualiza la página.');
    }
    // Pasar de gramos a piezas dejaría mal la existencia, las recetas y los movimientos
    if (existing && existing.baseUnit !== baseUnit) {
      throw new BadRequestException(
        `«${existing.name}» se mide en ${existing.baseUnit}. Para usar otra unidad, crea otro ingrediente.`,
      );
    }
    const sameName = list.find(
      (i) => i.id !== existing?.id && i.name.trim().toLowerCase() === name.toLowerCase(),
    );
    if (sameName && name.toLowerCase() !== existing?.name.trim().toLowerCase()) {
      throw new ConflictException(`Ya tienes un ingrediente llamado «${sameName.name}».`);
    }
    const lastSku = list.reduce(
      (max, i) => Math.max(max, Number(/^ING-(\d+)$/.exec(i.sku)?.[1] ?? 0)),
      0,
    );
    const trackStock = input.trackStock ?? existing?.trackStock;

    const saved: InventoryIngredient = {
      id: existing?.id ?? `ing-${crypto.randomUUID()}`,
      organizationId,
      branchId,
      // La clave liga el mismo insumo entre sucursales: al editar se conserva
      sku:
        (input.sku ?? '').trim() ||
        existing?.sku ||
        `ING-${String(lastSku + 1).padStart(3, '0')}`,
      name,
      category: input.category?.trim() || existing?.category || 'General',
      baseUnit,
      onHandBaseQty: existing ? existing.onHandBaseQty : baseQty,
      reservedBaseQty: existing ? existing.reservedBaseQty : 0,
      minStockBaseQty: minConverted.baseQty,
      wastePercent: Math.min(95, Math.max(0, Math.round(Number(input.wastePercent) || 0))),
      avgCostPerMajorUnitCents: Math.max(
        0,
        Math.round(Number(input.avgCostPerMajorUnitCents) || 0),
      ),
      ...(existing?.productId ? { productId: existing.productId } : {}),
      ...(trackStock === false ? { trackStock: false } : {}),
      updatedAt: now,
    };

    db.ingredientsByBranch[branchId] = existing
      ? list.map((i) => (i.id === existing.id ? saved : i))
      : [...list, saved];

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'inventory.ingredient_saved',
      targetType: 'inventory_ingredient',
      targetId: saved.id,
      reason: `Ingrediente ${saved.name} (${saved.onHandBaseQty} ${saved.baseUnit}, mín. ${saved.minStockBaseQty})`,
    });

    return { ingredient: saved };
  }

  saveSubRecipe(
    organizationId: string,
    input: SaveSubRecipeInput,
    actor: { userId: string; fullName: string },
  ): { subRecipe: SubRecipe } {
    const name = (input.name ?? '').trim();
    if (name.length < 2) {
      throw new BadRequestException('Escribe un nombre válido para la subreceta.');
    }
    if (!Array.isArray(input.lines) || input.lines.length === 0) {
      throw new BadRequestException('Agrega al menos un ingrediente o subreceta.');
    }

    const db = this.store.getRawDatabase();
    const list = db.subRecipesByOrg[organizationId] ?? [];
    const id = input.id?.trim() || `sub-${Date.now().toString(36)}`;
    const yieldPercent = Math.min(100, Math.max(1, Math.round(input.yieldPercent ?? 100)));

    const sheet = input.sheet ? cleanSheet(input.sheet) : list.find((s) => s.id === id)?.sheet;
    const candidate: SubRecipe = {
      id,
      organizationId,
      name,
      yieldBaseQty: Math.max(1, Math.round(Number(input.yieldBaseQty) || 1)),
      yieldUnit: input.yieldUnit,
      yieldPercent,
      lines: input.lines,
      ...(sheet ? { sheet } : {}),
      updatedAt: new Date().toISOString(),
    };

    // Validar anti-ciclos simulando lista con el candidato
    const prevList = [...list];
    const exists = list.some((s) => s.id === id);
    db.subRecipesByOrg[organizationId] = exists
      ? list.map((s) => (s.id === id ? candidate : s))
      : [...list, candidate];

    try {
      this.expandRecipeLinesToIngredients(
        organizationId,
        candidate.lines,
        candidate.yieldPercent,
        new Set([candidate.id]),
      );
    } catch (err) {
      db.subRecipesByOrg[organizationId] = prevList;
      throw err;
    }

    this.store.persistAndAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'inventory.subrecipe_saved',
      targetType: 'sub_recipe',
      targetId: candidate.id,
      reason: `Subreceta sin ciclos guardada: ${candidate.name} (rendimiento ${candidate.yieldPercent}%)`,
    });

    return { subRecipe: candidate };
  }

  saveProductRecipe(
    organizationId: string,
    branchId: string,
    productId: string,
    input: SaveProductRecipeInput,
    actor: { userId: string; fullName: string },
  ): { recipe: ProductRecipe } {
    const db = this.store.getRawDatabase();
    const product = (db.productsByOrg[organizationId] ?? []).find(
      (p) => p.id === productId,
    );
    const isStandaloneTemplate = productId === 'new' || productId.startsWith('recipe-');
    const cleanRecipeName = input.recipeName?.trim() || product?.name || '';
    if (!product && !isStandaloneTemplate) {
      throw new NotFoundException('Producto no encontrado en tu catálogo.');
    }
    if (!product && cleanRecipeName.length < 2) {
      throw new BadRequestException(
        'Escribe el nombre del producto o receta (mínimo 2 caracteres).',
      );
    }

    const resolvedProductId =
      product?.id ??
      (productId.startsWith('recipe-')
        ? productId
        : `recipe-${Date.now().toString(36)}`);

    const list = db.productRecipesByOrg[organizationId] ?? [];
    // La receta suelta del mismo nombre pasa a ser la del producto
    const previous = product
      ? recipeOfProduct(list, product)
      : (list.find((r) => r.productId === resolvedProductId) ?? null);
    const sheet = input.sheet ? cleanSheet(input.sheet) : previous?.sheet;

    const recipe: ProductRecipe = {
      productId: resolvedProductId,
      organizationId,
      recipeName: cleanRecipeName,
      requiresPreparation: Boolean(input.requiresPreparation),
      yieldPercent: Math.min(100, Math.max(1, Math.round(input.yieldPercent ?? 100))),
      lines: input.lines ?? [],
      computedCostCents: 0,
      ...(sheet ? { sheet } : {}),
      updatedAt: new Date().toISOString(),
    };

    this.recomputeProductRecipeCost(organizationId, branchId, recipe);

    if (product) {
      if (recipe.lines.length > 0) product.costCents = recipe.computedCostCents;
      const minutes = (sheet?.prepMinutes ?? 0) + (sheet?.cookMinutes ?? 0);
      if (input.sheet && minutes > 0) product.prepTimeMinutes ??= minutes;
      product.updatedAt = new Date().toISOString();
    }

    db.productRecipesByOrg[organizationId] = previous
      ? list.map((r) => (r === previous ? recipe : r))
      : [...list, recipe];

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'inventory.recipe_saved',
      targetType: 'product_recipe',
      targetId: resolvedProductId,
      reason: `Ficha técnica de ${cleanRecipeName} (${recipe.lines.length} líneas, costo $${(recipe.computedCostCents / 100).toFixed(2)})`,
    });

    return { recipe };
  }

  /** Existencia por pieza de un producto sin receta: refrescos, postres comprados */
  setProductStock(
    organizationId: string,
    branchId: string,
    productId: string,
    input: ProductStockInput,
    actor: { userId: string; fullName: string },
  ): { ingredient: InventoryIngredient; recipe: ProductRecipe } {
    const db = this.store.getRawDatabase();
    const product = (db.productsByOrg[organizationId] ?? []).find((p) => p.id === productId);
    if (!product) throw new NotFoundException('Producto no encontrado en tu catálogo.');
    for (const value of [input.onHand, input.min]) {
      if (value !== undefined && (!Number.isInteger(value) || value < 0 || value > 1_000_000)) {
        throw new BadRequestException('Escribe las existencias en piezas completas.');
      }
    }
    // Se revisa antes de crear nada: una compra a medias dejaría la existencia sin su gasto
    const { purchase } = input;
    if (purchase) {
      if (!Number.isInteger(purchase.quantity) || purchase.quantity < 1 || purchase.quantity > 1_000_000) {
        throw new BadRequestException('Escribe cuántas piezas compraste.');
      }
      if (!Number.isSafeInteger(purchase.unitCostCents) || purchase.unitCostCents < 1) {
        throw new BadRequestException('Escribe cuánto pagaste por cada pieza.');
      }
      if (!(db.suppliersByOrg[organizationId] ?? []).some((s) => s.id === purchase.supplierId)) {
        throw new BadRequestException('Elige a qué proveedor se lo compraste.');
      }
    }
    const recipes = db.productRecipesByOrg[organizationId] ?? [];
    const recipe = recipeOfProduct(recipes, product);
    const orgIngredients = db.branches
      .filter((b) => b.organizationId === organizationId)
      .flatMap((b) => db.ingredientsByBranch[b.id] ?? []);
    const usesInputs = (recipe?.lines ?? []).some((line) => {
      const source = orgIngredients.find((i) => i.id === line.refId);
      return line.kind !== 'ingredient' || (source && source.productId !== productId);
    });
    if (usesInputs) {
      throw new ConflictException(
        `«${product.name}» descuenta los insumos de su receta. Cuenta esos insumos en Inventario.`,
      );
    }

    const now = new Date().toISOString();
    const list = db.ingredientsByBranch[branchId] ?? [];
    const sibling = orgIngredients.find((i) => i.productId === productId);
    let ingredient = list.find(
      (i) => i.productId === productId || (sibling && i.sku === sibling.sku),
    );
    if (!ingredient) {
      ingredient = {
        id: `ing-${crypto.randomUUID()}`,
        organizationId,
        branchId,
        sku: sibling?.sku ?? product.sku,
        name: product.name,
        category: 'Productos por pieza',
        baseUnit: 'pza',
        onHandBaseQty: 0,
        reservedBaseQty: 0,
        minStockBaseQty: 0,
        avgCostPerMajorUnitCents: product.costCents ?? 0,
        updatedAt: now,
      };
      db.ingredientsByBranch[branchId] = [...list, ingredient];
    }
    ingredient.productId = productId;
    if (input.min !== undefined) ingredient.minStockBaseQty = input.min;
    ingredient.updatedAt = now;

    const linked = recipe?.lines.some((l) => orgIngredients.some((i) => i.id === l.refId));
    const saved: ProductRecipe = {
      ...(recipe ?? { requiresPreparation: false, yieldPercent: 100, computedCostCents: 0 }),
      productId,
      organizationId,
      recipeName: product.name,
      lines: linked
        ? recipe!.lines
        : [{ kind: 'ingredient', refId: ingredient.id, quantityBase: 1 }],
      updatedAt: now,
    };
    db.productRecipesByOrg[organizationId] = recipe
      ? recipes.map((r) => (r === recipe ? saved : r))
      : [...recipes, saved];
    this.recomputeProductRecipeCost(organizationId, branchId, saved);

    if (purchase) {
      this.recordPurchaseOrReturn(
        organizationId,
        branchId,
        {
          type: 'compra',
          supplierId: purchase.supplierId,
          invoiceRef: 'S/F',
          paymentMode: purchase.paymentMode === 'credito' ? 'credito' : 'contado',
          ...(purchase.paymentMode === 'credito' && purchase.dueDate
            ? { dueDate: purchase.dueDate }
            : {}),
          items: [
            {
              ingredientId: ingredient.id,
              quantityInput: purchase.quantity,
              unit: 'pza',
              unitCostPerMajorCents: purchase.unitCostCents,
            },
          ],
        },
        actor,
        purchase.idempotencyKey,
      );
    } else if (input.onHand !== undefined && input.onHand !== ingredient.onHandBaseQty) {
      this.recordStockCount(
        organizationId,
        branchId,
        {
          ingredientId: ingredient.id,
          countedInput: input.onHand,
          unit: 'pza',
          reason: 'Existencia capturada en el producto',
        },
        actor,
      );
    } else {
      this.store.persistAndAudit();
    }
    return { ingredient, recipe: saved };
  }

  deleteProductRecipe(
    organizationId: string,
    branchId: string,
    productId: string,
    actor: { userId: string; fullName: string },
  ): { deleted: true; productId: string } {
    const db = this.store.getRawDatabase();
    const list = db.productRecipesByOrg[organizationId] ?? [];
    const target = list.find((r) => r.productId === productId);
    if (!target) {
      throw new NotFoundException('No se encontró la receta a eliminar.');
    }
    db.productRecipesByOrg[organizationId] = list.filter(
      (r) => r.productId !== productId,
    );
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'inventory.recipe_deleted',
      targetType: 'product_recipe',
      targetId: productId,
      reason: `Receta eliminada: ${target.recipeName ?? productId}`,
    });
    return { deleted: true, productId };
  }

  deleteIngredient(
    organizationId: string,
    branchId: string,
    ingredientId: string,
    actor: { userId: string; fullName: string },
  ): { deleted: true; ingredientId: string } {
    const db = this.store.getRawDatabase();
    const list = db.ingredientsByBranch[branchId] ?? [];
    const target = list.find(
      (i) => i.id === ingredientId && i.organizationId === organizationId,
    );
    if (!target) {
      throw new NotFoundException('No se encontró el ingrediente a eliminar.');
    }
    const uses = (lines: readonly RecipeLine[]) =>
      lines.some((l) => l.kind === 'ingredient' && l.refId === ingredientId);
    const recipe = (db.productRecipesByOrg[organizationId] ?? []).find((r) => uses(r.lines));
    const subRecipe = (db.subRecipesByOrg[organizationId] ?? []).find((s) => uses(s.lines));
    if (subRecipe || (recipe && recipe.productId !== target.productId)) {
      const usedIn =
        subRecipe?.name ??
        (db.productsByOrg[organizationId] ?? []).find((p) => p.id === recipe!.productId)?.name ??
        recipe!.recipeName ??
        'una receta';
      throw new ConflictException(
        `«${target.name}» se usa en «${usedIn}». Quítalo de esa receta antes de eliminarlo.`,
      );
    }
    db.ingredientsByBranch[branchId] = list.filter((i) => i.id !== ingredientId);
    if (target.productId) this.unlinkPiece(organizationId, target);
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'inventory.ingredient_deleted',
      targetType: 'inventory_ingredient',
      targetId: ingredientId,
      reason: `Ingrediente eliminado: ${target.name}`,
    });
    return { deleted: true, ingredientId };
  }

  /** Sin su existencia el producto se sigue vendiendo, pero ya no controla stock */
  private unlinkPiece(organizationId: string, removed: InventoryIngredient): void {
    const db = this.store.getRawDatabase();
    const productId = removed.productId!;
    // Las demás sucursales conservan la suya
    const sibling = this.piecesOf(organizationId, productId)[0];
    const recipes = db.productRecipesByOrg[organizationId] ?? [];
    const recipe = recipes.find(
      (r) => r.productId === productId && r.lines.some((l) => l.refId === removed.id),
    );
    if (recipe) {
      recipe.lines = sibling
        ? recipe.lines.map((l) => (l.refId === removed.id ? { ...l, refId: sibling.id } : l))
        : recipe.lines.filter((l) => l.refId !== removed.id);
      if (recipe.lines.length === 0 && !recipe.sheet) {
        db.productRecipesByOrg[organizationId] = recipes.filter((r) => r !== recipe);
      }
    }
    const product = (db.productsByOrg[organizationId] ?? []).find((p) => p.id === productId);
    if (product && !sibling && !recipe?.lines.length) {
      product.trackStock = false;
      product.updatedAt = new Date().toISOString();
    }
  }

  deleteSubRecipe(
    organizationId: string,
    branchId: string,
    subRecipeId: string,
    actor: { userId: string; fullName: string },
  ): { deleted: true; subRecipeId: string } {
    const db = this.store.getRawDatabase();
    const list = db.subRecipesByOrg[organizationId] ?? [];
    const target = list.find((s) => s.id === subRecipeId);
    if (!target) {
      throw new NotFoundException('No se encontró la subreceta a eliminar.');
    }
    db.subRecipesByOrg[organizationId] = list.filter((s) => s.id !== subRecipeId);
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'inventory.subrecipe_deleted',
      targetType: 'sub_recipe',
      targetId: subRecipeId,
      reason: `Subreceta eliminada: ${target.name}`,
    });
    return { deleted: true, subRecipeId };
  }

  updateSupplier(
    organizationId: string,
    supplierId: string,
    input: CreateSupplierInput,
    actor: { userId: string; fullName: string },
  ): { supplier: SupplierRecord } {
    const db = this.store.getRawDatabase();
    const list = db.suppliersByOrg[organizationId] ?? [];
    const target = list.find((s) => s.id === supplierId);
    if (!target) {
      throw new NotFoundException('No se encontró el proveedor a editar.');
    }
    const name = (input.name ?? target.name).trim();
    if (name.length < 2) {
      throw new BadRequestException('Escribe un nombre válido para el proveedor.');
    }
    target.name = name;
    if (input.category !== undefined) {
      target.category = input.category.trim() || 'General';
    }
    if (input.rfc !== undefined) target.rfc = input.rfc.trim().toUpperCase();
    if (input.phone !== undefined) target.phone = input.phone.trim();
    if (input.email !== undefined) target.email = input.email.trim();
    if (input.address !== undefined) target.address = input.address.trim().slice(0, 200);
    if (input.active !== undefined) target.active = Boolean(input.active);
    target.updatedAt = new Date().toISOString();

    this.store.persistAndAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'inventory.supplier_updated',
      targetType: 'supplier',
      targetId: supplierId,
      reason: `Proveedor actualizado: ${target.name}`,
    });
    return { supplier: target };
  }

  deleteSupplier(
    organizationId: string,
    supplierId: string,
    actor: { userId: string; fullName: string },
  ): { deleted: true; supplierId: string } {
    const db = this.store.getRawDatabase();
    const list = db.suppliersByOrg[organizationId] ?? [];
    const target = list.find((s) => s.id === supplierId);
    if (!target) {
      throw new NotFoundException('No se encontró el proveedor a eliminar.');
    }
    const uses = (r: { supplierId?: string | null }) => r.supplierId === supplierId;
    const hasHistory = db.branches
      .filter((b) => b.organizationId === organizationId)
      .some(
        (b) =>
          (db.purchasesByBranch[b.id] ?? []).some(uses) ||
          (db.arApByBranch[b.id] ?? []).some(uses) ||
          (db.expensesByBranch[b.id] ?? []).some(uses),
      );
    if (hasHistory) {
      throw new ConflictException(
        `${target.name} ya tiene movimientos. Desactívalo para conservar su historial.`,
      );
    }
    for (const product of db.productsByOrg[organizationId] ?? []) {
      if (product.supplierId === supplierId) product.supplierId = null;
    }
    db.suppliersByOrg[organizationId] = list.filter((s) => s.id !== supplierId);
    this.store.persistAndAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'inventory.supplier_deleted',
      targetType: 'supplier',
      targetId: supplierId,
      reason: `Proveedor eliminado: ${target.name}`,
    });
    return { deleted: true, supplierId };
  }

  createSupplier(
    organizationId: string,
    input: CreateSupplierInput,
    actor: { userId: string; fullName: string },
  ): { supplier: SupplierRecord } {
    const name = (input.name ?? '').trim();
    if (name.length < 2) {
      throw new BadRequestException('Escribe el nombre del proveedor.');
    }
    const supplier: SupplierRecord = {
      id: `sup-${Date.now().toString(36)}`,
      organizationId,
      name,
      category: (input.category ?? '').trim() || 'General',
      rfc: (input.rfc ?? '').trim().toUpperCase(),
      phone: (input.phone ?? '').trim(),
      email: (input.email ?? '').trim(),
      address: (input.address ?? '').trim().slice(0, 200),
      balanceCents: 0,
      active: input.active !== false,
      updatedAt: new Date().toISOString(),
    };
    const db = this.store.getRawDatabase();
    db.suppliersByOrg[organizationId] = [
      ...(db.suppliersByOrg[organizationId] ?? []),
      supplier,
    ];
    this.store.persistAndAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'inventory.supplier_created',
      targetType: 'supplier',
      targetId: supplier.id,
      reason: `Proveedor registrado: ${supplier.name}`,
    });
    return { supplier };
  }

  recordPurchaseOrReturn(
    organizationId: string,
    branchId: string,
    input: RecordPurchaseInput,
    actor: { userId: string; fullName: string },
    idempotencyKey?: string,
  ): { purchase: PurchaseRecord; supplierBalanceCents: number } {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada.');

    return this.executeIdempotent(
      organizationId,
      `inventory.purchase.${branchId}`,
      idempotencyKey,
      input,
      () => {
        const db = this.store.getRawDatabase();
        const supplier = (db.suppliersByOrg[organizationId] ?? []).find(
          (s) => s.id === input.supplierId,
        );
        if (!supplier) throw new NotFoundException('Proveedor no encontrado.');
        if (!Array.isArray(input.items) || input.items.length === 0) {
          throw new BadRequestException('Agrega al menos un ingrediente a la compra.');
        }

        const taxCents = Number(input.taxCents ?? 0);
        if (!Number.isSafeInteger(taxCents) || taxCents < 0) {
          throw new BadRequestException('Revisa el IVA de la factura.');
        }
        const ingredients = db.ingredientsByBranch[branchId] ?? [];
        const lines: PurchaseLineItem[] = [];
        let totalCents = 0;

        for (const item of input.items) {
          const ing = ingredients.find((i) => i.id === item.ingredientId);
          if (!ing) throw new NotFoundException(`Ingrediente no encontrado: ${item.ingredientId}`);

          const { baseQty, baseUnit } = convertToBaseUnit(item.quantityInput, item.unit);
          if (baseUnit !== ing.baseUnit) {
            throw new BadRequestException(
              `Unidad incompatible para ${ing.name} (requiere ${ing.baseUnit}).`,
            );
          }
          if (baseQty <= 0) {
            throw new BadRequestException('La cantidad debe ser mayor a 0.');
          }

          const unitCostPerMajorCents = Math.max(
            0,
            Math.round(Number(item.unitCostPerMajorCents) || 0),
          );
          const divisor = ing.baseUnit === 'pza' ? 1 : 1000;
          const lineTotalCents = Math.round((unitCostPerMajorCents * baseQty) / divisor);
          totalCents += lineTotalCents;

          if (input.type === 'compra') {
            // Costo promedio ponderado (CPP)
            const prevQty = Math.max(0, ing.onHandBaseQty);
            const newQty = prevQty + baseQty;
            const prevValue = (prevQty * ing.avgCostPerMajorUnitCents) / divisor;
            const buyValue = (baseQty * unitCostPerMajorCents) / divisor;
            ing.avgCostPerMajorUnitCents =
              newQty > 0
                ? Math.round(((prevValue + buyValue) / newQty) * divisor)
                : unitCostPerMajorCents;
            ing.onHandBaseQty += baseQty;
            this.syncPieceCost(organizationId, ing);
          } else {
            if (getIngredientAvailableBaseQty(ing) < baseQty) {
              throw new ConflictException(
                `Existencia disponible insuficiente de ${ing.name} para devolución.`,
              );
            }
            ing.onHandBaseQty -= baseQty;
          }
          ing.updatedAt = new Date().toISOString();

          this.pushMovement(organizationId, branchId, {
            ingredientId: ing.id,
            ingredientName: ing.name,
            type: input.type === 'compra' ? 'compra' : 'devolucion_proveedor',
            deltaOnHandBase: input.type === 'compra' ? baseQty : -baseQty,
            deltaReservedBase: 0,
            unitCostPerMajorCents,
            reference: input.invoiceRef.trim() || 'S/F',
            reason: `${input.type === 'compra' ? 'Compra' : 'Devolución'} con ${supplier.name}`,
            createdBy: actor.fullName,
          });

          lines.push({
            ingredientId: ing.id,
            ingredientName: ing.name,
            quantityInput: item.quantityInput,
            unit: item.unit,
            quantityBase: baseQty,
            unitCostPerMajorCents,
            lineTotalCents,
          });
        }

        totalCents += taxCents;
        const paidCents =
          input.type === 'compra' && input.paymentMode === 'contado'
            ? totalCents
            : Math.max(0, Math.min(totalCents, Math.round(Number(input.paidCents ?? 0))));
        const pendingCents =
          input.type === 'compra' ? Math.max(0, totalCents - paidCents) : 0;

        if (input.type === 'compra') {
          supplier.balanceCents += pendingCents;
        } else {
          supplier.balanceCents = Math.max(0, supplier.balanceCents - totalCents);
        }
        supplier.updatedAt = new Date().toISOString();

        // Recalcular costos de recetas que dependan de estos ingredientes
        for (const recipe of db.productRecipesByOrg[organizationId] ?? []) {
          this.recomputeProductRecipeCost(organizationId, branchId, recipe);
        }

        const nowIso = new Date().toISOString();
        const purchase: PurchaseRecord = {
          id: `pur-${Date.now().toString(36)}`,
          organizationId,
          branchId,
          type: input.type,
          supplierId: supplier.id,
          supplierName: supplier.name,
          invoiceRef: input.invoiceRef.trim() || 'S/F',
          items: lines,
          totalCents,
          ...(taxCents > 0 ? { taxCents } : {}),
          paidCents,
          createdBy: actor.fullName,
          createdAt: nowIso,
        };

        db.purchasesByBranch[branchId] = [
          purchase,
          ...(db.purchasesByBranch[branchId] ?? []),
        ];

        // Sincronizar automáticamente con Finanzas sin duplicar COGS en Estado de Resultados:
        // - Si queda saldo a crédito -> crear Cuenta por Pagar (CxP) vinculada al proveedor
        if (input.type === 'compra' && pendingCents > 0) {
          const itemsSummary = lines
            .map((l) => `${l.quantityInput} ${l.unit} ${l.ingredientName}`)
            .join(', ');
          db.arApByBranch[branchId] = [
            {
              id: `arap-pur-${Date.now().toString(36)}`,
              organizationId,
              branchId,
              kind: 'por_pagar',
              counterparty: supplier.name,
              description: `Compra ${purchase.invoiceRef}: ${itemsSummary}`.slice(0, 140),
              dueDate: input.dueDate || nowIso.slice(0, 10),
              amountCents: pendingCents,
              settledCents: 0,
              status: 'pendiente',
              supplierId: supplier.id,
              purchaseId: purchase.id,
              createdAt: nowIso,
            },
            ...(db.arApByBranch[branchId] ?? []),
          ];
        }

        // - Si se pagó de contado (o parcial hoy) -> registrar salida en cuenta bancaria principal si existe
        if (input.type === 'compra' && paidCents > 0) {
          const defaultBank = (db.bankAccountsByOrg[organizationId] ?? [])[0];
          if (defaultBank) {
            defaultBank.balanceCents -= paidCents;
            defaultBank.updatedAt = nowIso;
            db.bankMovementsByOrg[organizationId] = [
              {
                id: `bmov-pur-${Date.now().toString(36)}`,
                organizationId,
                branchId,
                bankAccountId: defaultBank.id,
                bankAccountName: defaultBank.name,
                type: 'gasto',
                amountCents: -paidCents,
                date: nowIso.slice(0, 10),
                reference: purchase.invoiceRef,
                description: `Compra de insumos a ${supplier.name} (${purchase.invoiceRef})`,
                reconciled: true,
                externalHash: null,
                createdBy: actor.fullName,
                createdAt: nowIso,
                sourceType: 'compra',
                sourceId: purchase.id,
              },
              ...(db.bankMovementsByOrg[organizationId] ?? []),
            ];
          }
        }

        this.store.persistAndAudit({
          organizationId,
          branchId,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          action: `inventory.${input.type}`,
          targetType: 'purchase',
          targetId: purchase.id,
          reason: `${input.type} ${purchase.invoiceRef} con ${supplier.name} por $${(totalCents / 100).toFixed(2)}`,
        });

        return { purchase, supplierBalanceCents: supplier.balanceCents };
      },
    );
  }

  deletePurchaseOrReturn(
    organizationId: string,
    branchId: string,
    purchaseId: string,
    actor: { userId: string; fullName: string },
  ): { deleted: boolean } {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada.');

    const db = this.store.getRawDatabase();
    const list = db.purchasesByBranch[branchId] ?? [];
    const idx = list.findIndex(
      (p) => p.id === purchaseId && p.organizationId === organizationId,
    );
    if (idx === -1) {
      throw new NotFoundException('Compra o devolución no encontrada.');
    }

    const purchase = list[idx]!;
    const nowIso = new Date().toISOString();

    // Los pagos hechos después también salen del banco; si ya se conciliaron, nada cambia
    const payableIds = new Set(
      (db.arApByBranch[branchId] ?? [])
        .filter((r) => r.purchaseId === purchase.id)
        .map((r) => r.id),
    );
    const paidLaterCents = (db.arApByBranch[branchId] ?? [])
      .filter((r) => payableIds.has(r.id))
      .reduce((sum, r) => sum + r.settledCents, 0);
    removeBankMovements(
      db,
      organizationId,
      (m) =>
        (m.sourceType === 'por_cobrar_pagar' && payableIds.has(m.sourceId ?? '')) ||
        (m.sourceType === 'compra' && m.sourceId === purchase.id),
    );
    const paidAtPurchaseCents = purchase.paidCents - paidLaterCents;
    const ingredients = db.ingredientsByBranch[branchId] ?? [];

    // 1. Revertir existencias en inventario y registrar asiento en Kardex
    for (const line of purchase.items) {
      const ing = ingredients.find((i) => i.id === line.ingredientId);
      if (!ing) continue;
      const delta = purchase.type === 'compra' ? -line.quantityBase : line.quantityBase;
      ing.onHandBaseQty = Math.max(0, ing.onHandBaseQty + delta);
      ing.updatedAt = nowIso;

      this.pushMovement(organizationId, branchId, {
        ingredientId: ing.id,
        ingredientName: ing.name,
        type: 'conteo_ajuste',
        deltaOnHandBase: delta,
        deltaReservedBase: 0,
        unitCostPerMajorCents: line.unitCostPerMajorCents,
        reference: purchase.invoiceRef,
        reason: `Eliminación de ${purchase.type} ${purchase.invoiceRef} (${purchase.supplierName})`,
        createdBy: actor.fullName,
      });
    }

    // 2. Revertir saldo del proveedor
    const supplier = (db.suppliersByOrg[organizationId] ?? []).find(
      (s) => s.id === purchase.supplierId,
    );
    if (supplier) {
      if (purchase.type === 'compra') {
        const unpaidCents = Math.max(0, purchase.totalCents - purchase.paidCents);
        supplier.balanceCents = Math.max(0, supplier.balanceCents - unpaidCents);
      } else {
        supplier.balanceCents += purchase.totalCents;
      }
      supplier.updatedAt = nowIso;
    }

    // 3. Eliminar Cuenta por Pagar asociada (si existe)
    db.arApByBranch[branchId] = (db.arApByBranch[branchId] ?? []).filter(
      (r) => r.purchaseId !== purchase.id,
    );

    // 4. Revertir movimiento bancario si se pagó de contado
    if (purchase.type === 'compra' && paidAtPurchaseCents > 0) {
      const movs = db.bankMovementsByOrg[organizationId] ?? [];
      const movIdx = movs.findIndex(
        (m) =>
          !m.sourceType &&
          m.branchId === branchId &&
          m.reference === purchase.invoiceRef &&
          m.amountCents === -paidAtPurchaseCents &&
          m.description.includes(purchase.supplierName),
      );
      if (movIdx !== -1) {
        const mov = movs[movIdx]!;
        const bank = (db.bankAccountsByOrg[organizationId] ?? []).find(
          (b) => b.id === mov.bankAccountId,
        );
        if (bank) {
          bank.balanceCents += paidAtPurchaseCents;
          bank.updatedAt = nowIso;
        }
        movs.splice(movIdx, 1);
      }
    }

    // 5. Eliminar el registro de compra/devolución
    list.splice(idx, 1);

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: `inventory.${purchase.type}_deleted`,
      targetType: 'purchase',
      targetId: purchase.id,
      reason: `Eliminada ${purchase.type} ${purchase.invoiceRef} de ${purchase.supplierName} por $${(purchase.totalCents / 100).toFixed(2)} (existencias, saldo y CxP revertidos).`,
    });

    return { deleted: true };
  }

  recordStockCount(
    organizationId: string,
    branchId: string,
    input: RecordStockCountInput,
    actor: { userId: string; fullName: string },
  ): { ingredient: InventoryIngredient; deltaBase: number } {
    const db = this.store.getRawDatabase();
    const ing = (db.ingredientsByBranch[branchId] ?? []).find(
      (i) => i.id === input.ingredientId && i.organizationId === organizationId,
    );
    if (!ing) throw new NotFoundException('Ingrediente no encontrado.');

    const { baseQty, baseUnit } = convertToBaseUnit(input.countedInput, input.unit);
    if (baseUnit !== ing.baseUnit) {
      throw new BadRequestException(`Unidad incompatible (espera ${ing.baseUnit}).`);
    }

    const cost = input.unitCostPerMajorCents;
    if (cost !== undefined && (!Number.isSafeInteger(cost) || cost < 0)) {
      throw new BadRequestException('Revisa el costo.');
    }
    const costChanged = cost !== undefined && cost !== ing.avgCostPerMajorUnitCents;
    if (costChanged) {
      ing.avgCostPerMajorUnitCents = cost;
      this.syncPieceCost(organizationId, ing);
    }

    const deltaBase = baseQty - ing.onHandBaseQty;
    ing.onHandBaseQty = baseQty;
    ing.updatedAt = new Date().toISOString();

    // Corregir solo el costo no mueve existencias
    if (deltaBase !== 0 || !costChanged) {
      this.pushMovement(organizationId, branchId, {
        ingredientId: ing.id,
        ingredientName: ing.name,
        type: 'conteo_ajuste',
        deltaOnHandBase: deltaBase,
        deltaReservedBase: 0,
        unitCostPerMajorCents: ing.avgCostPerMajorUnitCents,
        reference: 'CONTEO',
        reason: (input.reason ?? '').trim() || 'Conteo físico de inventario',
        createdBy: actor.fullName,
      });
    }

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'inventory.stock_count',
      targetType: 'inventory_ingredient',
      targetId: ing.id,
      reason: `Conteo físico de ${ing.name}: ajuste ${deltaBase >= 0 ? '+' : ''}${deltaBase} ${ing.baseUnit}${costChanged ? `, costo $${(cost / 100).toFixed(2)}` : ''}`,
    });

    return { ingredient: ing, deltaBase };
  }

  recordManualWaste(
    organizationId: string,
    branchId: string,
    input: RecordWasteInput,
    actor: { userId: string; fullName: string },
  ): { ingredient: InventoryIngredient } {
    const db = this.store.getRawDatabase();
    const ing = (db.ingredientsByBranch[branchId] ?? []).find(
      (i) => i.id === input.ingredientId && i.organizationId === organizationId,
    );
    if (!ing) throw new NotFoundException('Ingrediente no encontrado.');

    const reason = (input.reason ?? '').trim();
    if (reason.length < 3) {
      throw new BadRequestException('Indica el motivo de la merma (mín. 3 caracteres).');
    }

    const { baseQty, baseUnit } = convertToBaseUnit(input.quantityInput, input.unit);
    if (baseUnit !== ing.baseUnit || baseQty <= 0) {
      throw new BadRequestException('Cantidad o unidad inválida para merma.');
    }
    if (getIngredientAvailableBaseQty(ing) < baseQty) {
      throw new ConflictException('Existencia disponible insuficiente para registrar esta merma.');
    }

    ing.onHandBaseQty -= baseQty;
    ing.updatedAt = new Date().toISOString();

    this.pushMovement(organizationId, branchId, {
      ingredientId: ing.id,
      ingredientName: ing.name,
      type: 'merma_manual',
      deltaOnHandBase: -baseQty,
      deltaReservedBase: 0,
      unitCostPerMajorCents: ing.avgCostPerMajorUnitCents,
      reference: 'MERMA',
      reason,
      createdBy: actor.fullName,
    });

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'inventory.waste',
      targetType: 'inventory_ingredient',
      targetId: ing.id,
      reason: `Merma de ${baseQty} ${ing.baseUnit} en ${ing.name}: ${reason}`,
    });

    return { ingredient: ing };
  }

  transferBetweenBranches(
    organizationId: string,
    fromBranchId: string,
    input: TransferInventoryInput,
    actor: { userId: string; fullName: string },
  ): { transfer: InventoryTransferRecord } {
    const fromBranch = this.store.findBranchScoped(organizationId, fromBranchId);
    const toBranch = this.store.findBranchScoped(organizationId, input.toBranchId);
    if (!fromBranch || !toBranch) {
      throw new NotFoundException('Sucursal origen o destino no encontrada en tu empresa.');
    }
    if (fromBranch.id === toBranch.id) {
      throw new BadRequestException('Selecciona una sucursal destino diferente.');
    }

    const db = this.store.getRawDatabase();
    const sourceIng = (db.ingredientsByBranch[fromBranch.id] ?? []).find(
      (i) => i.id === input.ingredientId && i.organizationId === organizationId,
    );
    if (!sourceIng) throw new NotFoundException('Ingrediente no encontrado en sucursal origen.');

    const { baseQty, baseUnit } = convertToBaseUnit(input.quantityInput, input.unit);
    if (baseUnit !== sourceIng.baseUnit || baseQty <= 0) {
      throw new BadRequestException('Cantidad o unidad inválida para traspaso.');
    }
    if (getIngredientAvailableBaseQty(sourceIng) < baseQty) {
      throw new ConflictException(
        `Existencia disponible insuficiente de ${sourceIng.name} para traspaso.`,
      );
    }

    sourceIng.onHandBaseQty -= baseQty;
    sourceIng.updatedAt = new Date().toISOString();

    const destList = db.ingredientsByBranch[toBranch.id] ?? [];
    let destIng = destList.find(
      (i) => i.sku === sourceIng.sku && i.organizationId === organizationId,
    );
    if (!destIng) {
      destIng = {
        ...sourceIng,
        id: `ing-${Date.now().toString(36)}-tr`,
        branchId: toBranch.id,
        onHandBaseQty: 0,
        reservedBaseQty: 0,
      };
      db.ingredientsByBranch[toBranch.id] = [...destList, destIng];
    }
    destIng.onHandBaseQty += baseQty;
    destIng.updatedAt = new Date().toISOString();

    this.pushMovement(organizationId, fromBranch.id, {
      ingredientId: sourceIng.id,
      ingredientName: sourceIng.name,
      type: 'traspaso_salida',
      deltaOnHandBase: -baseQty,
      deltaReservedBase: 0,
      unitCostPerMajorCents: sourceIng.avgCostPerMajorUnitCents,
      reference: `TR-${toBranch.name}`,
      reason: input.reason.trim() || `Traspaso a ${toBranch.name}`,
      createdBy: actor.fullName,
    });
    this.pushMovement(organizationId, toBranch.id, {
      ingredientId: destIng.id,
      ingredientName: destIng.name,
      type: 'traspaso_entrada',
      deltaOnHandBase: baseQty,
      deltaReservedBase: 0,
      unitCostPerMajorCents: sourceIng.avgCostPerMajorUnitCents,
      reference: `TR-${fromBranch.name}`,
      reason: input.reason.trim() || `Recibido de ${fromBranch.name}`,
      createdBy: actor.fullName,
    });

    const transfer: InventoryTransferRecord = {
      id: `trf-${Date.now().toString(36)}`,
      organizationId,
      fromBranchId: fromBranch.id,
      fromBranchName: fromBranch.name,
      toBranchId: toBranch.id,
      toBranchName: toBranch.name,
      ingredientId: sourceIng.id,
      ingredientName: sourceIng.name,
      quantityBase: baseQty,
      baseUnit: sourceIng.baseUnit,
      reason: input.reason.trim() || 'Traspaso entre sucursales',
      createdBy: actor.fullName,
      createdAt: new Date().toISOString(),
    };
    db.transfersByOrg[organizationId] = [
      transfer,
      ...(db.transfersByOrg[organizationId] ?? []),
    ];

    this.store.persistAndAudit({
      organizationId,
      branchId: fromBranch.id,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'inventory.transfer',
      targetType: 'inventory_transfer',
      targetId: transfer.id,
      reason: `Traspaso ${baseQty} ${sourceIng.baseUnit} de ${sourceIng.name}: ${fromBranch.name} -> ${toBranch.name}`,
    });

    return { transfer };
  }

  /**
   * Motor de reserva, consumo idempotente, cancelación antes/después de preparación
   * y control de concurrencia por la última porción.
   */
  applyOrderInventoryEvent(
    organizationId: string,
    branchId: string,
    input: ApplyOrderInventoryEventInput,
    actor: { userId: string; fullName: string },
  ): {
    duplicateIgnored: boolean;
    affectedIngredients: Array<{
      ingredientId: string;
      name: string;
      onHandBaseQty: number;
      reservedBaseQty: number;
      availableBaseQty: number;
      lowStockAlert: boolean;
    }>;
  } {
    const db = this.store.getRawDatabase();
    const compositeEventKey = `${organizationId}::${branchId}::${input.eventKey.trim()}`;
    if (db.processedInventoryEventKeys[compositeEventKey]) {
      return {
        duplicateIgnored: true,
        affectedIngredients: [],
      };
    }

    const recipe = (db.productRecipesByOrg[organizationId] ?? []).find(
      (r) => r.productId === input.productId,
    );
    const extraLines = (input.selectedModifierLines ?? []).filter(
      (l) => l && l.refId && Number(l.quantityBase) > 0,
    );
    const combinedLines = [...(recipe?.lines ?? []), ...extraLines];
    if (combinedLines.length === 0) {
      db.processedInventoryEventKeys[compositeEventKey] = { skippedNoRecipe: true };
      this.store.persistAndAudit();
      return { duplicateIgnored: false, affectedIngredients: [] };
    }

    const requiresPreparation = recipe ? recipe.requiresPreparation : true;
    const qty = Math.max(1, Math.round(Number(input.quantity) || 1));
    const perUnitMap = this.expandRecipeLinesToIngredients(
      organizationId,
      recipe?.lines ?? [],
      recipe?.yieldPercent ?? 100,
    );
    if (extraLines.length > 0) {
      const extraMap = this.expandRecipeLinesToIngredients(organizationId, extraLines, 100);
      for (const [ingId, baseQty] of extraMap.entries()) {
        perUnitMap.set(ingId, (perUnitMap.get(ingId) ?? 0) + baseQty);
      }
    }
    const requiredByIng = new Map<string, number>();
    for (const [ingId, baseQty] of perUnitMap.entries()) {
      requiredByIng.set(ingId, baseQty * qty);
    }

    const ingredients = db.ingredientsByBranch[branchId] ?? [];

    // Validación previa atómica (concurrencia por la última porción)
    if (
      input.action === 'confirm_reserve' ||
      (input.action === 'deliver_consume' && !requiresPreparation)
    ) {
      for (const [ingId, reqQty] of requiredByIng.entries()) {
        const ing = ingredients.find((i) => i.id === ingId);
        if (!ing) throw new NotFoundException(`Ingrediente de receta no encontrado: ${ingId}`);
        const avail = getIngredientAvailableBaseQty(ing);
        if (tracksStock(ing) && avail < reqQty) {
          throw new ConflictException(
            `Sin existencias suficientes para la última porción de ${ing.name}: disponible ${avail} ${ing.baseUnit}, requerido ${reqQty} ${ing.baseUnit}.`,
          );
        }
      }
    }

    if (input.action === 'cancel_after_prep') {
      if (
        input.cancelDisposition !== 'recuperacion' &&
        input.cancelDisposition !== 'merma'
      ) {
        throw new BadRequestException(
          'Cancelar después de iniciar preparación exige clasificar explícitamente como «recuperacion» o «merma».',
        );
      }
    }

    const affected: Array<{
      ingredientId: string;
      name: string;
      onHandBaseQty: number;
      reservedBaseQty: number;
      availableBaseQty: number;
      lowStockAlert: boolean;
    }> = [];

    for (const [ingId, reqQty] of requiredByIng.entries()) {
      const ing = ingredients.find((i) => i.id === ingId);
      if (!ing || !tracksStock(ing)) continue;

      if (input.action === 'confirm_reserve') {
        if (requiresPreparation) {
          ing.reservedBaseQty += reqQty;
          this.pushMovement(organizationId, branchId, {
            ingredientId: ing.id,
            ingredientName: ing.name,
            type: 'reserva',
            deltaOnHandBase: 0,
            deltaReservedBase: reqQty,
            unitCostPerMajorCents: ing.avgCostPerMajorUnitCents,
            reference: input.orderFolio,
            reason: `Reserva al confirmar ${input.orderFolio}`,
            createdBy: actor.fullName,
          });
        }
      } else if (input.action === 'start_preparation_consume') {
        if (requiresPreparation) {
          const release = Math.min(ing.reservedBaseQty, reqQty);
          ing.reservedBaseQty -= release;
          ing.onHandBaseQty -= reqQty;
          this.pushMovement(organizationId, branchId, {
            ingredientId: ing.id,
            ingredientName: ing.name,
            type: 'consumo_preparacion',
            deltaOnHandBase: -reqQty,
            deltaReservedBase: -release,
            unitCostPerMajorCents: ing.avgCostPerMajorUnitCents,
            reference: input.orderFolio,
            reason: `Consumo al iniciar preparación de ${input.orderFolio}`,
            createdBy: actor.fullName,
          });
        }
      } else if (input.action === 'deliver_consume') {
        // Para artículos SIN preparación (ej. refresco embotellado), consume al entregar
        if (!requiresPreparation) {
          ing.onHandBaseQty -= reqQty;
          this.pushMovement(organizationId, branchId, {
            ingredientId: ing.id,
            ingredientName: ing.name,
            type: 'consumo_entrega',
            deltaOnHandBase: -reqQty,
            deltaReservedBase: 0,
            unitCostPerMajorCents: ing.avgCostPerMajorUnitCents,
            reference: input.orderFolio,
            reason: `Consumo al entregar (sin preparación) ${input.orderFolio}`,
            createdBy: actor.fullName,
          });
        }
      } else if (input.action === 'cancel_before_prep') {
        const release = Math.min(ing.reservedBaseQty, reqQty);
        ing.reservedBaseQty -= release;
        this.pushMovement(organizationId, branchId, {
          ingredientId: ing.id,
          ingredientName: ing.name,
          type: 'liberacion_reserva',
          deltaOnHandBase: 0,
          deltaReservedBase: -release,
          unitCostPerMajorCents: ing.avgCostPerMajorUnitCents,
          reference: input.orderFolio,
          reason: input.reason?.trim() || `Cancelación antes de preparar ${input.orderFolio}`,
          createdBy: actor.fullName,
        });
      } else if (input.action === 'cancel_after_prep') {
        if (input.cancelDisposition === 'recuperacion') {
          ing.onHandBaseQty += reqQty;
          this.pushMovement(organizationId, branchId, {
            ingredientId: ing.id,
            ingredientName: ing.name,
            type: 'recuperacion_cancelacion',
            deltaOnHandBase: reqQty,
            deltaReservedBase: 0,
            unitCostPerMajorCents: ing.avgCostPerMajorUnitCents,
            reference: input.orderFolio,
            reason: input.reason?.trim() || `Recuperación tras cancelación ${input.orderFolio}`,
            createdBy: actor.fullName,
          });
        } else {
          // Merma: el saldo físico NO se incrementa (sigue descontado)
          this.pushMovement(organizationId, branchId, {
            ingredientId: ing.id,
            ingredientName: ing.name,
            type: 'merma_cancelacion',
            deltaOnHandBase: 0,
            deltaReservedBase: 0,
            wastedBaseQty: reqQty,
            unitCostPerMajorCents: ing.avgCostPerMajorUnitCents,
            reference: input.orderFolio,
            reason:
              input.reason?.trim() ||
              `Merma por cancelación tras preparación (${reqQty} ${ing.baseUnit}) en ${input.orderFolio}`,
            createdBy: actor.fullName,
          });
        }
      }

      ing.updatedAt = new Date().toISOString();
      const avail = getIngredientAvailableBaseQty(ing);
      affected.push({
        ingredientId: ing.id,
        name: ing.name,
        onHandBaseQty: ing.onHandBaseQty,
        reservedBaseQty: ing.reservedBaseQty,
        availableBaseQty: avail,
        lowStockAlert: avail <= ing.minStockBaseQty,
      });
    }

    db.processedInventoryEventKeys[compositeEventKey] = {
      at: new Date().toISOString(),
      action: input.action,
    };
    this.store.persistAndAudit();

    return { duplicateIgnored: false, affectedIngredients: affected };
  }
}
