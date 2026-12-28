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
