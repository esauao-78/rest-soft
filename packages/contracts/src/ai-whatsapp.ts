export type WhatsAppProviderKind = 'whatsapp_cloud_api' | 'evolution_api';

export type LlmProviderKind =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'openrouter'
  | 'local_sandbox';

/** Servicios de IA cuya clave se puede guardar */
export type AiProviderId = 'openrouter' | 'anthropic' | 'elevenlabs';
export const AI_PROVIDERS: AiProviderId[] = ['openrouter', 'anthropic', 'elevenlabs'];
export const AI_PROVIDER_LABELS: Record<AiProviderId, string> = {
  openrouter: 'OpenRouter',
  anthropic: 'Anthropic',
  elevenlabs: 'ElevenLabs',
};

export type AiModelId = 'claude-opus-5-6' | 'claude-sonnet-5-6' | 'claude-haiku-5-5';
/** Precio en USD por millón de tokens, para estimar el costo */
export const AI_MODELS: Array<{
  id: AiModelId;
  openRouterId: string;
  label: string;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
}> = [
  {
    id: 'claude-opus-5-6',
    openRouterId: 'anthropic/claude-opus-5.6',
    label: 'Claude Opus 5.6 (mayor calidad)',
    inputUsdPerMillion: 4,
    outputUsdPerMillion: 20,
  },
  {
    id: 'claude-sonnet-5-6',
    openRouterId: 'anthropic/claude-sonnet-5.6',
    label: 'Claude Sonnet 5.6 (intermedio)',
    inputUsdPerMillion: 2,
    outputUsdPerMillion: 10,
  },
  {
    id: 'claude-haiku-5-5',
    openRouterId: 'anthropic/claude-haiku-5.5',
    label: 'Claude Haiku 5.5 (más económico)',
    inputUsdPerMillion: 0.1,
    outputUsdPerMillion: 0.5,
  },
];

/** Quién paga la respuesta: créditos del plan (Restia) o la clave del negocio */
export type AiKeySource = 'restia' | 'propia';

export interface AiProviderKeyInfo {
  provider: AiProviderId;
  configured: boolean;
  /** Solo los últimos 4 caracteres */
  masked: string;
}

export interface AiAccountState {
  keys: AiProviderKeyInfo[];
  creditsUsed: number;
  creditsQuota: number;
  /** null = la IA no puede responder hasta agregar una clave o créditos */
  activeSource: AiKeySource | null;
  /** true = respuestas de ejemplo en desarrollo local, sin proveedor real */
  simulated: boolean;
}

export interface AiPlatformState {
  keys: AiProviderKeyInfo[];
  model: AiModelId;
}

export type AiAgentRole =
  | 'recepcion'
  | 'gerencia'
  | 'compras'
  | 'marketing'
  | 'auditoria';

export const AI_AGENT_ROLE_LABELS: Record<AiAgentRole, string> = {
  recepcion: 'Recepción (WhatsApp)',
  gerencia: 'Gerencia (Propietario)',
  compras: 'Compras (Borrador)',
  marketing: 'Marketing (Aprobación previa)',
  auditoria: 'Auditoría (Alertas y evidencia)',
};

export type WhatsAppQrConnectionStatus =
  | 'disconnected'
  | 'qr_ready'
  | 'connected'
  | 'expired';

export interface WhatsAppQrSession {
  instanceName: string;
  status: WhatsAppQrConnectionStatus;
  qrPayload: string | null;
  /** Imagen QR real en base64 devuelta por Evolution API (data:image/png;base64,...) */
  qrImageBase64?: string | null;
  /** Modo de conexión: 'evolution_live' si EVOLUTION_API_URL está configurada, o 'sandbox' */
  mode?: 'evolution_live' | 'sandbox';
  pairingCode: string | null;
  connectedPhone: string | null;
  connectedDeviceLabel: string | null;
  expiresAt: string | null;
  connectedAt: string | null;
  updatedAt: string;
}

export interface WhatsAppBotConfig {
  organizationId: string;
  branchId: string;
  whatsappProvider: WhatsAppProviderKind;
  llmProvider: LlmProviderKind;
  phoneNumber: string;
  /** Solo huella de secreto cifrado; jamás exponer secreto en claro */
  secretFingerprint: string;
  scheduleLabel: string;
  personality: string;
  monthlyBudgetCents: number;
  spentMonthCents: number;
  dailyMessageLimit: number;
  /** Aviso de verificación de licencia/requisitos Evolution API + WhatsApp Cloud API */
  providerComplianceNotice: string;
  /** Estado de vinculación por código QR (Evolution API / WhatsApp Web) */
  qrSession?: WhatsAppQrSession;
  /** Datos de la API oficial de Meta; el token se guarda cifrado aparte */
  metaPhoneNumberId?: string;
  metaTemplateName?: string;
  metaTemplateLanguage?: string;
  metaTokenConfigured?: boolean;
  updatedAt: string;
}

export interface WhatsAppDraftCartItem {
  productId: string;
  name: string;
  quantity: number;
  unitPriceCents: number;
  note: string;
}

export interface ConversationMessage {
  id: string;
  conversationId: string;
  eventId: string;
  sequence: number;
  direction: 'inbound' | 'outbound';
  sender: 'customer' | 'bot' | 'human_agent';
  kind: 'text' | 'audio_transcript' | 'image_receipt';
  content: string;
  agentRole: AiAgentRole | null;
  createdAt: string;
}

export interface WhatsAppConversation {
  id: string;
  organizationId: string;
  branchId: string;
  customerPhone: string;
  customerName: string;
  /** true = humano tomó control; el bot DEJA de responder */
  botPaused: boolean;
  humanOwnerName: string | null;
  draftCart: WhatsAppDraftCartItem[];
  draftSubtotalCents: number;
  awaitingConfirmation: boolean;
  confirmedOrderId: string | null;
  confirmedOrderFolio: string | null;
  messages: ConversationMessage[];
  updatedAt: string;
}

export interface AiUsageMetric {
  id: string;
  organizationId: string;
  branchId: string;
  agentRole: AiAgentRole;
  llmProvider: LlmProviderKind;
  tokensUsed: number;
  estimatedCostCents: number;
  toolCalls: string[];
  /** Ausente en registros simulados, que no consumen créditos */
  keySource?: AiKeySource;
  createdAt: string;
}

export interface SpecialistAgentResponse {
  agentRole: AiAgentRole;
  summary: string;
  requiresHumanApproval: boolean;
  dataPoints: Array<{ label: string; value: string }>;
  alerts: string[];
  toolCallsUsed: string[];
  llmProviderUsed: LlmProviderKind;
  estimatedCostCents: number;
}
