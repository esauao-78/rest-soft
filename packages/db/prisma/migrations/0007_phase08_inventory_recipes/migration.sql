-- Fase 08 · Recetas, proveedores e inventario
-- Ingredientes (g/ml/pza), subrecetas sin ciclos, fichas técnicas, proveedores,
-- compras/devoluciones con costo promedio ponderado, traspasos y kardex con RLS.

CREATE TABLE IF NOT EXISTS inventory_ingredients (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  base_unit TEXT NOT NULL CHECK (base_unit IN ('g', 'ml', 'pza')),
  on_hand_base_qty INTEGER NOT NULL DEFAULT 0,
  reserved_base_qty INTEGER NOT NULL DEFAULT 0 CHECK (reserved_base_qty >= 0),
  min_stock_base_qty INTEGER NOT NULL DEFAULT 0 CHECK (min_stock_base_qty >= 0),
  avg_cost_per_major_unit_cents INTEGER NOT NULL DEFAULT 0 CHECK (avg_cost_per_major_unit_cents >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id)
);

CREATE TABLE IF NOT EXISTS sub_recipes (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  yield_base_qty INTEGER NOT NULL CHECK (yield_base_qty > 0),
  yield_unit TEXT NOT NULL CHECK (yield_unit IN ('g', 'ml', 'pza')),
  yield_percent INTEGER NOT NULL DEFAULT 100 CHECK (yield_percent BETWEEN 1 AND 100),
  lines_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id)
);

CREATE TABLE IF NOT EXISTS product_recipes (
  organization_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  requires_preparation BOOLEAN NOT NULL DEFAULT TRUE,
  yield_percent INTEGER NOT NULL DEFAULT 100 CHECK (yield_percent BETWEEN 1 AND 100),
  lines_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  computed_cost_cents INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, product_id)
);

CREATE TABLE IF NOT EXISTS suppliers (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  rfc TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  balance_cents INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id)
);

CREATE TABLE IF NOT EXISTS inventory_purchases (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('compra', 'devolucion')),
  supplier_id TEXT NOT NULL,
  supplier_name TEXT NOT NULL,
  invoice_ref TEXT NOT NULL,
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  paid_cents INTEGER NOT NULL DEFAULT 0 CHECK (paid_cents >= 0),
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, supplier_id)
    REFERENCES suppliers (organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS inventory_movements (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  ingredient_id TEXT NOT NULL,
  ingredient_name TEXT NOT NULL,
  type TEXT NOT NULL,
  delta_on_hand_base INTEGER NOT NULL DEFAULT 0,
  delta_reserved_base INTEGER NOT NULL DEFAULT 0,
  unit_cost_per_major_cents INTEGER NOT NULL DEFAULT 0,
  reference TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id)
);

ALTER TABLE inventory_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE sub_recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_movements ENABLE ROW LEVEL SECURITY;

CREATE POLICY inventory_ingredients_tenant_isolation ON inventory_ingredients
  USING (organization_id = current_setting('app.current_organization_id', true));

CREATE POLICY sub_recipes_tenant_isolation ON sub_recipes
  USING (organization_id = current_setting('app.current_organization_id', true));

CREATE POLICY product_recipes_tenant_isolation ON product_recipes
  USING (organization_id = current_setting('app.current_organization_id', true));

CREATE POLICY suppliers_tenant_isolation ON suppliers
  USING (organization_id = current_setting('app.current_organization_id', true));

CREATE POLICY inventory_purchases_tenant_isolation ON inventory_purchases
  USING (organization_id = current_setting('app.current_organization_id', true));

CREATE POLICY inventory_movements_tenant_isolation ON inventory_movements
  USING (organization_id = current_setting('app.current_organization_id', true));
