-- Fase 37D: Bóveda de CFDI recibidos/emitidos (XML/ZIP) y conector SAT separado con RLS.

CREATE TABLE IF NOT EXISTS cfdi_vault_records (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  entity_rfc TEXT NOT NULL,
  direction TEXT NOT NULL,
  uuid TEXT NOT NULL,
  issuer_rfc TEXT NOT NULL,
  issuer_name TEXT NOT NULL DEFAULT '',
  recipient_rfc TEXT NOT NULL,
  recipient_name TEXT NOT NULL DEFAULT '',
  voucher_type TEXT NOT NULL DEFAULT 'I',
  issue_date DATE NOT NULL,
  subtotal_cents INTEGER NOT NULL DEFAULT 0,
  iva_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL DEFAULT 0,
  sat_status TEXT NOT NULL DEFAULT 'vigente',
  classification TEXT NOT NULL,
  linked_purchase_ref TEXT,
  expense_category TEXT NOT NULL DEFAULT 'sin_clasificar',
  human_approved BOOLEAN NOT NULL DEFAULT FALSE,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  difference_notes TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'xml_upload',
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, entity_rfc, uuid)
);

CREATE TABLE IF NOT EXISTS sat_download_connector_configs (
  organization_id TEXT NOT NULL,
  entity_rfc TEXT NOT NULL,
  consent_granted BOOLEAN NOT NULL DEFAULT FALSE,
  consent_granted_by TEXT,
  consent_granted_at TIMESTAMPTZ,
  has_separate_credentials BOOLEAN NOT NULL DEFAULT FALSE,
  provider_label TEXT NOT NULL DEFAULT 'SAT Descarga Masiva (Sandbox)',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, entity_rfc)
);

CREATE TABLE IF NOT EXISTS sat_download_requests (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  entity_rfc TEXT NOT NULL,
  date_from DATE NOT NULL,
  date_to DATE NOT NULL,
  direction TEXT NOT NULL,
  status TEXT NOT NULL,
  recovered_count INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  requested_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE cfdi_vault_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE sat_download_connector_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE sat_download_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY rls_cfdi_vault_records ON cfdi_vault_records
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY rls_sat_download_connector_configs ON sat_download_connector_configs
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY rls_sat_download_requests ON sat_download_requests
  USING (organization_id = current_setting('app.current_organization_id', true));
