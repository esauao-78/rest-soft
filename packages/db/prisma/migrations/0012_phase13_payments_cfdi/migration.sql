-- Fase 13: Pagos del restaurante (Mercado Pago sandbox) y Facturación CFDI 4.0 (PAC pruebas)
-- Aislamiento multiempresa con claves compuestas y Row Level Security (RLS).

CREATE TABLE IF NOT EXISTS merchant_payment_configs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'mercadopago',
  mode TEXT NOT NULL DEFAULT 'sandbox',
  merchant_account_id TEXT NOT NULL,
  access_token_encrypted TEXT,
  webhook_secret_encrypted TEXT,
  enabled_channels JSONB NOT NULL DEFAULT '["payment_link","storefront","qr_table"]'::jsonb,
  physical_terminal_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  terminal_model TEXT NOT NULL DEFAULT '',
  terminal_contract_ref TEXT NOT NULL DEFAULT '',
  terminal_api_compatible BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, branch_id, provider)
);

CREATE TABLE IF NOT EXISTS payment_intents (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_folio TEXT NOT NULL,
  channel TEXT NOT NULL,
  merchant_account_id TEXT NOT NULL,
  external_reference TEXT NOT NULL,
  hosted_checkout_url TEXT NOT NULL,
  qr_code_data TEXT,
  expected_amount_cents INTEGER NOT NULL CHECK (expected_amount_cents > 0),
  currency TEXT NOT NULL DEFAULT 'MXN',
  status TEXT NOT NULL DEFAULT 'pending',
  provider_payment_id TEXT,
  browser_return_status TEXT,
  browser_returned_at TIMESTAMPTZ,
  cash_payment_id TEXT,
  reconciled_at TIMESTAMPTZ,
  refunded_amount_cents INTEGER NOT NULL DEFAULT 0,
  chargeback_reason TEXT,
  last_event_sequence INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, external_reference)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_intents_provider_payment_unique
  ON payment_intents (organization_id, provider_payment_id)
  WHERE provider_payment_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS payment_webhook_inbox (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'mercadopago',
  event_id TEXT NOT NULL,
  provider_payment_id TEXT NOT NULL,
  external_reference TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_sequence INTEGER NOT NULL DEFAULT 0,
  signature_valid BOOLEAN NOT NULL,
  outcome TEXT NOT NULL,
  detail TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, provider, event_id)
);

CREATE TABLE IF NOT EXISTS cfdi_taxpayer_configs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  pac_provider TEXT NOT NULL DEFAULT 'sw_sapien_sandbox',
  environment TEXT NOT NULL DEFAULT 'sandbox',
  fiscal_validation_approved BOOLEAN NOT NULL DEFAULT FALSE,
  issuer_rfc TEXT NOT NULL,
  issuer_legal_name TEXT NOT NULL,
  issuer_regimen_fiscal TEXT NOT NULL,
  issuer_postal_code TEXT NOT NULL,
  csd_certificate_serial TEXT NOT NULL,
  csd_valid_from TIMESTAMPTZ NOT NULL,
  csd_valid_until TIMESTAMPTZ NOT NULL,
  csd_rotation_due_at TIMESTAMPTZ NOT NULL,
  csd_bundle_encrypted TEXT,
  pac_credentials_encrypted TEXT,
  self_invoice_window_hours INTEGER NOT NULL DEFAULT 72,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, branch_id)
);

CREATE TABLE IF NOT EXISTS cfdi_invoices (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('restaurant_to_guest', 'saas_to_restaurant')),
  invoice_kind TEXT NOT NULL CHECK (invoice_kind IN ('individual', 'global', 'sustitucion')),
  status TEXT NOT NULL CHECK (status IN ('timbrado', 'pendiente_verificacion_pac', 'cancelado', 'sustituido')),
  uuid TEXT,
  pac_request_id TEXT NOT NULL,
  pac_provider TEXT NOT NULL,
  series TEXT NOT NULL,
  folio TEXT NOT NULL,
  issuer_rfc TEXT NOT NULL,
  issuer_name TEXT NOT NULL,
  recipient_rfc TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  recipient_postal_code TEXT NOT NULL,
  recipient_regimen_fiscal TEXT NOT NULL,
  uso_cfdi TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'MXN',
  payment_form TEXT NOT NULL,
  subtotal_cents INTEGER NOT NULL CHECK (subtotal_cents >= 0),
  iva_cents INTEGER NOT NULL CHECK (iva_cents >= 0),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  xml_content TEXT NOT NULL,
  pdf_summary_text TEXT NOT NULL,
  substitutes_uuid TEXT,
  substituted_by_invoice_id TEXT,
  cancellation_reason TEXT,
  cancelled_at TIMESTAMPTZ,
  global_periodicity TEXT,
  pac_attempts INTEGER NOT NULL DEFAULT 1,
  last_pac_message TEXT NOT NULL DEFAULT '',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, pac_request_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cfdi_invoices_uuid_unique
  ON cfdi_invoices (organization_id, uuid)
  WHERE uuid IS NOT NULL;

CREATE TABLE IF NOT EXISTS cfdi_invoice_orders (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  invoice_id TEXT NOT NULL REFERENCES cfdi_invoices(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL,
  ticket_token TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Un ticket pagado solo puede pertenecer a una factura activa (individual o global) a la vez
CREATE UNIQUE INDEX IF NOT EXISTS idx_cfdi_invoice_orders_active_unique
  ON cfdi_invoice_orders (organization_id, order_id)
  WHERE is_active = TRUE;

-- Habilitar Row Level Security (RLS) por organización
ALTER TABLE merchant_payment_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_webhook_inbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE cfdi_taxpayer_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE cfdi_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE cfdi_invoice_orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY rls_merchant_payment_configs ON merchant_payment_configs
  USING (organization_id = current_setting('app.current_org_id', true));

CREATE POLICY rls_payment_intents ON payment_intents
  USING (organization_id = current_setting('app.current_org_id', true));

CREATE POLICY rls_payment_webhook_inbox ON payment_webhook_inbox
  USING (organization_id = current_setting('app.current_org_id', true));

CREATE POLICY rls_cfdi_taxpayer_configs ON cfdi_taxpayer_configs
  USING (organization_id = current_setting('app.current_org_id', true));

CREATE POLICY rls_cfdi_invoices ON cfdi_invoices
  USING (organization_id = current_setting('app.current_org_id', true));

CREATE POLICY rls_cfdi_invoice_orders ON cfdi_invoice_orders
  USING (organization_id = current_setting('app.current_org_id', true));
