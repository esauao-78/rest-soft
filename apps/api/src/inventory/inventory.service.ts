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
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';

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
}

export interface SaveSubRecipeInput {
  id?: string;
  name: string;
  yieldBaseQty: number;
  yieldUnit: InventoryBaseUnit;
  yieldPercent?: number;
  lines: RecipeLine[];
}

export interface SaveProductRecipeInput {
  recipeName?: string;
  requiresPreparation: boolean;
  yieldPercent?: number;
  lines: RecipeLine[];
}

export interface CreateSupplierInput {
  name: string;
  category?: string;
  rfc?: string;
  phone?: string;
  email?: string;
}

export interface RecordPurchaseInput {
  type: 'compra' | 'devolucion';
  supplierId: string;
  invoiceRef: string;
  paymentMode?: 'contado' | 'credito';
  dueDate?: string;
  paidCents?: number;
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

  private pushMovement(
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

  /**
   * Expande líneas de receta (incluyendo subrecetas anidadas) a cantidades base de ingredientes,
   * ajustando por rendimiento (yieldPercent). Detecta ciclos de forma determinista.
   */
  private expandRecipeLinesToIngredients(
    organizationId: string,
    lines: readonly RecipeLine[],
    yieldPercent: number,
    visitedSubRecipes = new Set<string>(),
  ): Map<string, number> {
    const db = this.store.getRawDatabase();
    const subRecipes = db.subRecipesByOrg[organizationId] ?? [];
    const safeYield = Math.min(100, Math.max(1, yieldPercent || 100));
    const yieldFactor = 100 / safeYield;
    const totals = new Map<string, number>();

    for (const line of lines) {
      const qty = Math.max(0, Math.round(line.quantityBase * yieldFactor));
      if (qty <= 0) continue;

      if (line.kind === 'ingredient') {
        totals.set(line.refId, (totals.get(line.refId) ?? 0) + qty);
      } else {
        if (visitedSubRecipes.has(line.refId)) {
          throw new BadRequestException(
            'Ciclo detectado en subrecetas: una subreceta no puede referenciarse a sí misma.',
          );
        }
        const sub = subRecipes.find((s) => s.id === line.refId);
        if (!sub) {
          throw new BadRequestException(`Subreceta no encontrada: ${line.refId}`);
        }
        const nextVisited = new Set(visitedSubRecipes);
        nextVisited.add(sub.id);
        const ratio = qty / Math.max(1, sub.yieldBaseQty);
        const subMap = this.expandRecipeLinesToIngredients(
          organizationId,
          sub.lines,
          sub.yieldPercent,
          nextVisited,
        );
        for (const [ingId, subQty] of subMap.entries()) {
          totals.set(ingId, (totals.get(ingId) ?? 0) + Math.round(subQty * ratio));
        }
      }
    }
    return totals;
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
    if (prod && prod.costMode === 'auto_recipe') {
      prod.costCents = costCents;
      prod.updatedAt = new Date().toISOString();
    }
    return costCents;
  }

  getBranchInventoryState(organizationId: string, branchId: string) {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada en tu empresa.');

    const db = this.store.getRawDatabase();
    const ingredients = (db.ingredientsByBranch[branchId] ?? []).filter(
      (i) => i.organizationId === organizationId,
    );
    const lowStockAlerts = ingredients
      .filter((i) => getIngredientAvailableBaseQty(i) <= i.minStockBaseQty)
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

    const saved: InventoryIngredient = {
      id: existing?.id ?? `ing-${Date.now().toString(36)}`,
      organizationId,
      branchId,
      sku: (input.sku ?? '').trim() || `ING-${(list.length + 1).toString().padStart(3, '0')}`,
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

    const candidate: SubRecipe = {
      id,
      organizationId,
      name,
      yieldBaseQty: Math.max(1, Math.round(Number(input.yieldBaseQty) || 1)),
      yieldUnit: input.yieldUnit,
      yieldPercent,
      lines: input.lines,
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

    const recipe: ProductRecipe = {
      productId: resolvedProductId,
      organizationId,
      recipeName: cleanRecipeName,
      requiresPreparation: Boolean(input.requiresPreparation),
      yieldPercent: Math.min(100, Math.max(1, Math.round(input.yieldPercent ?? 100))),
      lines: input.lines ?? [],
      computedCostCents: 0,
      updatedAt: new Date().toISOString(),
    };

    this.recomputeProductRecipeCost(organizationId, branchId, recipe);

    if (product) {
      product.costCents = recipe.computedCostCents;
      product.updatedAt = new Date().toISOString();
    }

    const list = db.productRecipesByOrg[organizationId] ?? [];
    const exists = list.some((r) => r.productId === resolvedProductId);
    db.productRecipesByOrg[organizationId] = exists
      ? list.map((r) => (r.productId === resolvedProductId ? recipe : r))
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
    db.ingredientsByBranch[branchId] = list.filter((i) => i.id !== ingredientId);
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
      balanceCents: 0,
      active: true,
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
    if (purchase.type === 'compra' && purchase.paidCents > 0) {
      const movs = db.bankMovementsByOrg[organizationId] ?? [];
      const movIdx = movs.findIndex(
        (m) =>
          m.branchId === branchId &&
          m.reference === purchase.invoiceRef &&
          m.amountCents === -purchase.paidCents &&
          m.description.includes(purchase.supplierName),
      );
      if (movIdx !== -1) {
        const mov = movs[movIdx]!;
        const bank = (db.bankAccountsByOrg[organizationId] ?? []).find(
          (b) => b.id === mov.bankAccountId,
        );
        if (bank) {
          bank.balanceCents += purchase.paidCents;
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

    const deltaBase = baseQty - ing.onHandBaseQty;
    ing.onHandBaseQty = baseQty;
    ing.updatedAt = new Date().toISOString();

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

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'inventory.stock_count',
      targetType: 'inventory_ingredient',
      targetId: ing.id,
      reason: `Conteo físico de ${ing.name}: ajuste ${deltaBase >= 0 ? '+' : ''}${deltaBase} ${ing.baseUnit}`,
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
        if (avail < reqQty) {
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
      if (!ing) continue;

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
