export type WhatsAppProviderKind = 'whatsapp_cloud_api' | 'evolution_api';

export type LlmProviderKind =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'openrouter'
  | 'elevenlabs'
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
  /** Evolution API ya envía a Restia los mensajes que llegan */
  receivesMessages?: boolean;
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
  /** Clave secreta de la app de Meta guardada: sin ella no se aceptan mensajes */
  metaAppSecretConfigured?: boolean;
  /** Identificador de la cuenta de WhatsApp Business */
  metaBusinessId?: string;
  /** Conectado con la ventana de Meta y la app de Restia, sin claves propias */
  metaViaRestia?: boolean;
  /** El número también sigue en la app de WhatsApp Business del celular */
  metaCoexistence?: boolean;
  /** Ausente si el permiso no vence */
  metaTokenExpiresAt?: string;
  /** El asistente contesta solo. Apagado, los mensajes llegan a la bandeja sin respuesta */
  autoReply?: boolean;
  /** Lo que el negocio quiere que el asistente sepa: ubicación, promociones, formas de pago… */
  knowledge?: string;
  /** Contesta con nota de voz a quien manda una nota de voz */
  voiceReplies?: boolean;
  /** Voz de ElevenLabs elegida; vacío = la primera en español de la cuenta */
  voiceId?: string;
  /** Dirección de la web para los enlaces que se envían al cliente */
  webOrigin?: string;
  /** Último mensaje de un cliente recibido desde WhatsApp */
  lastInboundAt?: string;
  updatedAt: string;
}

/** Voz disponible en la cuenta de ElevenLabs */
export interface AiVoiceOption {
  id: string;
  name: string;
  spanish: boolean;
}

/** Datos para que Meta entregue los mensajes a Restia; solo para dueño y gerente */
export interface WhatsAppReceptionSetup {
  callbackUrl: string | null;
  verifyToken: string;
}

/** Datos públicos para abrir la ventana de registro de Meta */
export interface MetaSignupOffer {
  appId: string;
  configId: string;
  graphVersion: string;
}

/** `pilot`: solo lo ve el restaurante elegido, para probar antes de que Meta apruebe la app */
export type MetaSignupMode = 'off' | 'pilot' | 'live';

export interface MetaSignupSettings {
  mode: MetaSignupMode;
  appId: string;
  configId: string;
  pilotOrganizationId: string;
}

export interface MetaSignupPlatformState extends MetaSignupSettings {
  hasAppSecret: boolean;
  callbackUrl: string | null;
  verifyToken: string;
  connectedBranches: number;
}

/** Qué conversaciones de clientes se le avisan al dueño */
export type OwnerAlertLevel = 'todas' | 'quejas' | 'ninguna';

/** Número del dueño que recibe el resumen diario y puede preguntar por el negocio */
export interface OwnerAssistantRecord {
  organizationId: string;
  branchId: string;
  /** Identificador de quien envió el código; vacío mientras no haya número */
  phone: string;
  /** A dónde se le escribe en WhatsApp */
  address: string;
  verifiedAt: string | null;
  verifiedBy: string;
  lastMessageAt: string | null;
  dailyEnabled: boolean;
  /** Hora local de la sucursal, de 0 a 23 */
  hour: number;
  alerts: OwnerAlertLevel;
  /** Plantilla aprobada por Meta para escribirle después de 24 horas sin mensajes suyos */
  templateName: string;
  templateLanguage: string;
  /** Último día cuyo resumen ya se atendió */
  lastSummaryOn?: string;
  summaryAttempts?: number;
  lastDelivery?: {
    kind: 'resumen' | 'aviso' | 'respuesta';
    ok: boolean;
    detail?: string;
    at: string;
  };
}

export interface OwnerAssistantState
  extends Pick<
    OwnerAssistantRecord,
    | 'phone'
    | 'verifiedAt'
    | 'dailyEnabled'
    | 'hour'
    | 'alerts'
    | 'templateName'
    | 'templateLanguage'
    | 'lastDelivery'
  > {
  /** Código que el dueño envía desde su celular para dar de alta su número */
  pending: { code: string; expiresAt: string; link: string | null } | null;
  /** Meta exige plantilla cuando pasan 24 horas sin mensajes del dueño */
  needsTemplate: boolean;
}

export interface UpdateOwnerAssistantInput {
  dailyEnabled?: boolean;
  hour?: number;
  alerts?: OwnerAlertLevel;
  templateName?: string;
  templateLanguage?: string;
}

/** Horas sin respuesta del equipo para que el asistente retome la conversación */
export const BOT_RESUME_HOURS = 12;

export interface WhatsAppDraftCartItem {
  productId: string;
  name: string;
  quantity: number;
  unitPriceCents: number;
  note: string;
  variantId?: string | null;
  selectedOptionIds?: string[];
}

export type WhatsAppFulfillment = 'domicilio' | 'recoleccion';

export interface ConversationMessage {
  id: string;
  conversationId: string;
  eventId: string;
  sequence: number;
  direction: 'inbound' | 'outbound';
  sender: 'customer' | 'bot' | 'human_agent';
  kind: 'text' | 'audio_transcript' | 'image_receipt' | 'audio' | 'archivo';
  content: string;
  agentRole: AiAgentRole | null;
  /** Identificador en WhatsApp de un mensaje enviado */
  providerMessageId?: string;
  /** Un mensaje largo sale en varias partes; aquí van las que siguen a la primera */
  morePartIds?: string[];
  /** Platillo cuya foto se envía en este mensaje */
  photoProductId?: string;
  /** Salió como nota de voz; `content` es lo que dice */
  spoken?: boolean;
  /** Ausente mientras se envía y en mensajes que no salieron de Restia */
  delivery?: 'enviado' | 'fallido';
  deliveryDetail?: string;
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
  /** Dirección técnica de WhatsApp a la que se responde */
  replyAddress?: string;
  pausedAt?: string;
  draftFulfillment?: WhatsAppFulfillment | null;
  draftAddress?: string;
  draftZipCode?: string;
  /** Total que vio el cliente, con envío */
  draftTotalCents?: number;
  /** Cambio o cancelación de reserva que el cliente dejó a medias */
  reservationChat?: {
    reservationId: string;
    step: 'fecha' | 'confirmar' | 'cancelar';
    proposal?: { date: string; time: string; people: number };
    tries: number;
    at: string;
  } | null;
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
