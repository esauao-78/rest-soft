-- Fase 19 · Horarios laborales (turnos fijos, nocturnos, partidos, conflictos entre sucursales e intercambios)
-- Migración aditiva con Row Level Security (RLS) por organization_id.

CREATE TABLE IF NOT EXISTS hr_work_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  week_start_date DATE NOT NULL,
  label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'borrador' CHECK (status IN ('borrador', 'publicado')),
  min_coverage_per_shift INTEGER NOT NULL DEFAULT 2,
  published_by TEXT NULL,
  published_at TIMESTAMPTZ NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, branch_id, week_start_date)
);

CREATE TABLE IF NOT EXISTS hr_shift_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  schedule_id UUID NOT NULL REFERENCES hr_work_schedules(id) ON DELETE CASCADE,
  employment_id UUID NOT NULL REFERENCES hr_employments(id) ON DELETE CASCADE,
  position TEXT NOT NULL DEFAULT 'Operación',
  zone TEXT NOT NULL DEFAULT 'General',
  shift_date DATE NOT NULL,
  shift_kind TEXT NOT NULL CHECK (shift_kind IN ('fijo', 'rotativo', 'nocturno', 'partido')),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  break_minutes INTEGER NOT NULL DEFAULT 0,
  crosses_midnight BOOLEAN NOT NULL DEFAULT FALSE,
  duration_minutes INTEGER NOT NULL DEFAULT 480,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hr_shift_swap_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  schedule_id UUID NOT NULL REFERENCES hr_work_schedules(id) ON DELETE CASCADE,
  assignment_id UUID NOT NULL REFERENCES hr_shift_assignments(id) ON DELETE CASCADE,
  from_employment_id UUID NOT NULL REFERENCES hr_employments(id) ON DELETE CASCADE,
  to_employment_id UUID NOT NULL REFERENCES hr_employments(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'aprobado', 'rechazado')),
  decided_by TEXT NULL,
  decided_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE hr_work_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_shift_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_shift_swap_requests ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['hr_work_schedules', 'hr_shift_assignments', 'hr_shift_swap_requests']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id::text = current_setting(''app.current_org_id'', true))',
      tbl
    );
  END LOOP;
END $$;
