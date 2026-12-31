import { BadRequestException } from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  getIngredientAvailableBaseQty,
  isOrderSettled,
  recipeOfProduct,
  tracksStock,
  type CatalogProduct,
  type InventoryIngredient,
  type InventoryMovement,
  type OrderLineItem,
  type PersistedOrder,
  type RecipeLine,
  type SubRecipe,
} from '@mesa-norte/contracts';
import type { PersistedTenantDatabase } from '../store/seed-data';

const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/**
 * Expande líneas de receta (incluyendo subrecetas anidadas) a cantidades base de insumos,
 * ajustando por rendimiento. Detecta ciclos.
 */
export function expandRecipeLines(
  subRecipes: readonly SubRecipe[],
  lines: readonly RecipeLine[],
  yieldPercent: number,
  visited: ReadonlySet<string> = new Set(),
): Map<string, number> {
  const yieldFactor = 100 / Math.min(100, Math.max(1, yieldPercent || 100));
  const totals = new Map<string, number>();
  const add = (id: string, qty: number) => totals.set(id, round4((totals.get(id) ?? 0) + qty));
  for (const line of lines) {
    const qty = Math.max(0, round4(line.quantityBase * yieldFactor));
    if (qty <= 0) continue;
    if (line.kind === 'ingredient') {
      add(line.refId, qty);
      continue;
    }
    if (visited.has(line.refId)) {
      throw new BadRequestException(
        'Ciclo detectado en subrecetas: una subreceta no puede referenciarse a sí misma.',
      );
    }
    const sub = subRecipes.find((s) => s.id === line.refId);
    if (!sub) throw new BadRequestException(`Subreceta no encontrada: ${line.refId}`);
    const nested = expandRecipeLines(
      subRecipes,
      sub.lines,
      sub.yieldPercent,
      new Set([...visited, sub.id]),
    );
    for (const [id, subQty] of nested) add(id, (subQty * qty) / Math.max(1, sub.yieldBaseQty));
  }
  return totals;
}

/** Las recetas son de la empresa y los insumos de cada sucursal: entre sucursales se ligan por SKU */
function ingredientInBranch(
  db: PersistedTenantDatabase,
  organizationId: string,
  branchId: string,
  ingredientId: string,
): InventoryIngredient | null {
  const own = db.ingredientsByBranch[branchId] ?? [];
  const direct = own.find((i) => i.id === ingredientId);
  if (direct) return direct;
  const original = db.branches
    .filter((b) => b.organizationId === organizationId)
    .flatMap((b) => db.ingredientsByBranch[b.id] ?? [])
    .find((i) => i.id === ingredientId);
  return (original && own.find((i) => i.sku === original.sku)) ?? null;
}

/**
 * Lo que ocupa una pieza del producto; null si no se controla su stock en esta sucursal.
 * Un combo ocupa lo de cada uno de sus productos; con `blocking` solo cuentan los que no se
 * pueden vender sin stock.
 */
function stockOfProduct(
  db: PersistedTenantDatabase,
  organizationId: string,
  branchId: string,
  product: CatalogProduct | undefined,
  blocking = false,
): Map<InventoryIngredient, number> | null {
  if (!product) return null;
  if (!product.isCombo || !product.comboLines?.length) {
    return blocking && product.sellWithoutStock
      ? null
      : stockOfPiece(db, organizationId, branchId, product);
  }
  const needs = new Map<InventoryIngredient, number>();
  for (const line of product.comboLines) {
    const part = (db.productsByOrg[organizationId] ?? []).find((p) => p.id === line.productId);
    if (!part || (blocking && part.sellWithoutStock)) continue;
    for (const [ingredient, qty] of stockOfPiece(db, organizationId, branchId, part) ?? []) {
      needs.set(ingredient, round4((needs.get(ingredient) ?? 0) + qty * line.quantity));
    }
  }
  return needs.size > 0 ? needs : null;
}

function stockOfPiece(
  db: PersistedTenantDatabase,
  organizationId: string,
  branchId: string,
  product: CatalogProduct,
): Map<InventoryIngredient, number> | null {
  if (!product.trackStock) return null;
  const recipe = recipeOfProduct(db.productRecipesByOrg[organizationId] ?? [], product);
  if (!recipe) return null;
  let expanded: Map<string, number>;
  try {
    expanded = expandRecipeLines(
      db.subRecipesByOrg[organizationId] ?? [],
      recipe.lines,
      recipe.yieldPercent,
    );
  } catch {
    // Una receta incompleta no puede detener la venta
    return null;
  }
  const needs = new Map<InventoryIngredient, number>();
  for (const [id, qty] of expanded) {
    const ingredient = ingredientInBranch(db, organizationId, branchId, id);
    if (ingredient && tracksStock(ingredient)) needs.set(ingredient, (needs.get(ingredient) ?? 0) + qty);
  }
  return needs.size > 0 ? needs : null;
}

const productsOf = (db: PersistedTenantDatabase, organizationId: string) =>
  new Map((db.productsByOrg[organizationId] ?? []).map((p) => [p.id, p]));

/** Rechaza lo que no alcanza en productos que no se pueden vender sin stock */
export function assertStock(
  db: PersistedTenantDatabase,
  organizationId: string,
  branchId: string,
  lines: ReadonlyArray<Pick<OrderLineItem, 'productId' | 'quantity' | 'stockUsed'>>,
): void {
  const products = productsOf(db, organizationId);
  const requested = new Map<InventoryIngredient, number>();
  for (const line of lines) {
    if (line.stockUsed) continue;
    const product = products.get(line.productId);
    if (!product) continue;
    const perPiece = stockOfProduct(db, organizationId, branchId, product, true);
    if (!perPiece) continue;
    for (const [ingredient, qty] of perPiece) {
      const total = (requested.get(ingredient) ?? 0) + qty * line.quantity;
      requested.set(ingredient, total);
      const available = Math.max(0, getIngredientAvailableBaseQty(ingredient));
      if (round4(total) > available) {
        const pieces = Math.max(0, Math.floor(round4(available / qty)));
        throw new BadRequestException(
          pieces > 0
            ? `Solo alcanza para ${pieces} de «${product.name}».`
            : `Ya no hay stock de «${product.name}».`,
        );
      }
    }
  }
}

/** Productos que ya no se pueden vender por falta de stock */
export function soldOutProductIds(
  db: PersistedTenantDatabase,
  organizationId: string,
  branchId: string,
): Set<string> {
  const soldOut = new Set<string>();
  for (const product of db.productsByOrg[organizationId] ?? []) {
    const needs = stockOfProduct(db, organizationId, branchId, product, true);
    if (needs && [...needs].some(([i, qty]) => getIngredientAvailableBaseQty(i) < qty)) {
      soldOut.add(product.id);
    }
  }
  return soldOut;
}

function move(
  db: PersistedTenantDatabase,
  order: PersistedOrder,
  ingredient: InventoryIngredient,
  type: InventoryMovement['type'],
  delta: number,
  reason: string,
  createdBy: string,
  wastedBaseQty?: number,
) {
  const now = new Date().toISOString();
  ingredient.onHandBaseQty = round4(ingredient.onHandBaseQty + delta);
  ingredient.updatedAt = now;
  db.inventoryMovementsByBranch[order.branchId] = [
    {
      id: `imov-${crypto.randomUUID()}`,
      organizationId: order.organizationId,
      branchId: order.branchId,
      ingredientId: ingredient.id,
      ingredientName: ingredient.name,
      type,
      deltaOnHandBase: delta,
      deltaReservedBase: 0,
      ...(wastedBaseQty ? { wastedBaseQty } : {}),
      unitCostPerMajorCents: ingredient.avgCostPerMajorUnitCents,
      reference: order.folio,
      reason,
      createdBy,
      createdAt: now,
    },
    ...(db.inventoryMovementsByBranch[order.branchId] ?? []),
  ];
}

/** Descuenta una sola vez lo que ya se mandó a cocina o se cobró */
export function consumeOrderStock(
  db: PersistedTenantDatabase,
  order: PersistedOrder,
  createdBy: string,
): void {
  const settled = isOrderSettled(order);
  const products = productsOf(db, order.organizationId);
  for (const line of order.items) {
    if (line.stockUsed || line.elaborationStatus === 'cancelado') continue;
    if (line.isDraft && !settled) continue;
    const needs = stockOfProduct(
      db,
      order.organizationId,
      order.branchId,
      products.get(line.productId),
    );
    if (!needs) continue;
    line.stockUsed = {};
    for (const [ingredient, perPiece] of needs) {
      const qty = round4(perPiece * line.quantity);
      line.stockUsed[ingredient.id] = qty;
      move(db, order, ingredient, 'venta', -qty, `${line.quantity} × ${line.name}`, createdBy);
    }
  }
}

/** Al cancelar, regresa los insumos solo si cocina todavía no empezaba el platillo */
export function releaseLineStock(
  db: PersistedTenantDatabase,
  order: PersistedOrder,
  line: OrderLineItem,
  createdBy: string,
): void {
  if (!line.stockUsed) return;
  const started = (db.kdsTicketsByBranch[order.branchId] ?? []).some(
    (t) =>
      t.orderId === order.id &&
      ['en_preparacion', 'listo', 'entregado'].includes(t.status) &&
      t.items.some((i) => i.lineItemId === line.id),
  );
  const ingredients = db.ingredientsByBranch[order.branchId] ?? [];
  for (const [id, qty] of Object.entries(line.stockUsed)) {
    const ingredient = ingredients.find((i) => i.id === id);
    if (!ingredient) continue;
    move(
      db,
      order,
      ingredient,
      started ? 'merma_cancelacion' : 'recuperacion_cancelacion',
      started ? 0 : qty,
      `Cancelado: ${line.quantity} × ${line.name}`,
      createdBy,
      started ? qty : undefined,
    );
  }
  delete line.stockUsed;
}
