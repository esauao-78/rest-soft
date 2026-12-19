-- Migración 0015 · Fase 16: Piloto escalonado Mazatlán, incidencias y validación integral de turno
-- Compatible hacia atrás (patrón expand/contract)

CREATE TABLE IF NOT EXISTS pilot_restaurants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  concept TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Mazatlán, Sin.',
  contact_name TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  branches_count INTEGER NOT NULL DEFAULT 1,
  stage TEXT NOT NULL DEFAULT 'alta_asistida',
  menu_imported BOOLEAN NOT NULL DEFAULT FALSE,
  staff_trained BOOLEAN NOT NULL DEFAULT FALSE,
  contingency_ready BOOLEAN NOT NULL DEFAULT FALSE,
  rehearsal_passed BOOLEAN NOT NULL DEFAULT FALSE,
  activation_authorized_by TEXT,
  activation_authorized_at TIMESTAMPTZ,
  support_owner TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pilot_incidents (
  id TEXT PRIMARY KEY,
  pilot_restaurant_id TEXT NOT NULL REFERENCES pilot_restaurants(id) ON DELETE CASCADE,
  severity TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'abierta',
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS pilot_rehearsal_runs (
  id TEXT PRIMARY KEY,
  executed_by TEXT NOT NULL,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  steps_passed INTEGER NOT NULL,
  steps_total INTEGER NOT NULL,
  unexplained_difference_cents BIGINT NOT NULL DEFAULT 0,
  cross_tenant_leaks INTEGER NOT NULL DEFAULT 0,
  open_critical_incidents INTEGER NOT NULL DEFAULT 0,
  recommendation TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pilot_incidents_restaurant ON pilot_incidents(pilot_restaurant_id);
CREATE INDEX IF NOT EXISTS idx_pilot_incidents_status ON pilot_incidents(status, severity);
