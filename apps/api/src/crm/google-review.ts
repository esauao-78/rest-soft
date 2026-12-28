import type { PersistedTenantDatabase } from '../store/seed-data';

/** Enlace para dejar reseña en Google, o vacío si la sucursal no lo ha guardado */
export function googleReviewUrl(
  db: Pick<PersistedTenantDatabase, 'googleReviewByBranch'>,
  organizationId: string,
  branchId: string,
): string {
  const saved = db.googleReviewByBranch?.[branchId];
  return saved?.organizationId === organizationId ? saved.url : '';
}
