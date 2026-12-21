import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool } from 'pg';
import Redis from 'ioredis';

export interface InfraHealthReport {
  postgres: {
    configured: boolean;
    status: 'connected' | 'error' | 'fallback_json';
    error: string | null;
  };
  redis: {
    configured: boolean;
    status: 'connected' | 'error' | 'disabled';
    error: string | null;
  };
  checkedAt: string;
}

/**
 * Adaptador dual seguro para PostgreSQL 16 y Redis 7.
 * - Si `DATABASE_URL` / `REDIS_URL` están definidos (ej. EasyPanel), se conecta de forma real.
 * - Si no están definidos (pruebas / desarrollo local), opera sin errores en modo fallback JSON.
 */
@Injectable()
export class PostgresRedisService implements OnModuleDestroy {
  private readonly pool: Pool | null;
  private readonly redis: Redis | null;

  constructor() {
    const dbUrl = process.env.DATABASE_URL?.trim();
    const isTest = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);

    this.pool =
      dbUrl && !isTest
        ? new Pool({
            connectionString: dbUrl,
            max: 10,
            idleTimeoutMillis: 30_000,
            connectionTimeoutMillis: 5_000,
          })
        : null;

    const redisUrl = process.env.REDIS_URL?.trim();
    this.redis =
      redisUrl && !isTest
        ? new Redis(redisUrl, {
            lazyConnect: true,
            maxRetriesPerRequest: 2,
            enableOfflineQueue: false,
          })
        : null;
  }

  isPostgresConfigured(): boolean {
    return Boolean(this.pool);
  }

  isRedisConfigured(): boolean {
    return Boolean(this.redis);
  }

  async ensureSnapshotTable(): Promise<void> {
    if (!this.pool) return;
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS restia_state_snapshots (
        id TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  }

  async saveSnapshot(snapshotId: string, payload: unknown): Promise<boolean> {
    if (!this.pool) return false;
    await this.ensureSnapshotTable();
    await this.pool.query(
      `INSERT INTO restia_state_snapshots (id, payload, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id)
       DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW();`,
      [snapshotId, JSON.stringify(payload)],
    );
    return true;
  }

  async loadSnapshot<T>(snapshotId: string): Promise<T | null> {
    if (!this.pool) return null;
    await this.ensureSnapshotTable();
    const res = await this.pool.query<{ payload: T }>(
      `SELECT payload FROM restia_state_snapshots WHERE id = $1 LIMIT 1;`,
      [snapshotId],
    );
    return res.rows[0]?.payload ?? null;
  }

  async cacheSet(key: string, value: string, ttlSeconds = 300): Promise<boolean> {
    if (!this.redis) return false;
    if (this.redis.status === 'wait') await this.redis.connect();
    await this.redis.set(key, value, 'EX', ttlSeconds);
    return true;
  }

  async cacheGet(key: string): Promise<string | null> {
    if (!this.redis) return null;
    if (this.redis.status === 'wait') await this.redis.connect();
    return this.redis.get(key);
  }

  async healthCheck(): Promise<InfraHealthReport> {
    const pgReport: InfraHealthReport['postgres'] = {
      configured: Boolean(this.pool),
      status: this.pool ? 'connected' : 'fallback_json',
      error: null,
    };

    if (this.pool) {
      try {
        await this.pool.query('SELECT 1');
      } catch (err) {
        pgReport.status = 'error';
        pgReport.error = err instanceof Error ? err.message : 'Error conectando a PostgreSQL';
      }
    }

    const redisReport: InfraHealthReport['redis'] = {
      configured: Boolean(this.redis),
      status: this.redis ? 'connected' : 'disabled',
      error: null,
    };

    if (this.redis) {
      try {
        if (this.redis.status === 'wait') await this.redis.connect();
        await this.redis.ping();
      } catch (err) {
        redisReport.status = 'error';
        redisReport.error = err instanceof Error ? err.message : 'Error conectando a Redis';
      }
    }

    return {
      postgres: pgReport,
      redis: redisReport,
      checkedAt: new Date().toISOString(),
    };
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pool) await this.pool.end().catch(() => undefined);
    if (this.redis) this.redis.disconnect();
  }
}
