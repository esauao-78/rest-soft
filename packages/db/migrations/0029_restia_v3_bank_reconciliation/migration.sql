-- Fase 38: Bancos y conciliación con deduplicación e idempotencia (RLS).

CREATE TABLE IF NOT EXISTS bank_statement_lines (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  bank_account_id TEXT NOT NULL,
  import_batch_id TEXT NOT NULL,
  dedup_key TEXT NOT NULL,
  tx_date DATE NOT NULL,
  description TEXT NOT NULL,
  reference TEXT NOT NULL DEFAULT '',
  third_party TEXT NOT NULL DEFAULT '',
  amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendiente',
  matched_gross_cents INTEGER NOT NULL DEFAULT 0,
  documented_fee_cents INTEGER NOT NULL DEFAULT 0,
  bridge_residual_cents INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, dedup_key)
);

ALTER TABLE bank_statement_lines ENABLE ROW LEVEL SECURITY;

CREATE POLICY rls_bank_statement_lines ON bank_statement_lines
  USING (organization_id = current_setting('app.current_organization_id', true));
