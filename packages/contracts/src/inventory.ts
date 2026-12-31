export type InventoryBaseUnit = 'g' | 'ml' | 'pza';

export type InventoryInputUnit = 'kg' | 'g' | 'L' | 'ml' | 'pza';

export const INVENTORY_UNIT_LABELS: Record<InventoryInputUnit, string> = {
  kg: 'Kilogramos (kg)',
  g: 'Gramos (g)',
  L: 'Litros (L)',
  ml: 'Mililitros (ml)',
  pza: 'Piezas (pza)',
};

/**
 * Convierte cualquier unidad de entrada (kg/g, L/ml, pza) a su unidad base (g, ml, pza),
 * conservando fracciones exactas (ej. 0.5 pza de alga nori).
 */
export function convertToBaseUnit(
  quantity: number,
  unit: InventoryInputUnit,
): { baseQty: number; baseUnit: InventoryBaseUnit } {
  const clean = Math.max(0, Number(quantity) || 0);
  const round4 = (n: number) => Math.round(n * 10000) / 10000;
  if (unit === 'kg') return { baseQty: round4(clean * 1000), baseUnit: 'g' };
  if (unit === 'g') return { baseQty: round4(clean), baseUnit: 'g' };
  if (unit === 'L') return { baseQty: round4(clean * 1000), baseUnit: 'ml' };
  if (unit === 'ml') return { baseQty: round4(clean), baseUnit: 'ml' };
  return { baseQty: round4(clean), baseUnit: 'pza' };
}

export function formatBaseQuantity(baseQty: number, baseUnit: InventoryBaseUnit): string {
  if (baseUnit === 'g') {
    if (Math.abs(baseQty) >= 1000) {
      const kg = (baseQty / 1000).toFixed(baseQty % 1000 === 0 ? 0 : 2);
      return `${kg} kg (${baseQty.toLocaleString('es-MX')} g)`;
    }
    return `${baseQty.toLocaleString('es-MX')} g`;
  }
  if (baseUnit === 'ml') {
    if (Math.abs(baseQty) >= 1000) {
      const l = (baseQty / 1000).toFixed(baseQty % 1000 === 0 ? 0 : 2);
      return `${l} L (${baseQty.toLocaleString('es-MX')} ml)`;
    }
    return `${baseQty.toLocaleString('es-MX')} ml`;
  }
  return `${baseQty.toLocaleString('es-MX')} pza`;
}

export interface InventoryIngredient {
  id: string;
  organizationId: string;
  branchId: string;
  sku: string;
  name: string;
  /** Categoría de insumo (ej. Proteína, Vegetales, Abarrotes, Salsas) */
  category?: string;
  baseUnit: InventoryBaseUnit;
  /** Existencia física actual en unidad base (g, ml o pza) */
  onHandBaseQty: number;
  /** Cantidad reservada por pedidos confirmados aún no preparados */
  reservedBaseQty: number;
  /** Stock mínimo para alertas en unidad base */
  minStockBaseQty: number;
  /** Porcentaje de merma esperada por limpieza/cáscara (0-95) */
  wastePercent?: number;
  /** Costo promedio ponderado en centavos MXN por unidad mayor (1 kg, 1 L o 1 pza) */
  avgCostPerMajorUnitCents: number;
  /** Existencia propia de un producto que se vende por pieza (refrescos, postres comprados) */
  productId?: string;
  /** Sin valor = sí. false: solo cuenta para el costo; no se descuenta, no avisa y no frena ventas */
  trackStock?: boolean;
  updatedAt: string;
}

export const tracksStock = (ing: Pick<InventoryIngredient, 'trackStock'>): boolean =>
  ing.trackStock !== false;

export type StockLevel = 'sin_control' | 'agotado' | 'bajo' | 'suficiente';

export const STOCK_LEVEL_LABELS: Record<StockLevel, string> = {
  agotado: 'Agotado',
  bajo: 'Stock bajo',
  suficiente: 'Suficiente',
  sin_control: 'Sin control',
};

export function stockLevelOf(ing: InventoryIngredient): StockLevel {
  if (!tracksStock(ing)) return 'sin_control';
  const available = getIngredientAvailableBaseQty(ing);
  if (available <= 0) return 'agotado';
  return available <= ing.minStockBaseQty ? 'bajo' : 'suficiente';
}

export interface StockCountLine {
  ingredientId: string;
  name: string;
  category: string;
  baseUnit: InventoryBaseUnit;
  /** Unidad en que se capturó */
  unit: InventoryInputUnit;
  /** Existencia del sistema en el momento de contar este renglón */
  stockBase: number;
  /** null = todavía no se cuenta */
  countedBase: number | null;
  /** Al terminar, corrige la existencia con lo contado */
  update: boolean;
  /** Lo que se sumó o restó a la existencia al terminar */
  appliedBase?: number;
}

export interface StockCountRecord {
  id: string;
  organizationId: string;
  branchId: string;
  status: 'en_curso' | 'terminado';
  createdBy: string;
  createdAt: string;
  finishedAt: string | null;
  lines: StockCountLine[];
}

export interface SaveStockCountLine {
  ingredientId: string;
  /** null = borrar lo contado */
  counted?: number | null;
  unit?: InventoryInputUnit;
  update?: boolean;
}

export function getIngredientAvailableBaseQty(ing: InventoryIngredient): number {
  return ing.onHandBaseQty - ing.reservedBaseQty;
}

export function computeIngredientLineCostCents(
  ing: InventoryIngredient,
  baseQty: number,
): number {
  const divisor = ing.baseUnit === 'pza' ? 1 : 1000;
  return Math.round((ing.avgCostPerMajorUnitCents * baseQty) / divisor);
}

export interface RecipeLine {
  kind: 'ingredient' | 'subrecipe';
  refId: string;
  /** Cantidad requerida en unidad base (g, ml o pza) */
  quantityBase: number;
}

export interface SubRecipe {
  id: string;
  organizationId: string;
  name: string;
  yieldBaseQty: number;
  yieldUnit: InventoryBaseUnit;
  /** Porcentaje de rendimiento (ej. 90 = 10% merma de limpieza/cocción) */
  yieldPercent: number;
  lines: RecipeLine[];
  /** Ficha técnica imprimible */
  sheet?: TechnicalSheet;
  updatedAt: string;
}

/** Cómo se prepara y se sirve un producto */
export interface TechnicalSheet {
  prepMinutes: number | null;
  cookMinutes: number | null;
  steps: string[];
  presentation: string;
  /** Multiplicadores de la receta que se muestran como columnas (siempre incluye 1) */
  columns: number[];
  portion: string;
  equipment: string;
  storage: string;
  allergens: string;
  notes: string;
}

export interface ProductRecipe {
  productId: string;
  organizationId: string;
  /** Nombre legible de la receta (útil cuando se crea antes del producto en catálogo) */
  recipeName?: string;
  /** true = reserva al confirmar y consume al iniciar preparación; false = consume al entregar */
  requiresPreparation: boolean;
  yieldPercent: number;
  lines: RecipeLine[];
  computedCostCents: number;
  sheet?: TechnicalSheet;
  updatedAt: string;
}

/** Receta ligada al producto; las guardadas antes que el producto se ligan por nombre */
export function recipeOfProduct(
  recipes: readonly ProductRecipe[],
  product: { id: string; name: string },
): ProductRecipe | null {
  const name = product.name.trim().toLowerCase();
  return (
    recipes.find((r) => r.productId === product.id) ??
    recipes.find(
      (r) => r.productId.startsWith('recipe-') && r.recipeName?.trim().toLowerCase() === name,
    ) ??
    null
  );
}

export interface SupplierRecord {
  id: string;
  organizationId: string;
  name: string;
  /** Categoría del proveedor (ej. Mariscos, Abarrotes, Bebidas, Empaques) */
  category?: string;
  rfc: string;
  phone: string;
  email: string;
  address?: string;
  /** Saldo por pagar al proveedor en centavos MXN enteros */
  balanceCents: number;
  active: boolean;
  updatedAt: string;
}

export type SupplierEntryKind = 'compra' | 'devolucion' | 'cargo' | 'gasto' | 'pago';

export const SUPPLIER_ENTRY_LABELS: Record<SupplierEntryKind, string> = {
  compra: 'Compra',
  devolucion: 'Devolución',
  cargo: 'Cargo',
  gasto: 'Gasto',
  pago: 'Pago',
};

/** Movimiento de la cuenta corriente de un proveedor */
export interface SupplierEntry {
  id: string;
  supplierId: string;
  branchId: string;
  branchName: string;
  date: string;
  createdAt: string;
  kind: SupplierEntryKind;
  description: string;
  reference: string;
  /** Positivo = aumenta lo que se le debe; negativo = lo reduce */
  amountCents: number;
  /** Lo que se debía después de este movimiento */
  balanceCents: number;
  /** Se puede deshacer desde la cuenta corriente (pagos y cargos sin pagos) */
  removable: boolean;
}

export interface SupplierAccount extends SupplierRecord {
  /** Parte del saldo que se puede pagar desde la cuenta corriente */
  payableCents: number;
  /** Gastos por pagar capturados en Gastos */
  pendingExpensesCents: number;
  overdueCents: number;
}

export interface SuppliersResponse {
  today: string;
  suppliers: SupplierAccount[];
  entries: SupplierEntry[];
}

export interface PurchaseLineItem {
  ingredientId: string;
  ingredientName: string;
  quantityInput: number;
  unit: InventoryInputUnit;
  quantityBase: number;
  /** Costo por unidad mayor (kg, L o pza) en centavos MXN */
  unitCostPerMajorCents: number;
  lineTotalCents: number;
}

export interface PurchaseRecord {
  id: string;
  organizationId: string;
  branchId: string;
  type: 'compra' | 'devolucion';
  supplierId: string;
  supplierName: string;
  invoiceRef: string;
  items: PurchaseLineItem[];
  /** Con IVA, si se capturó */
  totalCents: number;
  /** IVA de la factura, ya incluido en `totalCents`; los renglones van sin IVA */
  taxCents?: number;
  /** Folio fiscal de la factura del proveedor */
  cfdiUuid?: string | null;
  paidCents: number;
  createdBy: string;
  createdAt: string;
}

export interface InventoryTransferRecord {
  id: string;
  organizationId: string;
  fromBranchId: string;
  fromBranchName: string;
  toBranchId: string;
  toBranchName: string;
  ingredientId: string;
  ingredientName: string;
  quantityBase: number;
  baseUnit: InventoryBaseUnit;
  reason: string;
  createdBy: string;
  createdAt: string;
}

export type InventoryMovementType =
  | 'compra'
  | 'devolucion_proveedor'
  | 'reserva'
  | 'liberacion_reserva'
  | 'consumo_preparacion'
  | 'consumo_entrega'
  | 'venta'
  | 'recuperacion_cancelacion'
  | 'merma_cancelacion'
  | 'merma_manual'
  | 'conteo_ajuste'
  | 'traspaso_salida'
  | 'traspaso_entrada';

export const INVENTORY_MOVEMENT_LABELS: Record<InventoryMovementType, string> = {
  compra: 'Compra',
  devolucion_proveedor: 'Devolución a proveedor',
  reserva: 'Reserva por pedido',
  liberacion_reserva: 'Liberación de reserva',
  consumo_preparacion: 'Consumo al preparar',
  consumo_entrega: 'Consumo al entregar',
  venta: 'Venta',
  recuperacion_cancelacion: 'Recuperación tras cancelación',
  merma_cancelacion: 'Merma tras cancelación',
  merma_manual: 'Merma registrada',
  conteo_ajuste: 'Ajuste por conteo físico',
  traspaso_salida: 'Traspaso salida',
  traspaso_entrada: 'Traspaso entrada',
};

export interface InventoryMovement {
  id: string;
  organizationId: string;
  branchId: string;
  ingredientId: string;
  ingredientName: string;
  type: InventoryMovementType;
  deltaOnHandBase: number;
  deltaReservedBase: number;
  /** Lo que se tiró al cancelar; ya se había descontado al mandarlo a cocina */
  wastedBaseQty?: number;
  unitCostPerMajorCents: number;
  reference: string;
  reason: string;
  createdBy: string;
  createdAt: string;
}

export type OrderInventoryEventAction =
  | 'confirm_reserve'
  | 'start_preparation_consume'
  | 'deliver_consume'
  | 'cancel_before_prep'
  | 'cancel_after_prep';
