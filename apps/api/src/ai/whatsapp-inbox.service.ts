import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import type {
  ConversationMessage,
  SessionContext,
  WhatsAppBotConfig,
  WhatsAppConversation,
  WhatsAppReceptionSetup,
} from '@mesa-norte/contracts';
import * as crypto from 'node:crypto';
import { whatsappPhoto } from '../commerce/product-photo';
import { decryptValue, encryptValue } from '../common/data-cipher';
import {
  metaAppSecretKey,
  metaGraphUrl,
  metaTokenKey,
  type IncomingMedia,
  whatsappNumber,
  WhatsappSenderService,
} from '../notifications/whatsapp-sender.service';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { AiWhatsappService, type InboundMedia } from './ai-whatsapp.service';
import { imageMime, VoiceService } from './voice.service';
import { AutomationsService } from '../crm/automations.service';
import { MessageCampaignsService } from '../crm/message-campaigns.service';
import { ReservationChatService } from '../crm/reservation-chat.service';
import { OwnerAssistantService } from './owner-assistant.service';

const hookKey = (branchId: string) => `whatsapp-hook:${branchId}`;
/** Un mensaje más viejo se guarda, pero contestarlo confundiría al cliente */
const LATE_MS = 30 * 60_000;
const DAY_MS = 86_400_000;
const RETRY_REGISTER_MS = 60_000;
const TIMEOUT_MS = 10_000;

interface IncomingMessage {
  id: string;
  /** Identificador al que se responde */
  address: string;
  /** Teléfono visible; vacío si el cliente lo oculta */
  phone: string;
  name: string;
  kind: ConversationMessage['kind'];
  content: string;
  sentAtMs: number;
  /** Nota de voz o imagen que se puede bajar */
  media?: IncomingMedia & { type: 'voz' | 'imagen' };
}

type Json = Record<string, unknown>;
const obj = (value: unknown): Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {};
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(obj) : []);
const str = (value: unknown): string => (typeof value === 'string' ? value : '');

const safeEqual = (a: string, b: string) => {
  const digest = (value: string) => crypto.createHash('sha256').update(value).digest();
  return crypto.timingSafeEqual(digest(a), digest(b));
};

const location = (value: Json) => {
  const place = [str(value.name), str(value.address)].filter(Boolean).join(', ');
  const lat = value.latitude ?? value.degreesLatitude;
  const lng = value.longitude ?? value.degreesLongitude;
  return `Mi ubicación: ${place ? `${place} ` : ''}https://maps.google.com/?q=${lat},${lng}`;
};

/** Contenido de un mensaje de la API de Meta; null si no pide respuesta */
function readMetaContent(
  message: Json,
): Pick<IncomingMessage, 'kind' | 'content' | 'media'> | null {
  const type = str(message.type);
  const part = obj(message[type]);
  switch (type) {
    case 'text':
      return { kind: 'text', content: str(part.body) };
    case 'button':
      return { kind: 'text', content: str(part.text) };
    case 'interactive':
      return {
        kind: 'text',
        content: str(obj(part.button_reply).title) || str(obj(part.list_reply).title),
      };
    case 'location':
      return { kind: 'text', content: location(part) };
    case 'audio':
      return { kind: 'audio', content: '[Nota de voz]', media: { type: 'voz', id: str(part.id) } };
    case 'image':
      return {
        kind: 'archivo',
        content: `[Imagen] ${str(part.caption)}`.trim(),
        media: { type: 'imagen', id: str(part.id) },
      };
    case 'video':
      return { kind: 'archivo', content: `[Video] ${str(part.caption)}`.trim() };
    case 'document':
      return { kind: 'archivo', content: `[Documento] ${str(part.filename)}`.trim() };
    default:
      return null;
  }
}

/** Contenido de un mensaje de Evolution API; null si no pide respuesta */
function readEvolutionContent(raw: Json): Pick<IncomingMessage, 'kind' | 'content'> | null {
  let message = raw;
  for (const wrapper of [
    'ephemeralMessage',
    'viewOnceMessage',
    'viewOnceMessageV2',
    'documentWithCaptionMessage',
  ]) {
    const inner = obj(obj(message[wrapper]).message);
    if (Object.keys(inner).length > 0) message = inner;
  }
  const text =
    str(message.conversation) ||
    str(obj(message.extendedTextMessage).text) ||
    str(obj(message.buttonsResponseMessage).selectedDisplayText) ||
    str(obj(message.templateButtonReplyMessage).selectedDisplayText) ||
    str(obj(message.listResponseMessage).title);
  if (text) return { kind: 'text', content: text };
  if (message.audioMessage) return { kind: 'audio', content: '[Nota de voz]' };
  if (message.locationMessage) {
    return { kind: 'text', content: location(obj(message.locationMessage)) };
  }
  for (const [key, label] of [
    ['imageMessage', 'Imagen'],
    ['videoMessage', 'Video'],
    ['documentMessage', 'Documento'],
  ] as const) {
    if (!message[key]) continue;
    const part = obj(message[key]);
    return {
      kind: 'archivo',
      content: `[${label}] ${str(part.caption) || str(part.fileName)}`.trim(),
    };
  }
  return null;
}

/**
 * Entrada y salida de WhatsApp: recibe los avisos de Meta y de Evolution API, se los pasa al
 * asistente y entrega la respuesta al cliente.
 */
@Injectable()
export class WhatsappInboxService {
  private readonly logger = new Logger(WhatsappInboxService.name);
  private readonly lastRegister = new Map<string, number>();
  private readonly outbox = new Map<string, Promise<void>>();

  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(AiWhatsappService) private readonly assistant: AiWhatsappService,
    @Inject(WhatsappSenderService) private readonly sender: WhatsappSenderService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
    @Inject(VoiceService) private readonly voice: VoiceService,
    @Inject(OwnerAssistantService) private readonly owner: OwnerAssistantService,
    @Inject(AutomationsService) private readonly automations: AutomationsService,
    @Inject(ReservationChatService) private readonly reservations: ReservationChatService,
    @Inject(MessageCampaignsService) private readonly campaigns: MessageCampaignsService,
  ) {}

  // ---------- Claves ----------

  readSecret(name: string): string | null {
    const stored = this.store.getRawDatabase().encryptedProviderSecrets?.[name];
    if (!stored) return null;
    try {
      return decryptValue('providers', stored);
    } catch {
      return null;
    }
  }

  /** Clave de la dirección a la que WhatsApp avisa; se crea la primera vez */
  hookToken(branchId: string): string {
    const saved = this.readSecret(hookKey(branchId));
    if (saved) return saved;
    const token = crypto.randomBytes(24).toString('hex');
    const secrets = (this.store.getRawDatabase().encryptedProviderSecrets ??= {});
    secrets[hookKey(branchId)] = encryptValue('providers', token);
    this.store.persistAndAudit();
    return token;
  }

  private assertToken(branchId: string, token: string): void {
    const saved = this.readSecret(hookKey(branchId));
    if (!saved || !token || !safeEqual(saved, token)) {
      throw new ForbiddenException('Aviso no autorizado.');
    }
  }

  receptionSetup(branchId: string, apiOrigin: string | null): WhatsAppReceptionSetup {
    return {
      callbackUrl: apiOrigin
        ? `${apiOrigin}/api/v1/webhooks/whatsapp/meta/${encodeURIComponent(branchId)}`
        : null,
      verifyToken: this.hookToken(branchId),
    };
  }

  // ---------- Meta ----------

  verifyMeta(branchId: string, mode: string, token: string, challenge: string): string {
    this.assertToken(branchId, token);
    if (mode !== 'subscribe' || !/^[\w.-]{1,200}$/.test(challenge)) {
      throw new BadRequestException('Verificación no válida.');
    }
    return challenge;
  }

  receiveMeta(branchId: string, rawBody: Buffer | undefined, signature: string, body: unknown): void {
    this.assertMetaSignature(branchId, rawBody, signature);
    const organizationId =
      this.store.getRawDatabase().whatsappConfigByBranch[branchId]?.organizationId;
    if (!organizationId) return;
    this.readMetaBody(body, (phoneNumberId) => this.metaConfig(organizationId, phoneNumberId));
  }

  /** Comprueba que el aviso lo firmó Meta con la clave guardada con ese nombre */
  assertMetaSignature(owner: string, rawBody: Buffer | undefined, signature: string): void {
    const appSecret = this.readSecret(metaAppSecretKey(owner));
    if (!appSecret || !rawBody) throw new ForbiddenException('Aviso no autorizado.');
    const expected = `sha256=${crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
    if (!safeEqual(expected, signature)) throw new ForbiddenException('Aviso no autorizado.');
  }

  /** Cuentas de WhatsApp Business que retiraron el permiso */
  removedAccounts(body: unknown): string[] {
    return list(obj(body).entry).flatMap((entry) =>
      list(entry.changes).flatMap((change) => {
        const value = obj(change.value);
        if (change.field !== 'account_update' || value.event !== 'PARTNER_REMOVED') return [];
        const id = str(obj(value.waba_info).waba_id) || str(entry.id);
        return id ? [id] : [];
      }),
    );
  }

  /** Reparte los mensajes de un aviso ya comprobado entre los números que atiende Restia */
  readMetaBody(
    body: unknown,
    find: (phoneNumberId: string) => WhatsAppBotConfig | null | undefined,
  ): void {
    for (const entry of list(obj(body).entry)) {
      for (const change of list(entry.changes)) {
        if (change.field !== 'messages' && change.field !== 'smb_message_echoes') continue;
        const value = obj(change.value);
        const cfg = find(str(obj(value.metadata).phone_number_id));
        if (!cfg) continue;
        if (change.field === 'smb_message_echoes') {
          this.readEchoes(cfg, list(value.message_echoes));
          continue;
        }
        for (const status of list(value.statuses)) this.applyStatus(cfg, status);
        const contacts = list(value.contacts);
        for (const message of list(value.messages)) {
          const content = readMetaContent(message);
          const from = str(message.from);
          const userId = str(message.from_user_id);
          if (!content || !str(message.id) || !(from || userId)) continue;
          const contact =
            contacts.find((c) => (from && c.wa_id === from) || (userId && c.user_id === userId)) ??
            contacts[0];
          const profile = obj(contact?.profile);
          this.accept(cfg, {
            ...content,
            id: str(message.id),
            address: from ? (whatsappNumber(from) ?? from) : userId,
            phone: from,
            name: str(profile.name) || str(profile.username),
            sentAtMs: Number(message.timestamp) * 1000,
          });
        }
      }
    }
  }

  /** Mensajes que el equipo escribió desde el celular del negocio */
  private readEchoes(cfg: WhatsAppBotConfig, echoes: Json[]): void {
    for (const echo of echoes) {
      const content = readMetaContent(echo);
      const to = str(echo.to);
      if (!content || !to || !str(echo.id)) continue;
      this.acceptFromPhone(cfg, {
        ...content,
        id: str(echo.id),
        address: to,
        phone: to,
        name: '',
        sentAtMs: Number(echo.timestamp) * 1000,
      });
    }
  }

  /** Una app de Meta puede atender varias sucursales del mismo negocio */
  private metaConfig(organizationId: string, phoneNumberId: string): WhatsAppBotConfig | null {
    if (!phoneNumberId) return null;
    return (
      Object.values(this.store.getRawDatabase().whatsappConfigByBranch).find(
        (cfg) =>
          cfg.organizationId === organizationId &&
          cfg.whatsappProvider === 'whatsapp_cloud_api' &&
          cfg.metaPhoneNumberId === phoneNumberId,
      ) ?? null
    );
  }

  /** Meta acepta el envío y avisa después si se entregó, se leyó o falló */
  private applyStatus(cfg: WhatsAppBotConfig, status: Json): void {
    const id = str(status.id);
    this.campaigns.status(cfg.organizationId, cfg.branchId, id, str(status.status));
    if (status.status !== 'failed') return;
    const conversations =
      this.store.getRawDatabase().whatsappConversationsByBranch[cfg.branchId] ?? [];
    for (const conv of conversations) {
      const message = conv.messages.find(
        (m) => m.providerMessageId === id || m.morePartIds?.includes(id),
      );
      if (!message) continue;
      message.delivery = 'fallido';
      message.deliveryDetail = 'WhatsApp no pudo entregarlo.';
      this.store.persistAndAudit();
      return;
    }
  }

  /** Comprueba el número y pide a Meta que mande sus mensajes a Restia */
  async activateMeta(
    organizationId: string,
    branchId: string,
    apiOrigin: string | null,
    actor: { userId: string; fullName: string },
  ): Promise<{ phone: string; name: string }> {
    const cfg = this.assistant.getOrInitConfig(organizationId, branchId);
    const token = this.readSecret(metaTokenKey(branchId));
    if (!token || !cfg.metaPhoneNumberId || !cfg.metaAppSecretConfigured || !cfg.metaBusinessId) {
      throw new BadRequestException(
        'Guarda primero el token, la clave secreta de la app y los dos identificadores de Meta.',
      );
    }
    const setup = this.receptionSetup(branchId, apiOrigin);
    if (!setup.callbackUrl) {
      throw new BadRequestException('Restia necesita una dirección pública para recibir mensajes.');
    }
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const number = await this.askMeta(
      `${metaGraphUrl(cfg.metaPhoneNumberId)}?fields=display_phone_number,verified_name`,
      { headers },
      'Meta no reconoció el número. Revisa el token y el identificador del número.',
    );
    await this.askMeta(
      metaGraphUrl(`${cfg.metaBusinessId}/subscribed_apps`),
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          override_callback_uri: setup.callbackUrl,
          verify_token: setup.verifyToken,
        }),
      },
      'Meta no activó la entrega de mensajes. Revisa el identificador de la cuenta de WhatsApp Business y que hayas pegado la dirección y la clave en tu app de Meta.',
    );
    cfg.whatsappProvider = 'whatsapp_cloud_api';
    if (str(number.display_phone_number)) cfg.phoneNumber = str(number.display_phone_number);
    cfg.updatedAt = new Date().toISOString();
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'whatsapp.meta.activated',
      targetType: 'whatsapp_config',
      targetId: branchId,
      reason: 'Recepción de mensajes de WhatsApp activada con Meta.',
    });
    return { phone: str(number.display_phone_number), name: str(number.verified_name) };
  }

  async askMeta(url: string, init: RequestInit, problem: string): Promise<Json> {
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new ConflictException('Meta no respondió. Intenta de nuevo en un momento.');
    }
    const data = obj(await res.json().catch(() => null));
    if (res.ok) return data;
    const code = Number(obj(data.error).code);
    this.logger.warn(`Meta rechazó la activación (${res.status}, código ${code || 'sin código'})`);
    throw new ConflictException(`${problem}${code ? ` (código ${code} de Meta)` : ''}`);
  }

  // ---------- Evolution API ----------

  /** Pide a Evolution que avise a Restia de cada mensaje. Nunca lanza */
  async registerEvolution(
    branchId: string,
    instanceName: string,
    apiOrigin: string | null,
  ): Promise<boolean> {
    const evo = this.assistant.getEvolutionCredentials();
    if (!evo || !apiOrigin) return false;
    const url = `${apiOrigin}/api/v1/webhooks/whatsapp/evolution/${encodeURIComponent(branchId)}/${this.hookToken(branchId)}`;
    try {
      const res = await fetch(`${evo.baseUrl}/webhook/set/${encodeURIComponent(instanceName)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: evo.apiKey },
        body: JSON.stringify({
          webhook: {
            enabled: true,
            url,
            byEvents: false,
            base64: false,
            events: ['MESSAGES_UPSERT', 'CONNECTION_UPDATE'],
          },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) this.logger.warn(`Evolution no aceptó la dirección de avisos (${res.status})`);
      return res.ok;
    } catch (error) {
      this.logger.warn(`Evolution no respondió al registrar avisos: ${(error as Error).name}`);
      return false;
    }
  }

  /** Los celulares vinculados antes de que Restia recibiera mensajes se activan solos */
  async ensureEvolution(branchId: string, apiOrigin: string | null): Promise<void> {
    const qr = this.store.getRawDatabase().whatsappConfigByBranch[branchId]?.qrSession;
    if (!qr || qr.mode !== 'evolution_live' || qr.status !== 'connected' || qr.receivesMessages) {
      return;
    }
    if (Date.now() - (this.lastRegister.get(branchId) ?? 0) < RETRY_REGISTER_MS) return;
    this.lastRegister.set(branchId, Date.now());
    if (await this.registerEvolution(branchId, qr.instanceName, apiOrigin)) {
      qr.receivesMessages = true;
      this.store.persistAndAudit();
    }
  }

  receiveEvolution(branchId: string, token: string, payload: unknown): void {
    this.assertToken(branchId, token);
    const cfg = this.store.getRawDatabase().whatsappConfigByBranch[branchId];
    const body = obj(payload);
    const qr = cfg?.qrSession;
    if (!cfg || !qr || cfg.whatsappProvider !== 'evolution_api') return;
    if (body.instance !== qr.instanceName) return;

    const event = str(body.event).toLowerCase().replace(/[_-]/g, '.');
    if (event === 'connection.update') {
      this.applyConnection(cfg, obj(body.data), str(body.sender));
      return;
    }
    if (event !== 'messages.upsert') return;
    const messages = Array.isArray(body.data) ? list(body.data) : [obj(body.data)];
    for (const data of messages) {
      const key = obj(data.key);
      const jids = [key.remoteJid, key.remoteJidAlt, key.senderPn].map(str).filter(Boolean);
      const phoneJid = jids.find((jid) => jid.endsWith('@s.whatsapp.net'));
      const address = phoneJid ?? jids.find((jid) => jid.endsWith('@lid'));
      // Grupos, estados y canales no son clientes escribiendo al negocio
      if (!address || jids.some((jid) => /@(g\.us|broadcast|newsletter)$/.test(jid))) continue;
      const content = readEvolutionContent(obj(data.message));
      const id = str(key.id);
      if (!content || !id) continue;
      const mediaType =
        content.kind === 'audio'
          ? 'voz'
          : content.content.startsWith('[Imagen]') && content.kind === 'archivo'
            ? 'imagen'
            : null;
      const message: IncomingMessage = {
        ...content,
        ...(mediaType
          ? { media: { type: mediaType, raw: { key, message: obj(data.message) } } }
          : {}),
        id,
        address,
        phone: phoneJid ? phoneJid.split('@')[0]!.split(':')[0]! : '',
        name: str(data.pushName),
        sentAtMs: Number(data.messageTimestamp) * 1000,
      };
      if (key.fromMe === true) this.acceptFromPhone(cfg, message);
      else this.accept(cfg, message);
    }
  }

  private applyConnection(cfg: WhatsAppBotConfig, data: Json, sender: string): void {
    const qr = cfg.qrSession!;
    const now = new Date().toISOString();
    if (data.state === 'open') {
      const phone = sender.split('@')[0]?.split(':')[0] ?? '';
      if (/^\d{8,15}$/.test(phone)) qr.connectedPhone = `+${whatsappNumber(phone) ?? phone}`;
      if (qr.status !== 'connected') {
        qr.status = 'connected';
        qr.connectedAt = now;
        qr.connectedDeviceLabel = 'WhatsApp conectado vía Evolution API';
        qr.qrPayload = null;
        qr.qrImageBase64 = null;
        qr.pairingCode = null;
        qr.expiresAt = null;
      }
    } else if (data.state === 'close' && Number(data.statusReason) === 401) {
      // 401: el celular cerró la sesión. Los demás cierres se reconectan solos
      qr.status = 'disconnected';
      qr.connectedAt = null;
    } else return;
    qr.updatedAt = now;
    this.store.persistAndAudit();
  }

  // ---------- Conversación ----------

  private identity(message: IncomingMessage): string {
    if (!message.phone) return `oculto:${message.address.replace(/@.*$/, '')}`;
    return `+${whatsappNumber(message.phone) ?? message.phone}`;
  }

  private answers(cfg: WhatsAppBotConfig): boolean {
    if (!cfg.autoReply || this.saas.isBlocked(cfg.organizationId)) return false;
    try {
      this.saas.assertModuleEntitled(cfg.organizationId, cfg.branchId, 'whatsapp_ia');
      return true;
    } catch {
      return false;
    }
  }

  /** WhatsApp espera la confirmación enseguida: la respuesta se prepara aparte */
  private accept(cfg: WhatsAppBotConfig, message: IncomingMessage): void {
    if (!message.content.trim()) return;
    cfg.lastInboundAt = new Date().toISOString();
    const read = message.media && (() => this.readMedia(cfg, message.media!));
    if (this.owner.intercept(cfg, { ...message, phone: this.identity(message), read })) return;
    void this.answer(cfg, message).catch((error: unknown) => {
      this.logger.error(`Mensaje de WhatsApp sin atender: ${(error as Error)?.name ?? 'error'}`);
    });
  }

  /** Lo que dice la nota de voz o la imagen lista para la IA; null si no se pudo */
  private async readMedia(
    cfg: WhatsAppBotConfig,
    media: NonNullable<IncomingMessage['media']>,
  ): Promise<InboundMedia | null> {
    if (media.type === 'voz' && !this.voice.available(cfg)) return null;
    const data = await this.sender.downloadMedia(cfg, media);
    if (!data) return null;
    if (media.type === 'voz') {
      const transcript = await this.voice.listen(cfg, data);
      return transcript ? { transcript } : null;
    }
    const mime = imageMime(data);
    return mime ? { image: { mime, base64: data.toString('base64') } } : null;
  }

  private async answer(cfg: WhatsAppBotConfig, message: IncomingMessage): Promise<void> {
    const customerPhone = this.identity(message);
    const late = message.sentAtMs > 0 && Date.now() - message.sentAtMs > LATE_MS;
    const replies = !late && this.answers(cfg);
    if (replies && !this.conversationOf(cfg, customerPhone)?.botPaused) {
      void this.sender.showTyping(cfg, message.address, message.id);
    }
    try {
      const result = await this.assistant.processInboundMessage(
        cfg.organizationId,
        cfg.branchId,
        {
          eventId: message.id,
          customerPhone,
          customerName: message.name.slice(0, 80),
          kind: message.kind,
          content: message.content.slice(0, 4000),
          replyAddress: message.address,
        },
        {
          recordOnly: !replies,
          intercept: (conv, content) => this.reservations.reply(cfg, conv, content, late),
          read: message.media && (() => this.readMedia(cfg, message.media!)),
        },
      );
      if (!result.botReplied || !result.replyText) return;
      const reply = result.conversation.messages.find(
        (m) => m.eventId === `${message.id}::reply`,
      );
      const photos = result.conversation.messages.filter((m) =>
        m.eventId.startsWith(`${message.id}::foto-`),
      );
      if (reply) {
        await this.inOrder(result.conversation.id, async () => {
          const byVoice = message.kind === 'audio' && cfg.voiceReplies === true;
          if (!byVoice || !(await this.deliverVoice(cfg, result.conversation, reply))) {
            await this.deliver(cfg, result.conversation, reply, message.id);
          }
          for (const photo of photos) await this.deliver(cfg, result.conversation, photo);
        });
      }
      if (result.handOff) this.automations.complaint(result.conversation, result.handOff);
      if (result.handOff) await this.owner.notifyHandOff(result.conversation, result.handOff);
    } catch (error) {
      const conv = this.conversationOf(cfg, customerPhone);
      if (conv) {
        this.assistant.handOffAfterError(conv);
        await this.owner.notifyHandOff(conv, {
          reason: conv.humanOwnerName ?? '',
          complaint: false,
          summary: '',
        });
      }
      throw error;
    }
  }

  private conversationOf(
    cfg: WhatsAppBotConfig,
    customerPhone: string,
  ): WhatsAppConversation | undefined {
    return (
      this.store.getRawDatabase().whatsappConversationsByBranch[cfg.branchId] ?? []
    ).find((c) => c.organizationId === cfg.organizationId && c.customerPhone === customerPhone);
  }

  /** Las partes de una respuesta no se mezclan con las de la siguiente */
  private async inOrder(conversationId: string, work: () => Promise<void>): Promise<void> {
    const before = this.outbox.get(conversationId) ?? Promise.resolve();
    const turn = before.catch(() => undefined).then(work);
    this.outbox.set(conversationId, turn);
    try {
      await turn;
    } finally {
      if (this.outbox.get(conversationId) === turn) this.outbox.delete(conversationId);
    }
  }

  private async sendPhotoOf(cfg: WhatsAppBotConfig, address: string, message: ConversationMessage) {
    const product = (this.store.getRawDatabase().productsByOrg[cfg.organizationId] ?? []).find(
      (p) => p.id === message.photoProductId,
    );
    const photo = product && whatsappPhoto(product);
    if (!photo) return { status: 'fallido' as const, detail: 'El platillo ya no tiene foto.' };
    return this.sender.sendPhoto(cfg, address, photo, message.content.replace(/^\[Foto\] /, ''));
  }

  /** true si bastó la nota de voz; con enlaces o un pedido por confirmar también va escrito */
  private async deliverVoice(
    cfg: WhatsAppBotConfig,
    conv: WhatsAppConversation,
    message: ConversationMessage,
  ): Promise<boolean> {
    const audio = await this.voice.speak(cfg, message.content);
    if (!audio) return false;
    const sent = await this.sender.sendVoice(cfg, this.addressOf(conv), audio);
    if (sent.status !== 'enviado') return false;
    if (conv.awaitingConfirmation || /https?:\/\//.test(message.content)) return false;
    message.spoken = true;
    message.delivery = 'enviado';
    if (sent.messageId) message.providerMessageId = sent.messageId;
    this.store.persistAndAudit();
    return true;
  }

  private async deliver(
    cfg: WhatsAppBotConfig,
    conv: WhatsAppConversation,
    message: ConversationMessage,
    inboundId?: string,
  ): Promise<void> {
    const address = this.addressOf(conv);
    const sent: Awaited<ReturnType<WhatsappSenderService['sendText']>> & { moreIds?: string[] } =
      message.photoProductId
        ? await this.sendPhotoOf(cfg, address, message)
        : await this.sender.sendReply(cfg, address, message.content, inboundId);
    if (sent.moreIds?.length) message.morePartIds = sent.moreIds;
    message.delivery = sent.status === 'enviado' ? 'enviado' : 'fallido';
    if (sent.messageId) message.providerMessageId = sent.messageId;
    if (sent.status !== 'enviado') {
      message.deliveryDetail = sent.detail ?? 'WhatsApp no está conectado.';
    }
    this.store.persistAndAudit();
  }

  private addressOf(conv: WhatsAppConversation): string {
    return conv.replyAddress ?? whatsappNumber(conv.customerPhone) ?? conv.customerPhone;
  }

  /** El equipo contestó desde el celular: el asistente se hace a un lado */
  private acceptFromPhone(cfg: WhatsAppBotConfig, message: IncomingMessage): void {
    if (this.sender.wasSentByRestia(cfg.branchId, message.content)) return;
    const conv = this.conversationOf(cfg, this.identity(message));
    if (!conv || conv.messages.some((m) => m.providerMessageId === message.id)) return;
    this.assistant.recordHumanReply(
      conv,
      message.content.slice(0, 4000),
      'Respuesta desde el celular',
      message.id,
    );
  }

  /** Respuesta escrita en la bandeja: solo se guarda si WhatsApp la aceptó */
  async sendHumanReply(
    session: SessionContext,
    branchId: string,
    conversationId: string,
    content: unknown,
  ): Promise<{ conversation: WhatsAppConversation }> {
    const text = str(content).trim();
    if (!text) throw new BadRequestException('Escribe una respuesta.');
    if (text.length > 4000) throw new BadRequestException('El mensaje es demasiado largo.');
    const organizationId = session.organization.id;
    const conv = this.assistant.findConversation(organizationId, branchId, conversationId);
    const cfg = this.assistant.getOrInitConfig(organizationId, branchId);
    const lastInbound = conv.messages.filter((m) => m.direction === 'inbound').at(-1);
    if (
      cfg.whatsappProvider === 'whatsapp_cloud_api' &&
      Date.now() - Date.parse(lastInbound?.createdAt ?? '1970-01-01') > DAY_MS
    ) {
      throw new ConflictException(
        'Pasaron más de 24 horas desde su último mensaje y Meta ya no permite escribirle hasta que te vuelva a escribir.',
      );
    }
    const sent = await this.sender.sendText(cfg, this.addressOf(conv), text);
    if (sent.status !== 'enviado') {
      throw new ConflictException(
        `No se envió. ${sent.detail ?? 'WhatsApp no está conectado; revisa la conexión.'}`,
      );
    }
    const message = this.assistant.recordHumanReply(
      conv,
      text,
      session.user.fullName,
      sent.messageId,
    );
    message.delivery = 'enviado';
    this.store.persistAndAudit();
    return { conversation: conv };
  }
}
