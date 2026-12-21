-- Fase 40 y 44-50: Activos fijos, depreciaciones, presupuestos y portal de despachos (RLS).

CREATE TABLE IF NOT EXISTS fixed_assets (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  equipment_id TEXT,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  ownership TEXT NOT NULL CHECK (ownership IN ('propio', 'arrendado')),
  capitalized BOOLEAN NOT NULL DEFAULT FALSE,
  in_service_date DATE NOT NULL,
  cost_cents INTEGER NOT NULL DEFAULT 0,
  residual_value_cents INTEGER NOT NULL DEFAULT 0,
  useful_life_months INTEGER NOT NULL DEFAULT 60,
  fiscal_annual_rate_decimal NUMERIC(6,4) NOT NULL DEFAULT 0.1000,
  accumulated_accounting_dep_cents INTEGER NOT NULL DEFAULT 0,
  accumulated_fiscal_ded_cents INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'activo',
  disposed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS accounting_budgets (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  cost_center_code TEXT NOT NULL,
  period_label TEXT NOT NULL,
  account_code TEXT NOT NULL,
  budgeted_cents INTEGER NOT NULL DEFAULT 0,
  actual_cents INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS accounting_firm_grants (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  firm_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  entity_rfc TEXT NOT NULL,
  read_only BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  granted_by TEXT NOT NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE fixed_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounting_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounting_firm_grants ENABLE ROW LEVEL SECURITY;

CREATE POLICY rls_fixed_assets ON fixed_assets
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY rls_accounting_budgets ON accounting_budgets
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY rls_accounting_firm_grants ON accounting_firm_grants
  USING (organization_id = current_setting('app.current_organization_id', true));
