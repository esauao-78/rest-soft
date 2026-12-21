-- Fase 35 · Pólizas manuales y automáticas (partida doble atómica e inmutable)
-- Migración aditiva con RLS por organization_id

CREATE TABLE IF NOT EXISTS accounting_journal_entries (
  id TEXT PRIMARY KEY,
  folio TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  period_id TEXT NOT NULL REFERENCES accounting_periods(id),
  entry_date DATE NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('apertura', 'ingreso', 'egreso', 'diario', 'ajuste', 'reversion', 'cierre')),
  status TEXT NOT NULL CHECK (status IN ('borrador', 'pendiente', 'aprobado', 'contabilizado', 'revertido')),
  currency TEXT NOT NULL DEFAULT 'MXN',
  concept TEXT NOT NULL,
  idempotency_key TEXT,
  origin_type TEXT,
  origin_ref TEXT,
  cfdi_uuid TEXT,
  rule_applied TEXT,
  evidence_ref TEXT,
  total_debit_cents BIGINT NOT NULL,
  total_credit_cents BIGINT NOT NULL,
  lines JSONB NOT NULL DEFAULT '[]'::jsonb,
  reversal_of_entry_id TEXT,
  reversed_by_entry_id TEXT,
  posted_by TEXT,
  posted_at TIMESTAMPTZ,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (total_debit_cents = total_credit_cents)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_acc_je_idempotency
  ON accounting_journal_entries (organization_id, entity_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS accounting_rule_exceptions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  origin_ref TEXT NOT NULL,
  reason TEXT NOT NULL,
  payload_summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'resuelta')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE accounting_journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounting_rule_exceptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_accounting_journal_entries ON accounting_journal_entries;
CREATE POLICY tenant_isolation_accounting_journal_entries ON accounting_journal_entries
  USING (organization_id = current_setting('app.current_organization_id', true));

DROP POLICY IF EXISTS tenant_isolation_accounting_rule_exceptions ON accounting_rule_exceptions;
CREATE POLICY tenant_isolation_accounting_rule_exceptions ON accounting_rule_exceptions
  USING (organization_id = current_setting('app.current_organization_id', true));
