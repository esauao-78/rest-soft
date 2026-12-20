-- Fase 34 · Motor contable, catálogo jerárquico editable, periodos y apertura CSV
-- Migración aditiva con RLS por organization_id

CREATE TABLE IF NOT EXISTS accounting_fiscal_years (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  year INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'MXN',
  status TEXT NOT NULL DEFAULT 'abierto' CHECK (status IN ('abierto', 'cerrado')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, entity_id, year)
);

CREATE TABLE IF NOT EXISTS accounting_periods (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  fiscal_year_id TEXT NOT NULL REFERENCES accounting_fiscal_years(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'abierto' CHECK (status IN ('abierto', 'cerrado', 'reabierto')),
  closed_at TIMESTAMPTZ,
  closed_by TEXT,
  UNIQUE (organization_id, entity_id, year, month)
);

CREATE TABLE IF NOT EXISTS accounting_cost_centers (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (organization_id, branch_id, code)
);

CREATE TABLE IF NOT EXISTS accounting_accounts (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  parent_code TEXT,
  level INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('activo', 'pasivo', 'capital', 'ingreso', 'costo', 'gasto', 'orden')),
  nature TEXT NOT NULL CHECK (nature IN ('deudora', 'acreedora')),
  is_postable BOOLEAN NOT NULL DEFAULT TRUE,
  sat_group_code TEXT NOT NULL,
  sat_catalog_version TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  opening_debit_cents BIGINT NOT NULL DEFAULT 0,
  opening_credit_cents BIGINT NOT NULL DEFAULT 0,
  UNIQUE (organization_id, entity_id, code)
);

CREATE TABLE IF NOT EXISTS accounting_opening_batches (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  entity_rfc TEXT NOT NULL,
  cutoff_date DATE NOT NULL,
  period_id TEXT NOT NULL REFERENCES accounting_periods(id),
  currency TEXT NOT NULL DEFAULT 'MXN',
  total_debit_cents BIGINT NOT NULL,
  total_credit_cents BIGINT NOT NULL,
  lines JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'validado_publicado',
  imported_by TEXT NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, entity_id, cutoff_date)
);

ALTER TABLE accounting_fiscal_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounting_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounting_cost_centers ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounting_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounting_opening_batches ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'accounting_fiscal_years',
    'accounting_periods',
    'accounting_cost_centers',
    'accounting_accounts',
    'accounting_opening_batches'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I;', t, t);
    EXECUTE format('CREATE POLICY tenant_isolation_%I ON %I USING (organization_id = current_setting(''app.current_organization_id'', true));', t, t);
  END LOOP;
END $$;
