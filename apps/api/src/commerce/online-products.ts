import { isSoldAlone, isSoldOnline, type CatalogProduct } from '@mesa-norte/contracts';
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
