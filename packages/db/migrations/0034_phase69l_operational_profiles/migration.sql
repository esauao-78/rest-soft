-- RESTIA V4 · Fase 69L: Perfiles operativos por empleado y cambio seguro en dispositivos compartidos
-- Migración aditiva y reversible (no modifica ni elimina tablas existentes)

CREATE TABLE IF NOT EXISTS employee_operational_profiles (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  membership_id TEXT NOT NULL UNIQUE,
  device_code TEXT,
  operational_pin_hash TEXT,
  operational_pin_failed_attempts INTEGER NOT NULL DEFAULT 0,
  operational_pin_locked_until TIMESTAMPTZ,
  profile_key TEXT NOT NULL,
  home_route TEXT NOT NULL,
  allowed_zones JSONB NOT NULL DEFAULT '[]'::jsonb,
  allowed_stations JSONB NOT NULL DEFAULT '[]'::jsonb,
  allowed_actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  access_start_time TEXT,
  access_end_time TEXT,
  valid_from DATE,
  valid_until DATE,
  strict_workspace_mode BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_emp_op_profiles_org
  ON employee_operational_profiles (organization_id, profile_key);

CREATE UNIQUE INDEX IF NOT EXISTS idx_emp_op_profiles_org_code
  ON employee_operational_profiles (organization_id, LOWER(device_code))
  WHERE device_code IS NOT NULL;

CREATE TABLE IF NOT EXISTS device_session_switches (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT,
  device_label TEXT,
  from_membership_id TEXT,
  to_membership_id TEXT NOT NULL,
  switched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_device_switches_org_time
  ON device_session_switches (organization_id, switched_at DESC);
