-- RESTIA V4 · Fase 69O: Roles de limpieza por área, turno, rotación automática y limpieza de mesas
-- Migración aditiva y reversible

CREATE TABLE IF NOT EXISTS cleaning_branch_settings (
  branch_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  auto_clean_on_table_free BOOLEAN NOT NULL DEFAULT FALSE,
  table_clean_tolerance_minutes INTEGER NOT NULL DEFAULT 10,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cleaning_templates (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  name TEXT NOT NULL,
  area_name TEXT NOT NULL,
  task_type TEXT NOT NULL,
  interval_minutes INTEGER,
  shift_start_time TEXT NOT NULL,
  shift_end_time TEXT NOT NULL,
  estimated_duration_minutes INTEGER NOT NULL DEFAULT 15,
  tolerance_minutes INTEGER NOT NULL DEFAULT 10,
  requires_verification BOOLEAN NOT NULL DEFAULT FALSE,
  requires_photo_evidence BOOLEAN NOT NULL DEFAULT FALSE,
  checklist_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  qr_code_token TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cleaning_templates_org_branch
  ON cleaning_templates (organization_id, branch_id);

CREATE TABLE IF NOT EXISTS cleaning_tasks (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  template_id TEXT NOT NULL,
  template_name TEXT NOT NULL,
  area_name TEXT NOT NULL,
  task_type TEXT NOT NULL,
  scheduled_date DATE NOT NULL,
  scheduled_time TEXT NOT NULL,
  due_at TIMESTAMPTZ NOT NULL,
  assigned_user_id TEXT,
  assigned_user_name TEXT,
  substitute_user_id TEXT,
  substitute_user_name TEXT,
  uncovered BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pendiente',
  delayed BOOLEAN NOT NULL DEFAULT FALSE,
  table_id TEXT,
  table_number INTEGER,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  verified_by TEXT,
  verified_at TIMESTAMPTZ,
  rejection_reason TEXT,
  evidence_note TEXT,
  evidence_photo_url TEXT,
  linked_maintenance_order_id TEXT,
  schedule_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cleaning_tasks_org_branch_date
  ON cleaning_tasks (organization_id, branch_id, scheduled_date);
