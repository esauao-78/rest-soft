import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createSeedDatabase } from './seed-data';
import { hydrateState, readStateFile, writeStateFile } from './state-file';

describe('Archivo local', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'restia-state-'));
  const file = path.join(dir, 'datos.json');
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('un archivo dañado detiene el arranque y queda intacto', () => {
    expect(readStateFile(file)).toBeNull();
    fs.writeFileSync(file, '{"organizations":[{"id"');
    expect(() => readStateFile(file)).toThrow('no se puede leer');
    expect(fs.readFileSync(file, 'utf8')).toBe('{"organizations":[{"id"');
  });

  it('guarda y vuelve a leer sin perder datos', () => {
    const state = hydrateState(createSeedDatabase());
    writeStateFile(file, state);
    expect(JSON.stringify(readStateFile(file))).toBe(JSON.stringify(state));
    expect(fs.readdirSync(dir)).toEqual(['datos.json']);
  });

  it('conserva los datos de módulos retirados', () => {
    const old = { v2ChecklistsByOrg: { a: [1] }, cleaningTasksByBranch: { b: [2] } };
    expect(hydrateState({ ...createSeedDatabase(), ...old })).toMatchObject(old);
  });

  it('cambia el subdominio guardado con la marca anterior', () => {
    const seed = createSeedDatabase();
    const [branchId, store] = Object.entries(seed.storefrontByBranch)[0]!;
    const before = { ...store, subdomain: 'mi-local.mesanorte.mx' };
    const state = hydrateState({ ...seed, storefrontByBranch: { [branchId]: before } });
    expect(state.storefrontByBranch[branchId]).toEqual({ ...before, subdomain: 'mi-local.restia.mx' });
  });
});
