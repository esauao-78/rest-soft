import { distanceKm, type DeliveryPath, type GeoPoint } from '@mesa-norte/contracts';

/** Las calles alargan la línea recta más o menos en esta proporción */
const STREET_FACTOR = 1.35;
const CITY_KMH = 22;
const EXACT_LIMIT = 9;
const TIMEOUT_MS = 2500;
const CACHE_LIMIT = 300;

const estimateMinutes = (a: GeoPoint, b: GeoPoint): number =>
  ((distanceKm(a, b) * STREET_FACTOR) / CITY_KMH) * 60;

/**
 * Orden que recorre todas las paradas en menos tiempo saliendo del punto 0, sin volver a él.
 * Exacto con pocas paradas; con más, vecino más cercano y mejoras por tramos.
 */
export function bestOrder(cost: number[][]): number[] {
  const stops = cost.map((_, i) => i).slice(1);
  if (stops.length < 2) return stops;
  const total = (order: number[]) =>
    order.reduce((sum, stop, i) => sum + cost[i === 0 ? 0 : order[i - 1]!]![stop]!, 0);

  if (stops.length <= EXACT_LIMIT) {
    let best = stops;
    let bestCost = Infinity;
    const walk = (at: number, left: number[], done: number[], spent: number) => {
      if (spent >= bestCost) return;
      if (left.length === 0) {
        best = done;
        bestCost = spent;
        return;
      }
      for (const next of left) {
        walk(next, left.filter((s) => s !== next), [...done, next], spent + cost[at]![next]!);
      }
    };
    walk(0, stops, [], 0);
    return best;
  }

  let order: number[] = [];
  let left = stops;
  while (left.length > 0) {
    const at = order.at(-1) ?? 0;
    const next = left.reduce((a, b) => (cost[at]![b]! < cost[at]![a]! ? b : a));
    order.push(next);
    left = left.filter((s) => s !== next);
  }
  for (let improved = true; improved; ) {
    improved = false;
    for (let i = 0; i < order.length - 1; i += 1) {
      for (let j = i + 1; j < order.length; j += 1) {
        const candidate = [
          ...order.slice(0, i),
          ...order.slice(i, j + 1).reverse(),
          ...order.slice(j + 1),
        ];
        if (total(candidate) < total(order) - 1e-9) {
          order = candidate;
          improved = true;
        }
      }
    }
  }
  return order;
}

const cache = new Map<string, unknown>();

/**
 * Servidor de rutas propio compatible con OSRM (`ROUTING_API_URL`). Sin él, o si no
 * responde, las distancias se estiman en línea recta.
 */
async function askRouter<T>(kind: 'route' | 'table', points: GeoPoint[], query: string) {
  const base = process.env.ROUTING_API_URL?.trim().replace(/\/+$/, '');
  if (!base) return null;
  // Cuatro decimales son unos 11 metros: basta para no repetir la misma consulta
  const path = points.map((p) => `${p.lng.toFixed(4)},${p.lat.toFixed(4)}`).join(';');
  const url = `${base}/${kind}/v1/driving/${path}?${query}`;
  if (cache.has(url)) return cache.get(url) as T;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    const data = (await res.json()) as T & { code?: string };
    if (!res.ok || data.code !== 'Ok') return null;
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
    cache.set(url, data);
    return data as T;
  } catch {
    return null;
  }
}

/** Minutos entre cada par de puntos */
export async function travelMinutes(points: GeoPoint[]): Promise<number[][]> {
  const table = await askRouter<{ durations?: Array<Array<number | null>> }>(
    'table',
    points,
    'annotations=duration',
  );
  return points.map((a, i) =>
    points.map((b, j) => {
      const seconds = table?.durations?.[i]?.[j];
      return typeof seconds === 'number' ? seconds / 60 : estimateMinutes(a, b);
    }),
  );
}

/** Camino que pasa por los puntos en el orden dado */
export async function travelPath(points: GeoPoint[]): Promise<DeliveryPath | null> {
  if (points.length < 2) return null;
  const found = await askRouter<{
    routes?: Array<{
      distance: number;
      duration: number;
      geometry: { coordinates: Array<[number, number]> };
    }>;
  }>('route', points, 'overview=full&geometries=geojson');
  const route = found?.routes?.[0];
  if (route) {
    return {
      line: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      minutes: Math.max(1, Math.round(route.duration / 60)),
      km: Number((route.distance / 1000).toFixed(1)),
      byStreets: true,
    };
  }
  const legs = points.slice(1).map((point, i) => ({ from: points[i]!, to: point }));
  return {
    line: points.map((p) => [p.lat, p.lng]),
    minutes: Math.max(
      1,
      Math.round(legs.reduce((sum, leg) => sum + estimateMinutes(leg.from, leg.to), 0)),
    ),
    km: Number(
      legs.reduce((sum, leg) => sum + distanceKm(leg.from, leg.to) * STREET_FACTOR, 0).toFixed(1),
    ),
    byStreets: false,
  };
}
