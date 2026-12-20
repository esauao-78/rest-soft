-- Fase 28A · Recetas → Costeo avanzado y rentabilidad (escenarios, bolsa de fijos, equilibrio)
-- Migración estrictamente aditiva con Row Level Security (RLS) por organization_id.

CREATE TABLE IF NOT EXISTS costing_budgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  period_month TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('mesa_domicilio', 'tienda_propia', 'plataformas')),
  channel_commission_rate NUMERIC(6, 4) NOT NULL DEFAULT 0,
  open_days_per_month INTEGER NOT NULL DEFAULT 25,
  daily_units_low NUMERIC(10, 2) NOT NULL DEFAULT 60,
  daily_units_base NUMERIC(10, 2) NOT NULL DEFAULT 100,
  daily_units_high NUMERIC(10, 2) NOT NULL DEFAULT 150,
  allocation_method TEXT NOT NULL DEFAULT 'simple' CHECK (allocation_method IN ('simple', 'ponderado')),
  semaphore_low_margin_pct NUMERIC(5, 2) NOT NULL DEFAULT 20,
  semaphore_healthy_margin_pct NUMERIC(5, 2) NOT NULL DEFAULT 35,
  overhead_items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  recipes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, branch_id, period_month, channel)
);

CREATE INDEX IF NOT EXISTS idx_costing_budgets_org_branch
  ON costing_budgets (organization_id, branch_id, period_month);

ALTER TABLE costing_budgets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON costing_budgets;
CREATE POLICY tenant_isolation ON costing_budgets
  USING (organization_id::text = current_setting('app.current_org_id', true));
