import {
  convertToBaseUnit,
  computeIngredientLineCostCents,
  type InventoryBaseUnit,
  type InventoryIngredient,
  type InventoryInputUnit,
} from '@mesa-norte/contracts';

/** Unidades en que se puede capturar algo que se mide en g, ml o pza */
export const UNITS_OF: Record<InventoryBaseUnit, readonly InventoryInputUnit[]> = {
  g: ['kg', 'g'],
  ml: ['L', 'ml'],
  pza: ['pza'],
};

export const bigUnit = (base: InventoryBaseUnit): InventoryInputUnit => UNITS_OF[base][0]!;

export const inUnit = (baseQty: number, unit: InventoryInputUnit): number =>
  Math.round((baseQty / convertToBaseUnit(1, unit).baseQty) * 10_000) / 10_000;

/** Cantidad escrita a mano: «1,250.5», «0.75» o «0,75». null si no es un número positivo */
export function parseQuantity(raw: string): number | null {
  const clean = raw.trim().replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.');
  return /^(\d+\.?\d*|\.\d+)$/.test(clean) ? Number(clean) : null;
}

export const stockValueCents = (ing: InventoryIngredient, baseQty = ing.onHandBaseQty): number =>
  computeIngredientLineCostCents(ing, baseQty);

/** Costo por kg, L o pieza a partir de lo que se pagó y de lo que se desperdicia al limpiar */
export function costPerMajorCents(
  priceCents: number,
  quantity: number,
  unit: InventoryInputUnit,
  wastePercent: number,
): number {
  const { baseQty, baseUnit } = convertToBaseUnit(quantity, unit);
  const usable = baseQty * (1 - Math.min(95, Math.max(0, wastePercent)) / 100);
  return usable > 0 ? Math.round((priceCents * (baseUnit === 'pza' ? 1 : 1000)) / usable) : 0;
}

export const momentLabel = (iso: string) =>
  new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
