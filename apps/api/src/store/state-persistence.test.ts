import { Pool } from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PostgresState, StateOwnershipLostError, readStateSnapshot } from './postgres-state';
import { createSeedDatabase } from './seed-data';
import { hydrateState } from './state-file';
import { StatePersistence, openPostgresPersistence } from './state-persistence';
import { assignPositions, buildState, diffRows, flattenState } from './state-rows';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe('Estado en filas', () => {
  it('reconstruye exactamente los mismos datos', () => {
    const state = {
      ...createSeedDatabase(),
      raro: [{ id: 'a' }, { id: 'a' }],
      vacio: [],
      nulo: null,
      mapa: { b: [], a: { x: 1 }, c: [{ id: '1', t: 'ñ "comillas" \u0000' }] },
    };
    expect(JSON.stringify(buildState(flattenState(state)))).toBe(JSON.stringify(state));
  });

  it('agregar un pedido al inicio escribe una sola fila', () => {
    const state = { ordersByBranch: { b1: [{ id: 'o2' }, { id: 'o1' }] } };
    const before = flattenState(state);
    state.ordersByBranch.b1.unshift({ id: 'o3' });
    const next = flattenState(state, before);
    const { upserts, deletes } = diffRows(before, next);
    expect(upserts.map((r) => r.item)).toEqual(['o3']);
    expect(deletes).toEqual([]);
    expect(buildState(next)).toEqual(state);
  });

  it('conserva el orden al insertar, mover y borrar', () => {
    expect(assignPositions([undefined, 5, undefined, 6, undefined])).toEqual([4, 5, 5.5, 6, 7]);
    expect(assignPositions([5, 3])).toEqual([0, 1]);
    let rows = flattenState({ l: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] });
    for (const order of ['cab', 'cxab', 'b', '', 'zb']) {
      const state = { l: [...order].map((id) => ({ id })) };
      rows = flattenState(state, rows);
      expect(buildState(rows)).toEqual(state);
    }
  });
});

describe('Guardado antes de responder', () => {
  const setup = () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let memory = createSeedDatabase();
    let saved = clone(memory);
    const control = { fail: null as Error | null, down: false };
    const storage = {
      save: async (state: object) => {
        const snapshot = clone(state) as typeof saved;
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (control.fail) throw control.fail;
        saved = snapshot;
      },
      reload: async () => {
        if (control.down) throw new Error('sin conexión');
        return clone(saved) as unknown as Record<string, unknown>;
      },
    };
    const persistence = new StatePersistence(storage, memory, [1], 5);
    persistence.attach(
      () => memory,
      (state) => {
        memory = state;
      },
    );
    const rename = (name: string) => {
      memory.organizations[0]!.name = name;
      persistence.markDirty();
    };
    return {
      persistence,
      control,
      rename,
      memoryName: () => memory.organizations[0]!.name,
      savedName: () => saved.organizations[0]!.name,
    };
  };
  afterEach(() => vi.restoreAllMocks());

  it('confirma también lo cambiado durante otro guardado', async () => {
    const t = setup();
    t.rename('uno');
    const first = t.persistence.settle();
    await new Promise((resolve) => setTimeout(resolve, 1));
    t.rename('dos');
    await t.persistence.settle();
    expect(t.savedName()).toBe('dos');
    await first;
  });

  it('si no se pudo guardar responde error y la memoria vuelve a lo confirmado', async () => {
    const t = setup();
    const original = t.savedName();
    const generation = t.persistence.generation;
    t.control.fail = new Error('disco lleno');
    t.control.down = true;
    t.rename('venta sin guardar');
    await expect(t.persistence.confirm(generation)).rejects.toThrow('No se pudo guardar');
    expect(() => t.persistence.assertAvailable()).toThrow();

    t.control.fail = null;
    t.control.down = false;
    await vi.waitFor(() => expect(t.persistence.status).toBe('ready'));
    expect(t.memoryName()).toBe(original);
    await expect(t.persistence.confirm(generation)).rejects.toThrow('No se pudo guardar');
    t.rename('siguiente');
    await t.persistence.confirm(t.persistence.generation);
    expect(t.savedName()).toBe('siguiente');
  });

  it('una instancia reemplazada deja de atender', async () => {
    const t = setup();
    t.control.fail = new StateOwnershipLostError();
    t.rename('vieja');
    await expect(t.persistence.settle()).rejects.toThrow('actualizando');
    expect(t.persistence.status).toBe('replaced');
    expect(() => t.persistence.assertAvailable()).toThrow('actualizando');
  });
});

// Requiere un Postgres desechable: TEST_DATABASE_URL=postgres://…/restia_test
const testUrl = process.env.TEST_DATABASE_URL;
describe.skipIf(!testUrl)('Postgres real', () => {
  const pool = new Pool({ connectionString: testUrl });
  const options = { filePath: 'no-existe.json', production: false, allowEmptyStart: false };
  beforeEach(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { rows } = await pool.query('SELECT current_database() AS name');
    if (!String(rows[0].name).endsWith('_test')) throw new Error('La base debe terminar en _test');
    await pool.query('DROP TABLE IF EXISTS restia_state, restia_state_owner');
  });
  afterAll(() => pool.end());

  it('copia, guarda cambios y los recupera al reiniciar', async () => {
    const first = await openPostgresPersistence(pool, options);
    const state = first.initialState;
    expect(JSON.stringify(await readStateSnapshot(pool))).toBe(JSON.stringify(state));
    const branch = Object.keys(state.ordersByBranch)[0]!;
    const order = clone(state.ordersByBranch[branch]![0]!);
    state.ordersByBranch[branch]!.unshift({ ...order, id: 'nuevo', folio: 'Ñ-1' });
    state.organizations.pop();
    first.markDirty();
    await first.settle();

    const second = await openPostgresPersistence(pool, options);
    expect(JSON.stringify(second.initialState)).toBe(JSON.stringify(hydrateState(state)));
    expect(second.initialState.ordersByBranch[branch]![0]!.folio).toBe('Ñ-1');
  });

  it('la instancia anterior ya no puede escribir', async () => {
    const old = new PostgresState(pool);
    await old.open();
    await old.importInitial({ a: 1 });
    const current = new PostgresState(pool);
    expect(await current.open()).toEqual({ a: 1 });
    await expect(old.save({ a: 2 })).rejects.toBeInstanceOf(StateOwnershipLostError);
    await current.save({ a: 3 });
    expect(await current.reload()).toEqual({ a: 3 });
  });

  it('en producción no arranca vacío sin archivo ni permiso explícito', async () => {
    const production = { ...options, production: true };
    await expect(openPostgresPersistence(pool, production)).rejects.toThrow('volumen');
    await openPostgresPersistence(pool, { ...production, allowEmptyStart: true });
  });

  it('un guardado que falla a la mitad no deja nada escrito', async () => {
    const storage = new PostgresState(pool);
    await storage.open();
    await storage.importInitial({ a: { x: 1 } });
    await expect(storage.save({ a: { x: 2, ['\u0000']: 1 } })).rejects.toThrow();
    expect(await readStateSnapshot(pool)).toEqual({ a: { x: 1 } });
    await storage.save({ a: { x: 3 } });
    expect(await storage.reload()).toEqual({ a: { x: 3 } });
  });
});
