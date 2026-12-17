-- Fase 07 · Impresión ESC/POS y contingencias offline
-- Emparejamiento seguro de agente Windows, impresoras permitidas (58/80 mm),
-- cola persistente de impresión y política de contingencia offline por sucursal.

CREATE TABLE IF NOT EXISTS print_agent_pairings (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  device_name TEXT NOT NULL,
  os_platform TEXT NOT NULL DEFAULT 'windows',
  token_fingerprint TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('emparejado', 'revocado')),
  paired_by TEXT NOT NULL,
  paired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id)
);

CREATE TABLE IF NOT EXISTS allowed_printers (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  name TEXT NOT NULL,
  destination TEXT NOT NULL CHECK (destination IN ('caja', 'cocina', 'barra')),
  paper_width_mm INTEGER NOT NULL CHECK (paper_width_mm IN (58, 80)),
  copies INTEGER NOT NULL DEFAULT 1 CHECK (copies BETWEEN 1 AND 5),
  physical_model TEXT NOT NULL,
  connection_mode TEXT NOT NULL CHECK (connection_mode IN ('windows_spooler', 'tcp_raw', 'virtual_test')),
  port_or_queue TEXT NOT NULL,
  allowed BOOLEAN NOT NULL DEFAULT TRUE,
  connected BOOLEAN NOT NULL DEFAULT TRUE,
  hardware_verified BOOLEAN NOT NULL DEFAULT FALSE,
  verified_notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id)
);

CREATE TABLE IF NOT EXISTS print_jobs (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  printer_id TEXT NOT NULL,
  printer_name TEXT NOT NULL,
  destination TEXT NOT NULL CHECK (destination IN ('caja', 'cocina', 'barra')),
  paper_width_mm INTEGER NOT NULL CHECK (paper_width_mm IN (58, 80)),
  copies INTEGER NOT NULL DEFAULT 1,
  document_title TEXT NOT NULL,
  order_folio TEXT,
  is_reprint BOOLEAN NOT NULL DEFAULT FALSE,
  reprint_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('en_cola', 'imprimiendo', 'impreso', 'estado_incierto', 'error')),
  escpos_base64 TEXT NOT NULL,
  preview_text TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, printer_id)
    REFERENCES allowed_printers (organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS branch_contingency_policies (
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  authorized_cash_device_id TEXT NOT NULL,
  authorized_cash_device_label TEXT NOT NULL,
  allow_only_cash_when_offline BOOLEAN NOT NULL DEFAULT TRUE,
  block_card_simulation_when_offline BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, branch_id)
);

ALTER TABLE print_agent_pairings ENABLE ROW LEVEL SECURITY;
ALTER TABLE allowed_printers ENABLE ROW LEVEL SECURITY;
ALTER TABLE print_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE branch_contingency_policies ENABLE ROW LEVEL SECURITY;

CREATE POLICY print_agent_pairings_tenant_isolation ON print_agent_pairings
  USING (organization_id = current_setting('app.current_organization_id', true));

CREATE POLICY allowed_printers_tenant_isolation ON allowed_printers
  USING (organization_id = current_setting('app.current_organization_id', true));

CREATE POLICY print_jobs_tenant_isolation ON print_jobs
  USING (organization_id = current_setting('app.current_organization_id', true));

CREATE POLICY branch_contingency_policies_tenant_isolation ON branch_contingency_policies
  USING (organization_id = current_setting('app.current_organization_id', true));
