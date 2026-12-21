-- Fase 43: Impuestos, obligaciones y papeles de trabajo fiscales por RFC (RLS).

CREATE TABLE IF NOT EXISTS tax_rules (
  organization_id TEXT NOT NULL,
  entity_rfc TEXT NOT NULL,
  regimen_fiscal TEXT NOT NULL,
  state_code TEXT NOT NULL,
  iva_rate_decimal NUMERIC(6,4) NOT NULL DEFAULT 0.1600,
  isn_rate_decimal NUMERIC(6,4) NOT NULL DEFAULT 0.0300,
  valid_from DATE NOT NULL,
  valid_until DATE,
  source_ref TEXT NOT NULL,
  PRIMARY KEY (organization_id, entity_rfc, state_code)
);

CREATE TABLE IF NOT EXISTS tax_workpapers (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  entity_rfc TEXT NOT NULL,
  period_label TEXT NOT NULL,
  status TEXT NOT NULL,
  iva_charged_cents INTEGER NOT NULL DEFAULT 0,
  iva_pending_cents INTEGER NOT NULL DEFAULT 0,
  iva_creditable_paid_cents INTEGER NOT NULL DEFAULT 0,
  iva_creditable_pending_cents INTEGER NOT NULL DEFAULT 0,
  iva_net_payable_cents INTEGER NOT NULL DEFAULT 0,
  isr_provisional_cents INTEGER NOT NULL DEFAULT 0,
  withholdings_cents INTEGER NOT NULL DEFAULT 0,
  imss_infonavit_cents INTEGER NOT NULL DEFAULT 0,
  state_isn_cents INTEGER NOT NULL DEFAULT 0,
  rule_source TEXT NOT NULL DEFAULT '',
  blocked_reason TEXT,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE tax_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_workpapers ENABLE ROW LEVEL SECURITY;

CREATE POLICY rls_tax_rules ON tax_rules
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY rls_tax_workpapers ON tax_workpapers
  USING (organization_id = current_setting('app.current_organization_id', true));
