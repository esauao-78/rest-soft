-- RESTIA V4 · Fases 59–69: Fidelización avanzada, Wallets, Pronóstico, Planificación, Almacén/Cocina Central, Traspasos/Retiro, Menú IA y Asistente Ejecutivo
-- Migración aditiva y reversible

CREATE TABLE IF NOT EXISTS wallet_passes (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  opaque_qr_token TEXT NOT NULL UNIQUE,
  program_name TEXT NOT NULL,
  tier_name TEXT NOT NULL DEFAULT 'Socio',
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_passes_org_customer
  ON wallet_passes (organization_id, customer_id);

CREATE TABLE IF NOT EXISTS central_purchase_consolidations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  ingredient_name TEXT NOT NULL,
  total_requested_kg NUMERIC(12,3) NOT NULL,
  central_free_stock_kg NUMERIC(12,3) NOT NULL,
  proposed_purchase_kg NUMERIC(12,3) NOT NULL,
  received_kg NUMERIC(12,3) NOT NULL DEFAULT 0,
  pending_kg NUMERIC(12,3) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS production_lots (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  batch_code TEXT NOT NULL UNIQUE,
  product_name TEXT NOT NULL,
  input_kg NUMERIC(12,3) NOT NULL,
  input_cost_mxn NUMERIC(12,2) NOT NULL,
  usable_output_kg NUMERIC(12,3) NOT NULL,
  normal_waste_kg NUMERIC(12,3) NOT NULL,
  unit_cost_per_kg_mxn NUMERIC(12,4) NOT NULL,
  quarantined BOOLEAN NOT NULL DEFAULT FALSE,
  recalled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_transfers_v4 (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  from_branch_id TEXT NOT NULL,
  to_branch_id TEXT NOT NULL,
  cross_rfc_fiscal_review_required BOOLEAN NOT NULL DEFAULT FALSE,
  dispatched_kg NUMERIC(12,3) NOT NULL,
  received_kg NUMERIC(12,3) NOT NULL DEFAULT 0,
  investigation_discrepancy_kg NUMERIC(12,3) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'en_transito',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS action_approval_drafts (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  kind TEXT NOT NULL,
  summary TEXT NOT NULL,
  estimated_impact_mxn NUMERIC(12,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pendiente',
  message_idempotency_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
