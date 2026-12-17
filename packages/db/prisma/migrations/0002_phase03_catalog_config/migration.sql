-- Fase 03 · Catálogo, salón y configuración operativa (PostgreSQL 16 + RLS)

CREATE TABLE IF NOT EXISTS categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 1,
  active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, name)
);

CREATE TABLE IF NOT EXISTS prep_areas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'cocina',
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, branch_id, name),
  FOREIGN KEY (organization_id, branch_id) REFERENCES branches(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  category_id UUID NOT NULL,
  prep_area_id UUID,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  base_price_cents INT NOT NULL CHECK (base_price_cents >= 0),
  cost_cents INT CHECK (cost_cents IS NULL OR cost_cents >= 0),
  cost_mode TEXT NOT NULL DEFAULT 'manual' CHECK (cost_mode IN ('manual', 'auto_recipe')),
  image_url TEXT,
  prep_time_minutes INT CHECK (prep_time_minutes IS NULL OR prep_time_minutes >= 0),
  allow_sell_alone BOOLEAN NOT NULL DEFAULT true,
  online_visibility TEXT NOT NULL DEFAULT 'by_category' CHECK (online_visibility IN ('by_category', 'visible', 'hidden')),
  track_stock BOOLEAN NOT NULL DEFAULT false,
  sell_without_stock BOOLEAN NOT NULL DEFAULT true,
  is_combo BOOLEAN NOT NULL DEFAULT false,
  combo_items_json JSONB NOT NULL DEFAULT '[]',
  is_favorite BOOLEAN NOT NULL DEFAULT false,
  available BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, sku),
  FOREIGN KEY (organization_id, category_id) REFERENCES categories(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  product_id UUID NOT NULL,
  name TEXT NOT NULL,
  price_delta_cents INT NOT NULL DEFAULT 0,
  FOREIGN KEY (organization_id, product_id) REFERENCES products(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS modifier_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  product_id UUID NOT NULL,
  name TEXT NOT NULL,
  required BOOLEAN NOT NULL DEFAULT false,
  min_select INT NOT NULL DEFAULT 0 CHECK (min_select >= 0),
  max_select INT NOT NULL DEFAULT 1 CHECK (max_select >= 1),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, product_id) REFERENCES products(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS modifier_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  group_id UUID NOT NULL,
  name TEXT NOT NULL,
  price_cents INT NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  available BOOLEAN NOT NULL DEFAULT true,
  FOREIGN KEY (organization_id, group_id) REFERENCES modifier_groups(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS branch_channel_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  product_id UUID NOT NULL,
  branch_id UUID NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('mesa', 'mostrador', 'domicilio', 'tienda')),
  price_cents INT NOT NULL CHECK (price_cents >= 0),
  UNIQUE (organization_id, product_id, branch_id, channel),
  FOREIGN KEY (organization_id, product_id) REFERENCES products(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, branch_id) REFERENCES branches(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS registers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL,
  name TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (organization_id, branch_id, name),
  FOREIGN KEY (organization_id, branch_id) REFERENCES branches(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS shift_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL,
  name TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  UNIQUE (organization_id, branch_id, name),
  FOREIGN KEY (organization_id, branch_id) REFERENCES branches(organization_id, id) ON DELETE CASCADE
);

ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE prep_areas ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE modifier_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE modifier_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE branch_channel_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE registers ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_configs ENABLE ROW LEVEL SECURITY;

CREATE POLICY org_isolation_categories ON categories USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
CREATE POLICY org_isolation_prep_areas ON prep_areas USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
CREATE POLICY org_isolation_products ON products USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
CREATE POLICY org_isolation_product_variants ON product_variants USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
CREATE POLICY org_isolation_modifier_groups ON modifier_groups USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
CREATE POLICY org_isolation_modifier_options ON modifier_options USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
CREATE POLICY org_isolation_branch_channel_prices ON branch_channel_prices USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
CREATE POLICY org_isolation_registers ON registers USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
CREATE POLICY org_isolation_shift_configs ON shift_configs USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
