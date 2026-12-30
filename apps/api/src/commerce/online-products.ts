import {
  isSoldAlone,
  isSoldOnline,
  type CatalogProduct,
  type StoreCatalogStatus,
} from '@mesa-norte/contracts';
import { soldOutProductIds } from '../inventory/order-stock';
import type { PersistedTenantDatabase } from '../store/seed-data';

/** Lo que ve el cliente: sin costo ni proveedor */
const publicProduct = (product: CatalogProduct): CatalogProduct => ({
  ...product,
  costCents: null,
  supplierId: null,
});

/** Productos que se pueden pedir fuera del restaurante ahora mismo */
export function onlineProducts(
  db: PersistedTenantDatabase,
  organizationId: string,
  branchId: string,
): CatalogProduct[] {
  const categories = db.categoriesByOrg[organizationId] ?? [];
  const soldOut = soldOutProductIds(db, organizationId, branchId);
  return (db.productsByOrg[organizationId] ?? [])
    .filter((p) => isSoldOnline(p, categories) && !soldOut.has(p.id))
    .map(publicProduct);
}

export function storeCatalogStatus(
  db: PersistedTenantDatabase,
  organizationId: string,
  branchId: string,
): StoreCatalogStatus {
  const categories = db.categoriesByOrg[organizationId] ?? [];
  const soldOut = soldOutProductIds(db, organizationId, branchId);
  const status: StoreCatalogStatus = { online: 0, soldOut: 0, inactive: 0, hidden: 0 };
  for (const product of db.productsByOrg[organizationId] ?? []) {
    if (!isSoldAlone(product)) status.inactive += 1;
    else if (!isSoldOnline(product, categories)) status.hidden += 1;
    else if (soldOut.has(product.id)) status.soldOut += 1;
    else status.online += 1;
  }
  return status;
}

/** Menú para quien está en una mesa del restaurante */
export function tableMenuProducts(
  db: PersistedTenantDatabase,
  organizationId: string,
  branchId: string,
): CatalogProduct[] {
  const soldOut = soldOutProductIds(db, organizationId, branchId);
  return (db.productsByOrg[organizationId] ?? [])
    .filter((p) => isSoldAlone(p) && !soldOut.has(p.id))
    .map(publicProduct);
}

const POPULAR_DAYS = 30;
const POPULAR_MAX = 6;
/** Con menos ventas, la lista no dice nada */
const POPULAR_MIN_UNITS = 3;
const POPULAR_MIN_PRODUCTS = 3;

/** Lo más vendido del último mes que se puede pedir ahora; vacío si aún hay pocas ventas */
export function popularProductIds(
  db: PersistedTenantDatabase,
  branchId: string,
  products: readonly CatalogProduct[],
  now = Date.now(),
): string[] {
  const online = new Set(products.map((p) => p.id));
  const units = new Map<string, number>();
  for (const order of db.ordersByBranch[branchId] ?? []) {
    if (order.elaborationStatus === 'cancelado' || order.elaborationStatus === 'borrador') continue;
    if (now - Date.parse(order.createdAt) > POPULAR_DAYS * 86_400_000) continue;
    for (const item of order.items) {
      if (item.elaborationStatus === 'cancelado' || !online.has(item.productId)) continue;
      units.set(item.productId, (units.get(item.productId) ?? 0) + item.quantity);
    }
  }
  const top = [...units]
    .filter(([, sold]) => sold >= POPULAR_MIN_UNITS)
    .sort((a, b) => b[1] - a[1])
    .slice(0, POPULAR_MAX);
  return top.length >= POPULAR_MIN_PRODUCTS ? top.map(([id]) => id) : [];
}
