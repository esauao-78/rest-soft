-- Fases 51 y 52 · Equipos, ubicación, QR revocable y mantenimiento preventivo/correctivo
-- Migración aditiva con RLS por organization_id

CREATE TABLE IF NOT EXISTS equipment_assets (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  accounting_asset_id TEXT,
  code TEXT NOT NULL,
  serial_number TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL,
  responsible_name TEXT NOT NULL DEFAULT '',
  supplier_name TEXT NOT NULL DEFAULT '',
  ownership TEXT NOT NULL CHECK (ownership IN ('propio', 'arrendado')),
  purchase_date DATE,
  purchase_cost_cents BIGINT NOT NULL DEFAULT 0,
  warranty_until DATE,
  criticality TEXT NOT NULL CHECK (criticality IN ('baja', 'media', 'alta', 'critica')),
  meter_unit TEXT NOT NULL CHECK (meter_unit IN ('horas', 'ciclos', 'ninguno')),
  meter_value NUMERIC(12, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('disponible', 'requiere_revision', 'fuera_de_servicio', 'en_reparacion', 'retirado')),
  photo_url TEXT,
  manual_url TEXT,
  qr_token_hash TEXT NOT NULL,
  qr_revoked BOOLEAN NOT NULL DEFAULT FALSE,
  affected_product_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, code)
);

CREATE TABLE IF NOT EXISTS equipment_transfers (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  equipment_id TEXT NOT NULL REFERENCES equipment_assets(id) ON DELETE CASCADE,
  from_branch_id TEXT NOT NULL,
  to_branch_id TEXT NOT NULL,
  from_location TEXT NOT NULL,
  to_location TEXT NOT NULL,
  reason TEXT NOT NULL,
  moved_by TEXT NOT NULL,
  moved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS maintenance_plans (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  equipment_id TEXT NOT NULL REFERENCES equipment_assets(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  trigger_kind TEXT NOT NULL CHECK (trigger_kind IN ('dias', 'horas', 'ciclos')),
  interval_value NUMERIC(12, 2) NOT NULL,
  last_run_at TIMESTAMPTZ,
  next_due_date DATE NOT NULL,
  next_due_meter NUMERIC(12, 2),
  default_technician TEXT NOT NULL DEFAULT '',
  checklist_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS maintenance_orders (
  id TEXT PRIMARY KEY,
  folio TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  equipment_id TEXT NOT NULL REFERENCES equipment_assets(id) ON DELETE CASCADE,
  plan_id TEXT REFERENCES maintenance_plans(id) ON DELETE SET NULL,
  schedule_due_key TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('preventivo', 'correctivo', 'mejora_capitalizable')),
  priority TEXT NOT NULL CHECK (priority IN ('baja', 'media', 'alta', 'urgente')),
  status TEXT NOT NULL CHECK (status IN ('reportada', 'asignada', 'autorizada', 'en_ejecucion', 'espera_piezas', 'verificacion', 'cerrada')),
  title TEXT NOT NULL,
  diagnosis TEXT NOT NULL DEFAULT '',
  assigned_technician TEXT NOT NULL DEFAULT '',
  downtime_started_at TIMESTAMPTZ,
  downtime_ended_at TIMESTAMPTZ,
  downtime_hours NUMERIC(10, 2) NOT NULL DEFAULT 0,
  estimated_quote_cents BIGINT NOT NULL DEFAULT 0,
  approval_threshold_cents BIGINT NOT NULL DEFAULT 0,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  labor_cost_cents BIGINT NOT NULL DEFAULT 0,
  external_service_cost_cents BIGINT NOT NULL DEFAULT 0,
  parts JSONB NOT NULL DEFAULT '[]'::jsonb,
  parts_cost_cents BIGINT NOT NULL DEFAULT 0,
  total_operating_cost_cents BIGINT NOT NULL DEFAULT 0,
  reconciled_invoice_folio TEXT,
  reconciled_invoice_amount_cents BIGINT,
  capitalized_approved BOOLEAN NOT NULL DEFAULT FALSE,
  before_evidence_url TEXT,
  after_evidence_url TEXT,
  closed_by TEXT,
  closed_at TIMESTAMPTZ,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, schedule_due_key)
);

ALTER TABLE equipment_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE equipment_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE maintenance_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE maintenance_orders ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['equipment_assets', 'equipment_transfers', 'maintenance_plans', 'maintenance_orders']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I;', t, t);
    EXECUTE format('CREATE POLICY tenant_isolation_%I ON %I USING (organization_id = current_setting(''app.current_organization_id'', true));', t, t);
  END LOOP;
END $$;
