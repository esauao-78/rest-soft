-- Fase 04 · Pedidos, rondas, comandas persistentes, correcciones e idempotencia (PostgreSQL 16 + RLS)

CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL,
  folio TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('mesa', 'mostrador', 'express', 'para_llevar', 'domicilio')),
  table_id UUID,
  table_number INT,
  guests INT NOT NULL DEFAULT 1 CHECK (guests >= 1),
  waiter_name TEXT NOT NULL,
  customer_json JSONB,
  version INT NOT NULL DEFAULT 1,
  elaboration_status TEXT NOT NULL DEFAULT 'borrador',
  payment_status TEXT NOT NULL DEFAULT 'pendiente',
  rounds_sent INT NOT NULL DEFAULT 0,
  discount_cents INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, branch_id) REFERENCES branches(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  order_id UUID NOT NULL,
  product_id TEXT NOT NULL,
  name_snapshot TEXT NOT NULL,
  unit_price_cents_snapshot INT NOT NULL CHECK (unit_price_cents_snapshot >= 0),
  quantity INT NOT NULL CHECK (quantity > 0),
  note TEXT NOT NULL DEFAULT '',
  prep_area_name TEXT NOT NULL DEFAULT 'Cocina',
  is_draft BOOLEAN NOT NULL DEFAULT true,
  round_number INT,
  elaboration_status TEXT NOT NULL DEFAULT 'borrador',
  sent_at TIMESTAMPTZ,
  canceled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  canceled_by TEXT,
  FOREIGN KEY (organization_id, order_id) REFERENCES orders(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS kitchen_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL,
  order_id UUID NOT NULL,
  round_number INT NOT NULL,
  station_name TEXT NOT NULL,
  items_json JSONB NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, order_id) REFERENCES orders(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS order_corrections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  order_id UUID NOT NULL,
  line_item_id UUID NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('cancelacion', 'correccion')),
  quantity_delta INT NOT NULL,
  amount_delta_cents INT NOT NULL,
  reason TEXT NOT NULL,
  authorized_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, order_id) REFERENCES orders(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  operation TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, operation, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_orders_org_branch_created ON orders (organization_id, branch_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tickets_org_branch_order ON kitchen_tickets (organization_id, branch_id, order_id);

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE kitchen_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;

CREATE POLICY org_isolation_orders ON orders USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
CREATE POLICY org_isolation_order_items ON order_items USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
CREATE POLICY org_isolation_kitchen_tickets ON kitchen_tickets USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
CREATE POLICY org_isolation_order_corrections ON order_corrections USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
CREATE POLICY org_isolation_idempotency ON idempotency_keys USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
