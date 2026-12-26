import * as fs from 'node:fs';
import * as path from 'node:path';
import type { StoreImage } from '@mesa-norte/contracts';

/**
 * Logos y fotos de las tiendas. Van como archivos junto a los datos, en el mismo volumen:
 * dentro del estado harían más lento cada guardado.
 */
const inMemory =
  process.env.NODE_ENV === 'test' || process.env.VITEST ? new Map<string, Buffer>() : null;

function fileOf(id: string): string {
  if (!/^img-[0-9a-f-]{36}$/.test(id)) throw new Error('Identificador de imagen no válido.');
  return path.resolve(process.cwd(), '.data', 'store-images', id);
}

/** Tipo real según el contenido; lo que declara el navegador no es confiable */
export function sniffImage(data: Buffer): StoreImage['mime'] | null {
  if (data.length < 12) return null;
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

export const storeImageFiles = {
  write(id: string, data: Buffer): void {
    const file = fileOf(id);
    if (inMemory) return void inMemory.set(id, data);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
  },
  read(id: string): Buffer | null {
    const file = fileOf(id);
    if (inMemory) return inMemory.get(id) ?? null;
    return fs.existsSync(file) ? fs.readFileSync(file) : null;
  },
  remove(id: string): void {
    const file = fileOf(id);
    if (inMemory) return void inMemory.delete(id);
    fs.rmSync(file, { force: true });
  },
};
