-- Fase 10 · Clientes, fidelización y reservas
-- Directorio de clientes, consentimiento/baja de campañas, puntos idempotentes y reservas con RLS.

CREATE TABLE IF NOT EXISTS customers (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  customer_group TEXT NOT NULL DEFAULT 'nuevo',
  visits_count INTEGER NOT NULL DEFAULT 0,
  last_purchase_at TIMESTAMPTZ,
  preferences TEXT NOT NULL DEFAULT '',
  credit_limit_cents INTEGER NOT NULL DEFAULT 0,
  credit_balance_cents INTEGER NOT NULL DEFAULT 0,
  points_balance INTEGER NOT NULL DEFAULT 0,
  assigned_coupons_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  consent_email BOOLEAN NOT NULL DEFAULT FALSE,
  consent_whatsapp BOOLEAN NOT NULL DEFAULT FALSE,
  consent_sms BOOLEAN NOT NULL DEFAULT FALSE,
  unsubscribed BOOLEAN NOT NULL DEFAULT FALSE,
  unsubscribed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id)
);

CREATE TABLE IF NOT EXISTS loyalty_point_ledger (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('acumulacion', 'canje', 'reversion_reembolso')),
  points_delta INTEGER NOT NULL,
  reference TEXT NOT NULL,
  event_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, event_key)
);

CREATE TABLE IF NOT EXISTS reservations (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  date_local DATE NOT NULL,
  time_local TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 90,
  party_size INTEGER NOT NULL,
  area_id TEXT NOT NULL,
  table_id TEXT,
  table_number INTEGER,
  customer_id TEXT,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('confirmada', 'lista_espera', 'llegada', 'cancelada', 'ausencia')),
  reminder_sent BOOLEAN NOT NULL DEFAULT FALSE,
  linked_order_id TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id)
);

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_point_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservations ENABLE ROW LEVEL SECURITY;

CREATE POLICY customers_tenant_isolation ON customers
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY loyalty_point_ledger_tenant_isolation ON loyalty_point_ledger
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY reservations_tenant_isolation ON reservations
  USING (organization_id = current_setting('app.current_organization_id', true));
