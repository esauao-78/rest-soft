import type { Pool, PoolClient } from 'pg';
import {
  buildState,
  diffRows,
  flattenState,
  indexRows,
  type StateRow,
  type StateRows,
} from './state-rows';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS restia_state (
    section    TEXT NOT NULL,
    level      SMALLINT NOT NULL,
    scope      TEXT NOT NULL,
    item       TEXT NOT NULL,
    pos        DOUBLE PRECISION NOT NULL,
    shape      TEXT NOT NULL,
    payload    JSON NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (section, level, scope, item)
  );
  CREATE TABLE IF NOT EXISTS restia_state_owner (
    id    SMALLINT PRIMARY KEY CHECK (id = 1),
    epoch BIGINT NOT NULL,
    since TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  INSERT INTO restia_state_owner (id, epoch) VALUES (1, 0) ON CONFLICT (id) DO NOTHING;
`;
const SCHEMA_LOCK = 7_401_992;
const BATCH = 2_000;

/** Otra instancia de la API tomó el control de los datos (por ejemplo, un despliegue). */
export class StateOwnershipLostError extends Error {
  constructor() {
    super('Otra instancia de la API tomó el control de los datos.');
  }
}

/**
 * Estado de la API en Postgres. Solo una instancia puede escribir: al arrancar aumenta
 * `epoch`, y cualquier instancia anterior queda rechazada en su siguiente guardado.
 */
export class PostgresState {
  private rows: StateRows = new Map();
  private epoch = '';

  constructor(private readonly pool: Pool) {}

  /** Toma el control y devuelve los datos, o null si la base todavía está vacía */
  async open(): Promise<Record<string, unknown> | null> {
    await this.transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1)', [SCHEMA_LOCK]);
      await client.query(SCHEMA);
    });
    return this.transaction(async (client) => {
      const owner = await client.query<{ epoch: string }>(
        'UPDATE restia_state_owner SET epoch = epoch + 1, since = now() WHERE id = 1 RETURNING epoch',
      );
      const rows = await readRows(client);
      this.epoch = owner.rows[0]!.epoch;
      this.rows = rows;
      return rows.size > 0 ? buildState(rows) : null;
    });
  }

  /** Primera copia: escribe, relee y compara; si algo difiere no queda nada guardado */
  async importInitial(state: object): Promise<{ rows: number }> {
    const next = flattenState(state);
    await this.transaction(async (client) => {
      await this.assertOwner(client);
      const existing = await client.query('SELECT 1 FROM restia_state LIMIT 1');
      if (existing.rowCount) throw new Error('Postgres ya tiene datos; no se vuelve a copiar.');
      await upsertRows(client, [...next.values()]);
      const stored = await readRows(client);
      const difference = diffRows(next, stored);
      if (
        difference.upserts.length > 0 ||
        difference.deletes.length > 0 ||
        JSON.stringify(buildState(stored)) !== JSON.stringify(state)
      ) {
        throw new Error('La copia en Postgres no coincide con los datos originales.');
      }
    });
    this.rows = next;
    return { rows: next.size };
  }

  /** Guarda en una sola transacción lo que cambió desde el último guardado */
  async save(state: object): Promise<void> {
    const next = flattenState(state, this.rows);
    const { upserts, deletes } = diffRows(this.rows, next);
    if (upserts.length === 0 && deletes.length === 0) return;
    await this.transaction(async (client) => {
      await this.assertOwner(client);
      await deleteRows(client, deletes);
      await upsertRows(client, upserts);
    });
    this.rows = next;
  }

  /** Vuelve a leer lo último confirmado, sin tomar el control de nuevo */
  async reload(): Promise<Record<string, unknown>> {
    return this.transaction(async (client) => {
      await this.assertOwner(client);
      const rows = await readRows(client);
      this.rows = rows;
      return buildState(rows);
    });
  }

  private async assertOwner(client: PoolClient): Promise<void> {
    const owner = await client.query<{ epoch: string }>(
      'SELECT epoch FROM restia_state_owner WHERE id = 1 FOR UPDATE',
    );
    if (owner.rows[0]?.epoch !== this.epoch) throw new StateOwnershipLostError();
  }

  private async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let broken: Error | undefined;
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch((rollbackError: Error) => {
        broken = rollbackError;
      });
      throw err;
    } finally {
      client.release(broken);
    }
  }
}

/** Lectura sin tomar el control, para respaldos */
export async function readStateSnapshot(pool: Pool): Promise<Record<string, unknown>> {
  return buildState(await readRows(pool));
}

async function readRows(client: Pick<PoolClient, 'query'>): Promise<StateRows> {
  const result = await client.query<StateRow>(
    'SELECT section, level, scope, item, pos, shape, payload::text AS payload FROM restia_state',
  );
  return indexRows(result.rows);
}

async function upsertRows(client: PoolClient, rows: StateRow[]): Promise<void> {
  for (let start = 0; start < rows.length; start += BATCH) {
    const batch = rows.slice(start, start + BATCH);
    await client.query(
      `INSERT INTO restia_state (section, level, scope, item, pos, shape, payload)
       SELECT section, level, scope, item, pos, shape, payload::json
       FROM unnest($1::text[], $2::smallint[], $3::text[], $4::text[], $5::float8[], $6::text[], $7::text[])
         AS r(section, level, scope, item, pos, shape, payload)
       ON CONFLICT (section, level, scope, item) DO UPDATE
         SET pos = EXCLUDED.pos, shape = EXCLUDED.shape, payload = EXCLUDED.payload, updated_at = now()`,
      [
        batch.map((r) => r.section),
        batch.map((r) => r.level),
        batch.map((r) => r.scope),
        batch.map((r) => r.item),
        batch.map((r) => r.pos),
        batch.map((r) => r.shape),
        batch.map((r) => r.payload),
      ],
    );
  }
}

async function deleteRows(client: PoolClient, rows: StateRow[]): Promise<void> {
  for (let start = 0; start < rows.length; start += BATCH) {
    const batch = rows.slice(start, start + BATCH);
    await client.query(
      `DELETE FROM restia_state s
       USING unnest($1::text[], $2::smallint[], $3::text[], $4::text[]) AS r(section, level, scope, item)
       WHERE s.section = r.section AND s.level = r.level AND s.scope = r.scope AND s.item = r.item`,
      [
        batch.map((r) => r.section),
        batch.map((r) => r.level),
        batch.map((r) => r.scope),
        batch.map((r) => r.item),
      ],
    );
  }
}
