-- Migración 0014 · Fase 15: Seguridad, respaldos cifrados, monitoreo y pruebas de carga
-- Compatible hacia atrás (patrón expand/contract, solo tablas aditivas)

CREATE TABLE IF NOT EXISTS ops_backup_snapshots (
  id TEXT PRIMARY KEY,
  environment TEXT NOT NULL,
  destination TEXT NOT NULL,
  encryption_algorithm TEXT NOT NULL DEFAULT 'AES-256-GCM',
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  organizations_count INTEGER NOT NULL DEFAULT 0,
  orders_count INTEGER NOT NULL DEFAULT 0,
  payments_total_cents BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completado',
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ops_restore_drills (
  id TEXT PRIMARY KEY,
  backup_id TEXT NOT NULL REFERENCES ops_backup_snapshots(id) ON DELETE CASCADE,
  target_database TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  decryption_verified BOOLEAN NOT NULL DEFAULT FALSE,
  checksum_verified BOOLEAN NOT NULL DEFAULT FALSE,
  discrepancy_cents BIGINT NOT NULL DEFAULT 0,
  balance_matched BOOLEAN NOT NULL DEFAULT FALSE,
  meets_rto_target BOOLEAN NOT NULL DEFAULT FALSE,
  executed_by TEXT NOT NULL,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ops_load_benchmarks (
  id TEXT PRIMARY KEY,
  fictional_companies INTEGER NOT NULL,
  operators_per_company INTEGER NOT NULL,
  operations_executed INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  cpu_model TEXT NOT NULL,
  cpu_cores INTEGER NOT NULL,
  total_memory_gb NUMERIC(6, 1) NOT NULL,
  p50_ms NUMERIC(10, 2) NOT NULL,
  p95_ms NUMERIC(10, 2) NOT NULL,
  p99_ms NUMERIC(10, 2) NOT NULL,
  errors_count INTEGER NOT NULL DEFAULT 0,
  lost_orders INTEGER NOT NULL DEFAULT 0,
  duplicate_orders INTEGER NOT NULL DEFAULT 0,
  meets_objective BOOLEAN NOT NULL DEFAULT FALSE,
  executed_by TEXT NOT NULL,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ops_backups_created_at ON ops_backup_snapshots(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ops_drills_backup_id ON ops_restore_drills(backup_id);
CREATE INDEX IF NOT EXISTS idx_ops_benchmarks_executed_at ON ops_load_benchmarks(executed_at DESC);
