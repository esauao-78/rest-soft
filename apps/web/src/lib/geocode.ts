import { distanceKm, type GeoPoint } from '@mesa-norte/contracts';
import { askMap, loadZipAreas } from './zip-areas';

/** Más lejos que esto del código postal o del restaurante, la dirección encontrada es otra */
const NEAR_ZIP_KM = 6;
const NEAR_STORE_KM = 40;

/** Centro aproximado de un código postal */
export async function zipCenter(zip: string): Promise<GeoPoint | null> {
  if (!/^\d{5}$/.test(zip)) return null;
  const points = (await loadZipAreas([zip])).get(zip)?.flat() ?? [];
  if (points.length === 0) return null;
  const mid = (axis: 0 | 1) => {
    const all = points.map((p) => p[axis]);
    return (Math.min(...all) + Math.max(...all)) / 2;
  };
  return { lat: mid(0), lng: mid(1) };
}

/** Busca una dirección escrita; sin resultado confiable da el centro de su código postal */
export async function locateAddress(
  address: string,
  near: { place: { city: string; state: string } | null; origin: GeoPoint | null },
): Promise<GeoPoint | null> {
  const zip = address.match(/\bCP\s*(\d{5})\b/)?.[1];
  const center = zip ? await zipCenter(zip).catch(() => null) : null;
  const clean = address
    .replace(/\(?\s*CP\s*\d{5}\s*\)?/g, '')
    .replace(/,\s*(Int\.?|Interior|Depto\.?)\s+[^,]*/gi, '')
    .trim();
  const [anchor, limit] = center ? [center, NEAR_ZIP_KM] : [near.origin, NEAR_STORE_KM];
  if (!clean || (!anchor && !near.place)) return center;
  const query = [clean, near.place?.city, near.place?.state].filter(Boolean).join(', ');
  const found = await askMap(query).catch(() => []);
  const match = found
    .map((item) => ({ lat: Number(item.lat), lng: Number(item.lon) }))
    .find((point) => !anchor || distanceKm(point, anchor) <= limit);
  return match ?? center;
}
