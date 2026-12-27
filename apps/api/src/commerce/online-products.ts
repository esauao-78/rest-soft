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
