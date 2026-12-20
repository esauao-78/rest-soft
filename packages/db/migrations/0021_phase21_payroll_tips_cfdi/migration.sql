-- Fase 21A / 21B / 21C · Prenómina, Propinas deterministas, Nómina Fiscal Mexicana y CFDI Nómina 1.2
-- Migración aditiva con Row Level Security (RLS) por organization_id.

CREATE TABLE IF NOT EXISTS hr_tip_pools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  period_label TEXT NOT NULL,
  policy_name TEXT NOT NULL,
  pos_tips_received_cents INTEGER NOT NULL DEFAULT 0,
  pool_total_cents INTEGER NOT NULL DEFAULT 0,
  assigned_total_cents INTEGER NOT NULL DEFAULT 0,
  delivered_total_cents INTEGER NOT NULL DEFAULT 0,
  shares_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'abierto' CHECK (status IN ('abierto', 'asignado', 'entregado')),
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hr_loans_advances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  employment_id UUID NOT NULL REFERENCES hr_employments(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('anticipo', 'prestamo')),
  original_amount_cents INTEGER NOT NULL,
  installment_cents INTEGER NOT NULL,
  remaining_balance_cents INTEGER NOT NULL,
  applied_period_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  authorized_by TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hr_payroll_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  employer_id UUID NULL REFERENCES hr_employers(id) ON DELETE SET NULL,
  payroll_type TEXT NOT NULL CHECK (payroll_type IN ('ordinaria', 'extraordinaria')),
  frequency TEXT NOT NULL CHECK (frequency IN ('semanal', 'quincenal', 'mensual')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'borrador' CHECK (status IN ('borrador', 'calculado', 'autorizado', 'timbrado', 'pagado', 'conciliado')),
  version INTEGER NOT NULL DEFAULT 1,
  total_net_pay_cents INTEGER NOT NULL DEFAULT 0,
  total_withholdings_cents INTEGER NOT NULL DEFAULT 0,
  total_employer_burden_cents INTEGER NOT NULL DEFAULT 0,
  total_payroll_cost_cents INTEGER NOT NULL DEFAULT 0,
  reconciled_to_finance BOOLEAN NOT NULL DEFAULT FALSE,
  finance_expense_id TEXT NULL,
  authorized_by TEXT NULL,
  authorized_at TIMESTAMPTZ NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hr_payroll_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  period_id UUID NOT NULL REFERENCES hr_payroll_periods(id) ON DELETE CASCADE,
  employment_id UUID NOT NULL REFERENCES hr_employments(id) ON DELETE CASCADE,
  worked_days NUMERIC(6, 2) NOT NULL DEFAULT 15,
  gross_earnings_cents INTEGER NOT NULL DEFAULT 0,
  total_deductions_cents INTEGER NOT NULL DEFAULT 0,
  net_pay_cents INTEGER NOT NULL DEFAULT 0,
  total_employer_cost_cents INTEGER NOT NULL DEFAULT 0,
  fiscal_params_version TEXT NOT NULL,
  concepts_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  active_cfdi_uuid TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hr_payroll_cfdi_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  receipt_id UUID NOT NULL REFERENCES hr_payroll_receipts(id) ON DELETE CASCADE,
  uuid TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('vigente', 'cancelado', 'sustituido')),
  pac_provider TEXT NOT NULL DEFAULT 'sw_sapien_sandbox',
  pac_request_id TEXT NOT NULL UNIQUE,
  substituted_by_uuid TEXT NULL,
  xml_preview TEXT NOT NULL,
  stamped_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  canceled_at TIMESTAMPTZ NULL
);

ALTER TABLE hr_tip_pools ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_loans_advances ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_payroll_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_payroll_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_payroll_cfdi_records ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'hr_tip_pools',
    'hr_loans_advances',
    'hr_payroll_periods',
    'hr_payroll_receipts',
    'hr_payroll_cfdi_records'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id::text = current_setting(''app.current_org_id'', true))',
      tbl
    );
  END LOOP;
END $$;
