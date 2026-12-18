-- Fase 14: Suscripciones SaaS (Stripe Billing modo prueba), planes versionados,
-- permisos de módulos por plan/sucursal, medición de consumo y panel /plataforma con MFA.

CREATE TABLE IF NOT EXISTS saas_plan_versions (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL CHECK (code IN ('basico', 'profesional', 'premium_ia')),
  version INTEGER NOT NULL DEFAULT 1,
  name TEXT NOT NULL,
  tagline TEXT NOT NULL,
  monthly_price_per_branch_cents INTEGER NOT NULL CHECK (monthly_price_per_branch_cents >= 0),
  published BOOLEAN NOT NULL DEFAULT FALSE,
  auto_overage_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  trial_days INTEGER NOT NULL DEFAULT 14,
  modules JSONB NOT NULL,
  quotas JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (code, version)
);

CREATE TABLE IF NOT EXISTS saas_coupons (
  code TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  percent_off INTEGER,
  fixed_off_cents INTEGER,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS saas_subscriptions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL UNIQUE,
  plan_code TEXT NOT NULL CHECK (plan_code IN ('basico', 'profesional', 'premium_ia')),
  plan_version_id TEXT NOT NULL REFERENCES saas_plan_versions(id),
  branch_count INTEGER NOT NULL CHECK (branch_count >= 1),
  status TEXT NOT NULL CHECK (status IN ('trialing', 'active', 'past_due', 'grace_period', 'canceled', 'expired')),
  trial_ends_at TIMESTAMPTZ,
  current_period_start TIMESTAMPTZ NOT NULL,
  current_period_end TIMESTAMPTZ NOT NULL,
  grace_period_ends_at TIMESTAMPTZ,
  coupon_code TEXT REFERENCES saas_coupons(code),
  subtotal_before_iva_cents INTEGER NOT NULL DEFAULT 0,
  discount_cents INTEGER NOT NULL DEFAULT 0,
  net_before_iva_cents INTEGER NOT NULL DEFAULT 0,
  iva_cents INTEGER NOT NULL DEFAULT 0,
  total_with_iva_cents INTEGER NOT NULL DEFAULT 0,
  proration_credit_cents INTEGER NOT NULL DEFAULT 0,
  proration_charge_cents INTEGER NOT NULL DEFAULT 0,
  last_proration_summary TEXT,
  payment_retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  stripe_customer_id TEXT NOT NULL,
  stripe_subscription_id TEXT NOT NULL,
  stripe_portal_url TEXT NOT NULL,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  canceled_at TIMESTAMPTZ,
  data_retention_until TIMESTAMPTZ,
  branch_module_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS saas_billing_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'stripe_test',
  event_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  type TEXT NOT NULL,
  amount_cents INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, event_id)
);

CREATE TABLE IF NOT EXISTS saas_platform_admins (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  mfa_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS saas_support_access_grants (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  organization_name TEXT NOT NULL,
  granted_by_admin_email TEXT NOT NULL,
  reason TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Aislamiento RLS para suscripciones y eventos de facturación por organización
ALTER TABLE saas_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_billing_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY rls_saas_subscriptions ON saas_subscriptions
  USING (
    current_setting('app.is_platform_admin', true) = 'true'
    OR organization_id = current_setting('app.current_org_id', true)
  );

CREATE POLICY rls_saas_billing_events ON saas_billing_events
  USING (
    current_setting('app.is_platform_admin', true) = 'true'
    OR organization_id = current_setting('app.current_org_id', true)
  );
