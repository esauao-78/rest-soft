-- Fase 05 · Cocina en tiempo real (KDS), notificaciones al mesero y Outbox (PostgreSQL 16 + RLS)

CREATE TABLE IF NOT EXISTS kds_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL,
  order_id UUID NOT NULL,
  order_folio TEXT NOT NULL,
  channel TEXT NOT NULL,
  table_number INT,
  round_number INT NOT NULL,
  station_name TEXT NOT NULL,
  station_kind TEXT NOT NULL CHECK (station_kind IN ('cocina', 'barra', 'postres', 'otro')),
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'en_preparacion', 'listo', 'entregado', 'cancelado')),
  version INT NOT NULL DEFAULT 1,
  items_json JSONB NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  ready_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, order_id) REFERENCES orders(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS waiter_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL,
  order_id UUID NOT NULL,
  order_folio TEXT NOT NULL,
  table_number INT,
  station_name TEXT NOT NULL,
  order_fully_ready BOOLEAN NOT NULL DEFAULT false,
  message TEXT NOT NULL,
  read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS outbox_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL,
  event_type TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'failed')),
  attempts INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_kds_org_branch_status ON kds_tickets (organization_id, branch_id, status);
CREATE INDEX IF NOT EXISTS idx_outbox_status_created ON outbox_events (status, created_at);

ALTER TABLE kds_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE waiter_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY org_isolation_kds_tickets ON kds_tickets USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
CREATE POLICY org_isolation_waiter_notifications ON waiter_notifications USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
CREATE POLICY org_isolation_outbox_events ON outbox_events USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
