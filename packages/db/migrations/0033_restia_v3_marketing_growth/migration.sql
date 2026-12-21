-- Fases 53-57: CRM LFPDPPP, campañas correo/WhatsApp, estudio creativo IA y social (RLS).

CREATE TABLE IF NOT EXISTS marketing_consents (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  email_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  whatsapp_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  sms_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  privacy_notice_accepted_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, customer_id)
);

CREATE TABLE IF NOT EXISTS marketing_campaigns (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  name TEXT NOT NULL,
  channel TEXT NOT NULL,
  trigger_kind TEXT NOT NULL,
  max_sends_per_contact INTEGER NOT NULL DEFAULT 1,
  targeted_count INTEGER NOT NULL DEFAULT 0,
  sent_sandbox_count INTEGER NOT NULL DEFAULT 0,
  skipped_opt_out_count INTEGER NOT NULL DEFAULT 0,
  skipped_frequency_cap_count INTEGER NOT NULL DEFAULT 0,
  attributed_revenue_cents INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'borrador',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS marketing_creatives (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  source_image_url TEXT,
  headline TEXT NOT NULL,
  caption TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'borrador',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS marketing_social_posts (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  channel TEXT NOT NULL,
  creative_id TEXT,
  caption TEXT NOT NULL,
  scheduled_for TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'borrador',
  approved_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE marketing_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing_creatives ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing_social_posts ENABLE ROW LEVEL SECURITY;

CREATE POLICY rls_marketing_consents ON marketing_consents
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY rls_marketing_campaigns ON marketing_campaigns
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY rls_marketing_creatives ON marketing_creatives
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY rls_marketing_social_posts ON marketing_social_posts
  USING (organization_id = current_setting('app.current_organization_id', true));
