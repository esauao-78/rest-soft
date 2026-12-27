import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TenantStoreService } from '../store/tenant-store.service';
import { BackupsService } from './backups.service';

describe('respaldos', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'respaldos-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('guarda todos los datos y se pueden leer de vuelta', () => {
    const store = new TenantStoreService();
    const service = new BackupsService(store);
    const { name } = service.create(dir);
    const copy = JSON.parse(gunzipSync(service.read(name, dir)).toString('utf8'));
    expect(copy).toEqual(JSON.parse(JSON.stringify(store.getRawDatabase())));
  });

  it('conserva 14 copias y no lee archivos fuera de la carpeta', () => {
    const service = new BackupsService(new TenantStoreService());
    for (let i = 10; i < 30; i += 1) {
      fs.writeFileSync(path.join(dir, `respaldo-2026-01-${i}T00-00-00-000Z.json.gz`), 'x');
    }
    const { name } = service.create(dir);
    const names = service.list(dir).map((b) => b.name);
    expect(names).toHaveLength(14);
    expect(names[0]).toBe(name);
    expect(() => service.read('../mesa-norte-store.json', dir)).toThrow();
  });
});
