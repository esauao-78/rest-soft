-- Fase 22 · Portal del Empleado PWA (rh.portal)
-- Migración aditiva con aislamiento multi-tenant por organization_id + RLS

CREATE TABLE IF NOT EXISTS hr_portal_sessions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  employment_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  employee_code TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  device_id TEXT NOT NULL,
  device_name TEXT NOT NULL,
  device_kind TEXT NOT NULL CHECK (device_kind IN ('personal_mobile', 'shared_tablet', 'web_browser')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  elevated_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  revoked_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_hr_portal_sessions_org_emp
  ON hr_portal_sessions (organization_id, employment_id, status);

CREATE TABLE IF NOT EXISTS hr_portal_stepup_challenges (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  session_id TEXT NOT NULL REFERENCES hr_portal_sessions(id) ON DELETE CASCADE,
  employment_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms')),
  masked_destination TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  expires_at TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hr_portal_announcements (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'importante')),
  published_by TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_by_employment_ids JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS hr_portal_objectives (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  employment_id TEXT NOT NULL,
  title TEXT NOT NULL,
  target_label TEXT NOT NULL,
  progress_percent INTEGER NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
  due_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'en_curso' CHECK (status IN ('en_curso', 'cumplido', 'vencido')),
  created_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hr_portal_course_assignments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  employment_id TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 30,
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'en_progreso', 'completado')),
  completed_at TIMESTAMPTZ,
  certificate_note TEXT,
  assigned_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hr_portal_correction_requests (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  employment_id TEXT NOT NULL,
  employee_code TEXT NOT NULL,
  employee_name TEXT NOT NULL,
  attendance_event_id TEXT,
  work_date DATE NOT NULL,
  requested_time TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('entrada', 'salida', 'inicio_descanso', 'fin_descanso')),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'aprobada', 'rechazada')),
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  review_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hr_portal_document_deliveries (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  employment_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  employee_code TEXT NOT NULL,
  employee_name TEXT NOT NULL,
  delivery_token_hash TEXT NOT NULL,
  reason TEXT NOT NULL,
  allowed_receipt_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  allowed_document_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'activo' CHECK (status IN ('activo', 'entregado', 'expirado', 'revocado')),
  authorized_by TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  downloaded_count INTEGER NOT NULL DEFAULT 0,
  last_downloaded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Row Level Security (RLS)
ALTER TABLE hr_portal_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_portal_stepup_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_portal_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_portal_objectives ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_portal_course_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_portal_correction_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_portal_document_deliveries ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'hr_portal_sessions',
    'hr_portal_stepup_challenges',
    'hr_portal_announcements',
    'hr_portal_objectives',
    'hr_portal_course_assignments',
    'hr_portal_correction_requests',
    'hr_portal_document_deliveries'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I;', t, t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%I ON %I USING (organization_id = current_setting(''app.current_organization_id'', true));',
      t,
      t
    );
  END LOOP;
END $$;
