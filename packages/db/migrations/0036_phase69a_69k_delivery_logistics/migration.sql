-- RESTIA V4 · Fases 69A–69K: Cronómetros, Recepción, Driver GPS, PIN 4 dígitos, Push, Rutas, Liquidación, Evaluación y Predicción IA
-- Migración aditiva y reversible

CREATE TABLE IF NOT EXISTS logistics_branch_policies (
  branch_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  require_delivery_pin BOOLEAN NOT NULL DEFAULT FALSE,
  max_pin_attempts INTEGER NOT NULL DEFAULT 5,
  allow_multi_stop_routes BOOLEAN NOT NULL DEFAULT FALSE,
  shadow_eta_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS delivery_trips (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  order_id TEXT NOT NULL UNIQUE,
  order_folio TEXT NOT NULL,
  driver_user_id TEXT NOT NULL,
  driver_name TEXT NOT NULL,
  stage TEXT NOT NULL,
  route_id TEXT,
  stop_index INTEGER NOT NULL DEFAULT 0,
  customer_address TEXT NOT NULL DEFAULT '',
  dispatched_by TEXT NOT NULL,
  dispatched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ,
  pin_required BOOLEAN NOT NULL DEFAULT FALSE,
  pin_hash TEXT,
  pin_attempts INTEGER NOT NULL DEFAULT 0,
  pin_locked BOOLEAN NOT NULL DEFAULT FALSE,
  incident_reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_trips_org_branch
  ON delivery_trips (organization_id, branch_id, stage);

CREATE TABLE IF NOT EXISTS delivery_routes (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  driver_user_id TEXT NOT NULL,
  driver_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'activa',
  active_stop_index INTEGER NOT NULL DEFAULT 0,
  stops JSONB NOT NULL DEFAULT '[]'::jsonb,
  estimated_distance_km NUMERIC(8,2) NOT NULL DEFAULT 0,
  estimated_duration_min INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS driver_settlements (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  driver_user_id TEXT NOT NULL,
  driver_name TEXT NOT NULL,
  shift_date DATE NOT NULL,
  expected_cash_cents INTEGER NOT NULL,
  declared_cash_cents INTEGER NOT NULL,
  difference_cents INTEGER NOT NULL,
  tips_cents INTEGER NOT NULL DEFAULT 0,
  commission_cents INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT NOT NULL UNIQUE,
  closed_by TEXT NOT NULL,
  closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_service_reviews (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  order_id TEXT NOT NULL UNIQUE,
  order_folio TEXT NOT NULL,
  food_score INTEGER NOT NULL,
  presentation_score INTEGER NOT NULL,
  punctuality_score INTEGER NOT NULL,
  delivery_score INTEGER,
  comment TEXT NOT NULL DEFAULT '',
  recovery_case_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS service_recovery_cases (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  review_id TEXT NOT NULL UNIQUE,
  stage_cause TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'alta',
  status TEXT NOT NULL DEFAULT 'abierto',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notification_inbox (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  event_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  stage TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'inbox_local',
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
