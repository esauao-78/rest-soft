-- Fase 11 · Tienda en línea, Carta QR por mesa y Reparto
-- Configuración de tienda/dominio, sesiones QR rotatorias, repartidores propios y conectores separados.

CREATE TABLE IF NOT EXISTS storefront_configs (
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  subdomain TEXT NOT NULL,
  custom_domain TEXT,
  custom_domain_verified BOOLEAN NOT NULL DEFAULT FALSE,
  brand_title TEXT NOT NULL,
  schedule_label TEXT NOT NULL,
  allow_scheduled_orders BOOLEAN NOT NULL DEFAULT TRUE,
  pickup_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  delivery_zones_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  connectors_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, branch_id)
);

CREATE TABLE IF NOT EXISTS table_qr_sessions (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  table_id TEXT NOT NULL,
  table_number INTEGER NOT NULL,
  token TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  validated_by_staff BOOLEAN NOT NULL DEFAULT FALSE,
  bill_requested BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id)
);

CREATE TABLE IF NOT EXISTS own_drivers (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  vehicle TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (organization_id, id)
);

CREATE TABLE IF NOT EXISTS delivery_assignments (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_folio TEXT NOT NULL,
  driver_id TEXT NOT NULL,
  driver_name TEXT NOT NULL,
  address TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('asignado', 'en_camino', 'entregado')),
  tracking_token TEXT NOT NULL UNIQUE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id)
);

ALTER TABLE storefront_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE table_qr_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE own_drivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_assignments ENABLE ROW LEVEL SECURITY;

CREATE POLICY storefront_configs_tenant_isolation ON storefront_configs
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY table_qr_sessions_tenant_isolation ON table_qr_sessions
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY own_drivers_tenant_isolation ON own_drivers
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY delivery_assignments_tenant_isolation ON delivery_assignments
  USING (organization_id = current_setting('app.current_organization_id', true));
