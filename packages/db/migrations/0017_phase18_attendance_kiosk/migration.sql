-- Fase 18 · Reloj checador y asistencia (quiosco tablet, PIN scrypt, QR 30s, eventos inmutables, cola offline)
-- Migración aditiva con Row Level Security (RLS) por organization_id.

CREATE TABLE IF NOT EXISTS hr_kiosk_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  device_token_hash TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  offline_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  offline_expires_at TIMESTAMPTZ NULL,
  geo_required BOOLEAN NOT NULL DEFAULT FALSE,
  geo_max_accuracy_meters INTEGER NOT NULL DEFAULT 150,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hr_employee_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  employment_id UUID NOT NULL REFERENCES hr_employments(id) ON DELETE CASCADE,
  employee_code TEXT NOT NULL,
  pin_scrypt_hash TEXT NULL,
  badge_qr_token TEXT NOT NULL,
  badge_revoked BOOLEAN NOT NULL DEFAULT FALSE,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, employment_id)
);

CREATE TABLE IF NOT EXISTS hr_qr_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES hr_kiosk_devices(id) ON DELETE CASCADE,
  challenge_code TEXT NOT NULL UNIQUE,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_by_employment_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[]
);

CREATE TABLE IF NOT EXISTS hr_attendance_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  employment_id UUID NOT NULL REFERENCES hr_employments(id) ON DELETE CASCADE,
  device_id UUID NULL REFERENCES hr_kiosk_devices(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('entrada', 'inicio_descanso', 'fin_descanso', 'salida')),
  auth_method TEXT NOT NULL,
  client_event_id TEXT NOT NULL,
  server_timestamp_utc TIMESTAMPTZ NOT NULL,
  branch_local_time TEXT NOT NULL,
  offline_captured_at TIMESTAMPTZ NULL,
  offline_sequence INTEGER NULL,
  flagged_for_review BOOLEAN NOT NULL DEFAULT FALSE,
  flag_reason TEXT NULL,
  geo_lat DOUBLE PRECISION NULL,
  geo_lng DOUBLE PRECISION NULL,
  geo_accuracy_meters DOUBLE PRECISION NULL,
  overtime_authorized BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, client_event_id)
);

CREATE INDEX IF NOT EXISTS idx_hr_att_events_org_branch_emp
  ON hr_attendance_events (organization_id, branch_id, employment_id, server_timestamp_utc DESC);

CREATE TABLE IF NOT EXISTS hr_attendance_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  original_event_id UUID NOT NULL REFERENCES hr_attendance_events(id) ON DELETE CASCADE,
  employment_id UUID NOT NULL REFERENCES hr_employments(id) ON DELETE CASCADE,
  corrected_timestamp_utc TIMESTAMPTZ NOT NULL,
  reason TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  approved_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE hr_kiosk_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_employee_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_qr_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_attendance_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_attendance_adjustments ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'hr_kiosk_devices',
    'hr_employee_credentials',
    'hr_qr_challenges',
    'hr_attendance_events',
    'hr_attendance_adjustments'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id::text = current_setting(''app.current_org_id'', true))',
      tbl
    );
  END LOOP;
END $$;
