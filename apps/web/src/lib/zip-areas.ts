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

/** Dos primeros números de los códigos postales de cada estado */
const STATE_PREFIXES: Record<string, [number, number]> = {
  AGU: [20, 20], BCN: [21, 22], BCS: [23, 23], CAM: [24, 24], COA: [25, 27], COL: [28, 28],
  CHP: [29, 30], CHH: [31, 33], CMX: [1, 16], DUR: [34, 35], GUA: [36, 38], GRO: [39, 41],
  HID: [42, 43], JAL: [44, 49], MEX: [50, 57], MIC: [58, 61], MOR: [62, 62], NAY: [63, 63],
  NLE: [64, 67], OAX: [68, 71], PUE: [72, 75], QUE: [76, 76], ROO: [77, 77], SLP: [78, 79],
  SIN: [80, 82], SON: [83, 85], TAB: [86, 86], TAM: [87, 89], TLA: [90, 90], VER: [91, 96],
  YUC: [97, 97], ZAC: [98, 99],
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

/**
 * Colonias con ese nombre y su código postal. OpenStreetMap da la ubicación; el código sale de
 * las áreas de Correos de México, porque el de OpenStreetMap suele venir equivocado.
 */
export async function searchPlaces(text: string, near: string | null): Promise<Place[]> {
  const query = new URLSearchParams({
    format: 'jsonv2',
    countrycodes: 'mx',
    addressdetails: '1',
    limit: '8',
    'accept-language': 'es',
    q: text,
    ...(near ? { viewbox: near } : {}),
  });
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${query}`);
  if (!res.ok) throw new Error('No se pudo buscar la colonia. Intenta de nuevo en un momento.');
  const found = (await res.json()) as FoundPlace[];
  const places = await Promise.all(
    found.map(async (item): Promise<Place | null> => {
      const range = STATE_PREFIXES[item.address?.['ISO3166-2-lvl4']?.slice(3) ?? ''];
      if (!range) return null;
      const prefixes = Array.from({ length: range[1] - range[0] + 1 }, (_, i) =>
        String(range[0] + i).padStart(2, '0'),
      );
      const guess = item.address?.postcode?.slice(0, 2) ?? '';
      const ordered = prefixes.includes(guess) ? [guess, ...prefixes] : prefixes;
      const zip = await zipAt(ordered, Number(item.lat), Number(item.lon));
      const label = item.display_name
        .split(', ')
        .filter((part) => part !== 'México' && !/^\d{5}$/.test(part))
        .slice(0, 4)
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
