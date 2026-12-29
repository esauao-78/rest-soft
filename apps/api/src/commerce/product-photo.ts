import type { CatalogProduct } from '@mesa-norte/contracts';
import { sniffImage } from '../store/store-images';

export type ProductPhoto = { mime: string; data: Buffer } | { link: string };

/** Foto del platillo: guardada en Restia o en otra dirección pública */
export function productPhoto(product: Pick<CatalogProduct, 'imageUrl'>): ProductPhoto | null {
  const url = product.imageUrl ?? '';
  if (/^https:\/\//i.test(url)) return { link: url };
  const base64 = /^data:image\/[\w.+-]+;base64,(.+)$/s.exec(url)?.[1];
  if (!base64) return null;
  const data = Buffer.from(base64, 'base64');
  const mime = sniffImage(data);
  return mime ? { mime, data } : null;
}

/** WhatsApp solo muestra fotos JPG y PNG */
export function whatsappPhoto(product: Pick<CatalogProduct, 'imageUrl'>): ProductPhoto | null {
  const photo = productPhoto(product);
  return photo && 'mime' in photo && photo.mime === 'image/webp' ? null : photo;
}

/** Cambia las fotos incrustadas por su dirección: el menú carga antes y el navegador las guarda */
export function withPhotoLinks(products: CatalogProduct[], apiOrigin: string | null): CatalogProduct[] {
  if (!apiOrigin) return products;
  return products.map((p) =>
    p.imageUrl?.startsWith('data:')
      ? {
          ...p,
          imageUrl: `${apiOrigin}/api/v1/public/product-image/${encodeURIComponent(p.id)}?v=${Date.parse(p.updatedAt) || 0}`,
        }
      : p,
  );
}
