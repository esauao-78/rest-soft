export type WhatsAppProviderKind = 'whatsapp_cloud_api' | 'evolution_api';

export type LlmProviderKind =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'openrouter'
  | 'local_sandbox';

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
