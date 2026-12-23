import * as path from 'node:path';
import { ServiceUnavailableException } from '@nestjs/common';
import { Pool } from 'pg';
import { PostgresState, StateOwnershipLostError } from './postgres-state';
import { createSeedDatabase, type PersistedTenantDatabase } from './seed-data';
import { hydrateState, readStateFile } from './state-file';

export type PersistenceStatus = 'ready' | 'recovering' | 'replaced';

const UNAVAILABLE =
  'No se pudo guardar en la base de datos. El cambio no se registró; intenta de nuevo en unos segundos.';
const REPLACED = 'El servidor se está actualizando. Intenta de nuevo en unos segundos.';
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Guarda en Postgres los cambios hechos en memoria. Cada respuesta espera `settle()`:
 * si el guardado falla, la petición responde error y la memoria vuelve a lo último
 * confirmado, para que pantalla y base nunca digan cosas distintas.
 */
export class StatePersistence {
  status: PersistenceStatus = 'ready';
  /** Aumenta al descartar cambios no guardados; una petición en curso debe fallar */
  generation = 0;
  private dirty = false;
  private running: Promise<void> | null = null;
  private scheduled = false;
  private getState: () => PersistedTenantDatabase;
  private replaceState: (state: PersistedTenantDatabase) => void = () => undefined;

  constructor(
    private readonly storage: Pick<PostgresState, 'save' | 'reload'>,
    readonly initialState: PersistedTenantDatabase,
    private readonly retryDelaysMs: readonly number[] = [250, 1_000],
    private readonly recoveryDelayMs = 2_000,
  ) {
    this.getState = () => initialState;
  }

  attach(
    getState: () => PersistedTenantDatabase,
    replaceState: (state: PersistedTenantDatabase) => void,
  ): void {
    this.getState = getState;
    this.replaceState = replaceState;
  }

  markDirty(): void {
    this.dirty = true;
    if (this.scheduled) return;
    this.scheduled = true;
    setImmediate(() => {
      this.scheduled = false;
      // Quien espera la respuesta recibe el error en settle()
      this.settle().catch(() => undefined);
    });
  }

  assertAvailable(): void {
    if (this.status === 'replaced') throw new ServiceUnavailableException(REPLACED);
    if (this.status === 'recovering') throw new ServiceUnavailableException(UNAVAILABLE);
  }

  /** Termina cuando todo lo cambiado hasta ahora quedó confirmado en Postgres */
  async settle(): Promise<void> {
    this.assertAvailable();
    if (this.running) {
      // Ese guardado pudo empezar antes de este cambio
      await this.running;
      return this.settle();
    }
    if (!this.dirty) return;
    this.dirty = false;
    this.running = this.flush().finally(() => {
      this.running = null;
    });
    await this.running;
    return this.settle();
  }

  /** Igual que settle, pero falla si los cambios de esta petición fueron descartados */
  async confirm(generation: number): Promise<void> {
    await this.settle();
    if (generation !== this.generation) throw new ServiceUnavailableException(UNAVAILABLE);
  }

  private async flush(): Promise<void> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        await this.storage.save(this.getState());
        return;
      } catch (err) {
        if (err instanceof StateOwnershipLostError) {
          this.markReplaced();
          this.assertAvailable();
        }
        const delay = this.retryDelaysMs[attempt];
        console.error(
          `[datos] Falló el guardado en Postgres (intento ${attempt + 1}): ${(err as Error).message}`,
        );
        if (delay !== undefined) {
          await wait(delay);
          continue;
        }
        this.status = 'recovering';
        this.generation += 1;
        void this.recover();
        this.assertAvailable();
      }
    }
  }

  private async recover(): Promise<void> {
    while (this.status === 'recovering') {
      try {
        const state = await this.storage.reload();
        this.replaceState(hydrateState(state));
        this.dirty = false;
        this.status = 'ready';
        console.warn('[datos] Postgres disponible otra vez; se recargó lo último guardado.');
      } catch (err) {
        if (err instanceof StateOwnershipLostError) return this.markReplaced();
        await wait(this.recoveryDelayMs);
      }
    }
  }

  private markReplaced(): void {
    this.status = 'replaced';
    this.generation += 1;
    console.warn('[datos] Otra instancia de la API tomó el control; esta deja de atender.');
  }
}

let active: StatePersistence | null = null;

/** Guardado en Postgres de este proceso, o null si usa archivo local */
export function getStatePersistence(): StatePersistence | null {
  return active;
}

export function setStatePersistence(persistence: StatePersistence | null): void {
  active = persistence;
}

export const STATE_FILE = path.join('.data', 'mesa-norte-store.json');

export function createStatePool(connectionString: string): Pool {
  const pool = new Pool({
    connectionString,
    max: 2,
    keepAlive: true,
    connectionTimeoutMillis: 5_000,
    query_timeout: 15_000,
  });
  // Sin este aviso, perder una conexión inactiva tumba el proceso
  pool.on('error', (err) => console.error(`[datos] Conexión con Postgres perdida: ${err.message}`));
  return pool;
}

interface OpenOptions {
  filePath: string;
  production: boolean;
  allowEmptyStart: boolean;
}

/** Abre Postgres; la primera vez copia y verifica los datos del archivo, que no se modifica */
export async function openPostgresPersistence(
  pool: Pool,
  options: OpenOptions,
): Promise<StatePersistence> {
  const storage = new PostgresState(pool);
  const stored = await storage.open();
  if (stored) return new StatePersistence(storage, hydrateState(stored));

  const fromFile = readStateFile(options.filePath);
  if (!fromFile && options.production && !options.allowEmptyStart) {
    throw new Error(
      `Postgres está vacío y no existe ${options.filePath}. Revisa que el volumen de datos esté montado. ` +
        'Si es una instalación nueva, define RESTIA_ALLOW_EMPTY_START=true.',
    );
  }
  const initial = fromFile ?? createSeedDatabase();
  const { rows } = await storage.importInitial(initial);
  const count = (byBranch: Record<string, unknown[]>) =>
    Object.values(byBranch).reduce((sum, list) => sum + list.length, 0);
  console.log(
    `[datos] ${fromFile ? 'Archivo copiado a Postgres y verificado' : 'Postgres iniciado'}: ` +
      `${rows} filas, ${initial.organizations.length} empresas, ` +
      `${count(initial.ordersByBranch)} pedidos, ${count(initial.paymentsByBranch)} pagos.`,
  );
  return new StatePersistence(storage, initial);
}

async function waitForPostgres(pool: Pool, attempts = 15): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      if (attempt >= attempts) {
        throw new Error(`No hay conexión con Postgres (DATABASE_URL): ${(err as Error).message}`);
      }
      await wait(2_000);
    }
  }
}

/** Llamar antes de crear la app. Sin DATABASE_URL se sigue usando el archivo local. */
export async function initStatePersistence(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const url = env.DATABASE_URL?.trim();
  if (!url) return;
  const pool = createStatePool(url);
  await waitForPostgres(pool);
  setStatePersistence(
    await openPostgresPersistence(pool, {
      filePath: path.resolve(process.cwd(), STATE_FILE),
      production: env.NODE_ENV === 'production',
      allowEmptyStart: env.RESTIA_ALLOW_EMPTY_START === 'true',
    }),
  );
}
