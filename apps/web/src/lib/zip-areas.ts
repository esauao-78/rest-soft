import { MEXICO_STATES, type MexicoState } from '@mesa-norte/contracts';

/** Contornos de un código postal: cada uno es una lista de puntos [latitud, longitud] */
export type ZipArea = Array<Array<[number, number]>>;

/** Un archivo por los dos primeros números; cada contorno va en diferencias de 0.00001° */
type ZipFile = Record<string, number[][]>;

const files = new Map<string, Promise<ZipFile>>();

export const splitZips = (text: string): string[] => text.split(/[\s,;]+/).filter(Boolean);

export function decodeRing(flat: number[]): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  let lat = 0;
  let lng = 0;
  for (let i = 0; i + 1 < flat.length; i += 2) {
    lat += flat[i]!;
    lng += flat[i + 1]!;
    points.push([lat / 1e5, lng / 1e5]);
  }
  return points;
}

function loadFile(prefix: string): Promise<ZipFile> {
  const cached = files.get(prefix);
  if (cached) return cached;
  const file = fetch(`/codigos-postales/${prefix}.json`).then((res) => {
    // Ningún código postal empieza con esos números
    if (res.status === 404) return {};
    if (!res.ok) throw new Error('No se pudieron cargar los códigos postales.');
    return res.json() as Promise<ZipFile>;
  });
  files.set(prefix, file);
  // Un fallo de red no debe quedarse guardado
  file.catch(() => files.delete(prefix));
  return file;
}

/** Áreas de los códigos encontrados; los que no existen en el mapa no aparecen en el resultado */
export async function loadZipAreas(zips: string[]): Promise<Map<string, ZipArea>> {
  const areas = new Map<string, ZipArea>();
  await Promise.all(
    [...new Set(zips)].map(async (zip) => {
      const file = await loadFile(zip.slice(0, 2));
      const rings = Object.hasOwn(file, zip) ? file[zip] : undefined;
      if (rings) areas.set(zip, rings.map(decodeRing));
    }),
  );
  return areas;
}

const stateByName = (name: string) => MEXICO_STATES.find((s) => s.name === name);

const prefixesOf = ({ zips: [from, to] }: MexicoState): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => String(from + i).padStart(2, '0'));

/** Falso si el código postal es de otro estado; sin estado elegido no se puede saber */
export const zipFitsState = (zip: string, state: string): boolean => {
  const found = stateByName(state);
  return !found || prefixesOf(found).includes(zip.slice(0, 2));
};

function inside(ring: Array<[number, number]>, lat: number, lng: number): boolean {
  let within = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [latA, lngA] = ring[i]!;
    const [latB, lngB] = ring[j]!;
    if (latA > lat !== latB > lat && lng < ((lngB - lngA) * (lat - latA)) / (latB - latA) + lngA) {
      within = !within;
    }
  }
  return within;
}

/** Código postal de un punto, buscado en los archivos indicados y en ese orden */
export async function zipAt(prefixes: string[], lat: number, lng: number): Promise<string | null> {
  for (const prefix of new Set(prefixes)) {
    const file = await loadFile(prefix);
    for (const [zip, rings] of Object.entries(file)) {
      if (rings.some((ring) => inside(decodeRing(ring), lat, lng))) return zip;
    }
  }
  return null;
}

/** Contornos de todos los códigos que empiezan con esos números */
export async function loadOutlines(prefixes: string[]): Promise<ZipArea> {
  const list = await Promise.all(prefixes.map(loadFile));
  return list.flatMap((file) => Object.values(file).flatMap((rings) => rings.map(decodeRing)));
}

/** Agrega el código a la lista escrita, o lo quita si ya estaba */
export function toggleZip(text: string, zip: string): string {
  const zips = splitZips(text);
  return (zips.includes(zip) ? zips.filter((z) => z !== zip) : [...zips, zip]).join(', ');
}

export interface Place {
  zip: string;
  label: string;
}

interface FoundPlace {
  lat: string;
  lon: string;
  display_name: string;
  address?: Record<string, string>;
}

export async function askMap(q: string): Promise<FoundPlace[]> {
  const query = new URLSearchParams({
    format: 'jsonv2',
    countrycodes: 'mx',
    addressdetails: '1',
    limit: '10',
    'accept-language': 'es',
    q,
  });
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${query}`);
  if (!res.ok) throw new Error('No se pudo buscar. Intenta de nuevo en un momento.');
  return (await res.json()) as FoundPlace[];
}

const isoOf = (item: FoundPlace) => item.address?.['ISO3166-2-lvl4']?.slice(3);

function zipOf(item: FoundPlace, state: MexicoState): Promise<string | null> {
  const prefixes = prefixesOf(state);
  const guess = item.address?.postcode?.slice(0, 2) ?? '';
  const ordered = prefixes.includes(guess) ? [guess, ...prefixes] : prefixes;
  return zipAt(ordered, Number(item.lat), Number(item.lon));
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/**
 * Colonias de esa ciudad y su código postal. OpenStreetMap da la ubicación; el código sale de
 * las áreas de Correos de México, porque el de OpenStreetMap suele venir equivocado.
 */
export async function searchPlaces(
  text: string,
  where: { state: string; city: string },
): Promise<Place[]> {
  const state = stateByName(where.state);
  if (!state) return [];
  const inState = (await askMap([text, where.city, where.state].join(', '))).filter(
    (item) => isoOf(item) === state.iso,
  );
  const city = plain(where.city);
  const inCity = inState.filter(({ address = {} }) =>
    [address.city, address.town, address.municipality, address.county].some(
      (name) => name && plain(name) === city,
    ),
  );
  const places = await Promise.all(
    (inCity.length > 0 ? inCity : inState).map(async (item): Promise<Place | null> => {
      const zip = await zipOf(item, state);
      const label = item.display_name
        .split(', ')
        .filter((part) => part !== 'México' && !/^\d{5}$/.test(part))
        .slice(0, 3)
        .join(', ');
      return zip ? { zip, label } : null;
    }),
  );
  const seen = new Set<string>();
  return places.filter((p): p is Place => {
    if (!p || seen.has(`${p.zip}${p.label}`)) return false;
    seen.add(`${p.zip}${p.label}`);
    return true;
  });
}

/** Dónde está la ciudad y los dos primeros números de su código postal, para acercar el mapa */
export async function findCity(where: {
  state: string;
  city: string;
}): Promise<{ lat: number; lng: number; prefix: string | null } | null> {
  const state = stateByName(where.state);
  if (!state) return null;
  const found = (await askMap(`${where.city}, ${where.state}`)).find((i) => isoOf(i) === state.iso);
  if (!found) return null;
  const zip = await zipOf(found, state);
  return { lat: Number(found.lat), lng: Number(found.lon), prefix: zip?.slice(0, 2) ?? null };
}

interface City {
  name: string;
  /** Clave del municipio dentro del estado */
  key: string;
}

const INEGI = 'https://gaia.inegi.org.mx/wscatgeo/v2';
const cities = new Map<string, Promise<City[]>>();

/** Municipios (o alcaldías) del estado, del catálogo público del INEGI */
export const loadCities = async (stateName: string): Promise<string[]> =>
  (await cityList(stateName)).map((city) => city.name);

function cityList(stateName: string): Promise<City[]> {
  const state = stateByName(stateName);
  if (!state) return Promise.resolve([]);
  const cached = cities.get(state.id);
  if (cached) return cached;
  const list = fetch(`${INEGI}/mgem/${state.id}`, {
    signal: AbortSignal.timeout(12_000),
  }).then(async (res) => {
    if (!res.ok) throw new Error('No se pudieron cargar las ciudades.');
    const { datos } = (await res.json()) as { datos?: Array<{ nomgeo?: string; cve_mun?: string }> };
    const names = (datos ?? []).flatMap((d) => (d.nomgeo && d.cve_mun ? [{ name: d.nomgeo, key: d.cve_mun }] : []));
    if (names.length === 0) throw new Error('No se pudieron cargar las ciudades.');
    return names.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  });
  cities.set(state.id, list);
  list.catch(() => cities.delete(state.id));
  return list;
}

type Ring = Array<[number, number]>;

/** Un punto está dentro si cruza un número impar de contornos: así cuentan islas y huecos */
const insideAny = (rings: Ring[], lat: number, lng: number): boolean =>
  rings.reduce((within, ring) => (inside(ring, lat, lng) ? !within : within), false);

/** Códigos con al menos la mitad de su contorno dentro del municipio */
export function zipsInside(
  file: Record<string, number[][]>,
  city: Ring[],
): { zips: string[]; prefixes: string[] } {
  const byPrefix = new Map<string, { found: number; total: number }>();
  const zips = Object.entries(file).flatMap(([zip, rings]) => {
    const points = rings.flatMap(decodeRing);
    const sample = points.filter((_, i) => i % Math.max(1, Math.floor(points.length / 24)) === 0);
    const count = sample.filter(([lat, lng]) => insideAny(city, lat, lng)).length;
    const belongs = sample.length > 0 && count * 2 >= sample.length;
    const group = byPrefix.get(zip.slice(0, 3)) ?? { found: 0, total: 0 };
    byPrefix.set(zip.slice(0, 3), {
      found: group.found + (belongs ? 1 : 0),
      total: group.total + 1,
    });
    return belongs ? [zip] : [];
  });
  // Al mapa le faltan algunos códigos: con vecinos suficientes, todos del municipio, también es de ahí
  const prefixes = [...byPrefix].flatMap(([prefix, { found, total }]) =>
    found === total && total >= 5 ? [prefix] : [],
  );
  return { zips: zips.sort(), prefixes: prefixes.sort() };
}

/** Todos los códigos postales de un municipio, según su límite oficial del INEGI */
export async function loadCityZips(where: {
  state: string;
  city: string;
}): Promise<{ zips: string[]; prefixes: string[] }> {
  const state = stateByName(where.state);
  const city = state && (await cityList(state.name)).find((c) => plain(c.name) === plain(where.city));
  if (!state || !city) throw new Error('Elige la ciudad de la lista.');
  const res = await fetch(`${INEGI}/geo/mgem/${state.id}/${city.key}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error('No se pudo cargar el límite del municipio.');
  const { features } = (await res.json()) as {
    features?: Array<{ geometry: { type: string; coordinates: unknown } }>;
  };
  // El INEGI da longitud y latitud, en ese orden
  const rings = (features ?? []).flatMap(({ geometry }) =>
    (geometry.type === 'Polygon'
      ? [geometry.coordinates as number[][][]]
      : (geometry.coordinates as number[][][][])
    ).flatMap((polygon) => polygon.map((r) => r.map(([lng, lat]): [number, number] => [lat!, lng!]))),
  );
  const list = await Promise.all(prefixesOf(state).map(loadFile));
  const found = zipsInside(Object.assign({}, ...list) as ZipFile, rings);
  if (found.zips.length === 0) throw new Error('No encontramos códigos postales de ese municipio.');
  return found;
}
