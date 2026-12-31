import { apiFetch } from './api-client';

/** Nombre público de un restaurante; null si no existe o el servidor no responde a tiempo */
export const storeName = (slug: string): Promise<string | null> =>
  apiFetch<{ config: { brandTitle: string } }>(`/public/storefront/${encodeURIComponent(slug)}`, {
    signal: AbortSignal.timeout(4000),
  })
    .then(({ config }) => config.brandTitle.trim() || null)
    .catch(() => null);
