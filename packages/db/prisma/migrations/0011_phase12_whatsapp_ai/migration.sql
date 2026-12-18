-- Fase 12 · WhatsApp y agentes de IA
-- Configuración cifrada por restaurante, conversaciones, mensajes deduplicados por event_id y métricas con RLS.

CREATE TABLE IF NOT EXISTS whatsapp_configs (
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  whatsapp_provider TEXT NOT NULL CHECK (whatsapp_provider IN ('whatsapp_cloud_api', 'evolution_api')),
  llm_provider TEXT NOT NULL CHECK (llm_provider IN ('gemini', 'openai', 'local_sandbox')),
  phone_number TEXT NOT NULL,
  encrypted_secret TEXT NOT NULL,
  secret_fingerprint TEXT NOT NULL,
  schedule_label TEXT NOT NULL,
  personality TEXT NOT NULL,
  monthly_budget_cents INTEGER NOT NULL DEFAULT 50000,
  spent_month_cents INTEGER NOT NULL DEFAULT 0,
  daily_message_limit INTEGER NOT NULL DEFAULT 500,
  provider_compliance_notice TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, branch_id)
);

CREATE TABLE IF NOT EXISTS whatsapp_conversations (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  bot_paused BOOLEAN NOT NULL DEFAULT FALSE,
  human_owner_name TEXT,
  draft_cart_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  draft_subtotal_cents INTEGER NOT NULL DEFAULT 0,
  awaiting_confirmation BOOLEAN NOT NULL DEFAULT FALSE,
  confirmed_order_id TEXT,
  confirmed_order_folio TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id)
);

CREATE TABLE IF NOT EXISTS whatsapp_messages (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  sequence_num INTEGER NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  sender TEXT NOT NULL CHECK (sender IN ('customer', 'bot', 'human_agent')),
  kind TEXT NOT NULL CHECK (kind IN ('text', 'audio_transcript', 'image_receipt')),
  content TEXT NOT NULL,
  agent_role TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, event_id),
  FOREIGN KEY (organization_id, conversation_id)
    REFERENCES whatsapp_conversations (organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ai_usage_metrics (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  agent_role TEXT NOT NULL,
  llm_provider TEXT NOT NULL,
  tokens_used INTEGER NOT NULL DEFAULT 0,
  estimated_cost_cents INTEGER NOT NULL DEFAULT 0,
  tool_calls_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id)
);

ALTER TABLE whatsapp_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_usage_metrics ENABLE ROW LEVEL SECURITY;

CREATE POLICY whatsapp_configs_tenant_isolation ON whatsapp_configs
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY whatsapp_conversations_tenant_isolation ON whatsapp_conversations
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY whatsapp_messages_tenant_isolation ON whatsapp_messages
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY ai_usage_metrics_tenant_isolation ON ai_usage_metrics
  USING (organization_id = current_setting('app.current_organization_id', true));
