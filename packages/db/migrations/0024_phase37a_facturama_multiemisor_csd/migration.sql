-- Fase 37A · Entidades fiscales por RFC y alta CSD para Facturama Multiemisor (Sandbox)
-- Nota de seguridad: NUNCA se almacenan archivos .cer/.key ni contraseñas en texto plano en BD.

CREATE TABLE IF NOT EXISTS fiscal_entities_csd (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  employer_id TEXT,
  rfc TEXT NOT NULL,
  legal_name TEXT NOT NULL,
  regimen_fiscal TEXT NOT NULL,
  fiscal_postal_code TEXT NOT NULL,
  branch_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  expedition_postal_code_by_branch JSONB NOT NULL DEFAULT '{}'::jsonb,
  default_series TEXT NOT NULL DEFAULT 'A',
  next_folio INTEGER NOT NULL DEFAULT 1,
  notification_email TEXT NOT NULL DEFAULT '',
  logo_url TEXT,
  pac_provider TEXT NOT NULL DEFAULT 'facturama_multiemisor_sandbox',
  environment TEXT NOT NULL DEFAULT 'sandbox' CHECK (environment IN ('sandbox', 'production_blocked')),
  custody_mode TEXT NOT NULL DEFAULT 'provider_custody_sandbox',
  status TEXT NOT NULL DEFAULT 'borrador' CHECK (status IN ('borrador', 'csd_cargado_sandbox', 'csd_vencido', 'bloqueado')),
  csd_serial_number TEXT,
  csd_valid_from DATE,
  csd_valid_until DATE,
  csd_fingerprint_sha256 TEXT,
  has_cer_uploaded BOOLEAN NOT NULL DEFAULT FALSE,
  has_key_uploaded BOOLEAN NOT NULL DEFAULT FALSE,
  has_password_verified BOOLEAN NOT NULL DEFAULT FALSE,
  rotation_alert_days INTEGER NOT NULL DEFAULT 30,
  last_error TEXT,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, rfc)
);

ALTER TABLE fiscal_entities_csd ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_fiscal_entities_csd ON fiscal_entities_csd;
CREATE POLICY tenant_isolation_fiscal_entities_csd ON fiscal_entities_csd
  USING (organization_id = current_setting('app.current_organization_id', true));
