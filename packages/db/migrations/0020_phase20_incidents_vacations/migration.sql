-- Fase 20 · Incidencias, tolerancias por vigencia y vacaciones (sin autoaprobación ni doble consumo)
-- Migración aditiva con Row Level Security (RLS) por organization_id.

CREATE TABLE IF NOT EXISTS hr_attendance_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  late_tolerance_minutes INTEGER NOT NULL DEFAULT 10,
  effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, branch_id)
);

CREATE TABLE IF NOT EXISTS hr_incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  employment_id UUID NOT NULL REFERENCES hr_employments(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  incident_date DATE NOT NULL,
  hours_or_units NUMERIC(8, 2) NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  attachment_ref TEXT NULL,
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'aprobado', 'rechazado', 'cancelado')),
  requested_by_user_id TEXT NOT NULL,
  requested_by_name TEXT NOT NULL,
  approved_by_user_id TEXT NULL,
  approved_by_name TEXT NULL,
  decided_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hr_vacation_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  employment_id UUID NOT NULL REFERENCES hr_employments(id) ON DELETE CASCADE,
  accrued_days NUMERIC(6, 2) NOT NULL DEFAULT 12,
  used_days NUMERIC(6, 2) NOT NULL DEFAULT 0,
  reserved_days NUMERIC(6, 2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, employment_id)
);

CREATE TABLE IF NOT EXISTS hr_leave_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  employment_id UUID NOT NULL REFERENCES hr_employments(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  days_count INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'aprobado', 'rechazado', 'cancelado')),
  balance_restored BOOLEAN NOT NULL DEFAULT FALSE,
  requested_by_user_id TEXT NOT NULL,
  requested_by_name TEXT NOT NULL,
  approved_by_user_id TEXT NULL,
  approved_by_name TEXT NULL,
  decided_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE hr_attendance_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_vacation_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_leave_requests ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['hr_attendance_policies', 'hr_incidents', 'hr_vacation_balances', 'hr_leave_requests']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id::text = current_setting(''app.current_org_id'', true))',
      tbl
    );
  END LOOP;
END $$;
