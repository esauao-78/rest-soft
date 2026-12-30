import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ReservationRecord, WhatsappDelivery, WhatsAppBotConfig } from '@mesa-norte/contracts';
import type { ProductPhoto } from '../commerce/product-photo';
import { decryptValue } from '../common/data-cipher';
import { TenantStoreService } from '../store/tenant-store.service';
import { splitReply } from './split-reply';

const TIMEOUT_MS = 8_000;
const DAY_MS = 86_400_000;
const MEDIA_TIMEOUT_MS = 20_000;
const MAX_MEDIA_BYTES = 3.5 * 1024 * 1024;
/** Un mismo teléfono no recibe más avisos que estos al día */
const MAX_PER_PHONE = 3;

/** Lo que Evolution mantiene «escribiendo…»; se apaga solo al llegar el mensaje */
const TYPING_MS = 8_000;
/** Pausa antes de cada parte, según lo que tardaría en escribirse */
const typingTime = (text: string) => Math.min(3_500, 900 + text.length * 10);

/** Tiempo en que WhatsApp puede devolver como eco un mensaje enviado por Restia */
const ECHO_MS = 5 * 60_000;

export const metaTokenKey = (branchId: string) => `whatsapp:${branchId}`;
export const metaAppSecretKey = (branchId: string) => `whatsapp-app:${branchId}`;
export const metaGraphVersion = () => process.env.META_GRAPH_VERSION?.trim() || 'v23.0';
export const metaGraphUrl = (path: string) =>
  `https://graph.facebook.com/${metaGraphVersion()}/${path}`;

/** Dónde está el archivo: identificador de Meta o mensaje completo de Evolution */
export interface IncomingMedia {
  id?: string;
  raw?: { key: object; message: object };
}

export type SendResult = Omit<WhatsappDelivery, 'at'> & {
  messageId?: string;
  /** No contestó: puede que sí haya llegado */
  unsure?: boolean;
};

/** Teléfono con lada de país y sin signos; un número de 10 dígitos se toma como de México */
export function whatsappNumber(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `52${digits}`;
  if (digits.length === 13 && digits.startsWith('521')) return `52${digits.slice(3)}`;
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}

export const spokenDate = (dateLocal: string) =>
  new Intl.DateTimeFormat('es-MX', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${dateLocal}T12:00:00Z`));

@Injectable()
export class WhatsappSenderService {
  private readonly logger = new Logger(WhatsappSenderService.name);

  private readonly recentlySent = new Map<string, Array<{ text: string; at: number }>>();

  constructor(@Inject(TenantStoreService) private readonly store: TenantStoreService) {}

  /** Mensaje libre a quien ya escribió. Nunca lanza */
  async sendText(cfg: WhatsAppBotConfig, address: string, text: string): Promise<SendResult> {
    try {
      return cfg.whatsappProvider === 'evolution_api'
        ? await this.viaEvolution(cfg, address, text)
        : await this.postMeta(cfg, address, { type: 'text', text: { body: text } });
    } catch (error) {
      this.logger.warn(`Mensaje de WhatsApp sin enviar: ${(error as Error).name}`);
      return { status: 'fallido', detail: 'WhatsApp no respondió.', unsure: true };
    }
  }

  /** Respuesta a un cliente: si es larga sale en dos o tres mensajes, con «escribiendo…» entre ellos */
  async sendReply(
    cfg: WhatsAppBotConfig,
    address: string,
    text: string,
    inboundId?: string,
  ): Promise<SendResult & { moreIds: string[] }> {
    const [first, ...rest] = splitReply(text);
    const result = await this.sendText(cfg, address, first!);
    const moreIds: string[] = [];
    if (result.status !== 'enviado') return { ...result, moreIds };
    for (const part of rest) {
      void this.showTyping(cfg, address, inboundId);
      await this.wait(typingTime(part));
      const sent = await this.sendText(cfg, address, part);
      if (sent.status !== 'enviado') {
        const detail = `Solo llegó una parte del mensaje. ${sent.detail ?? ''}`.trim();
        return { ...sent, messageId: result.messageId, detail, moreIds };
      }
      if (sent.messageId) moreIds.push(sent.messageId);
    }
    return { ...result, moreIds };
  }

  wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** Muestra «escribiendo…» al cliente. Es un detalle: si falla, la respuesta sale igual */
  async showTyping(cfg: WhatsAppBotConfig, address: string, inboundId?: string): Promise<void> {
    try {
      if (cfg.whatsappProvider === 'evolution_api') {
        await this.postEvolution(cfg, 'chat/sendPresence', {
          number: address,
          presence: 'composing',
          delay: TYPING_MS,
        });
        return;
      }
      const access = this.metaAccess(cfg);
      // Meta lo pide ligado al mensaje del cliente, que además queda como leído
      if (!access || !inboundId) return;
      await fetch(access.url('messages'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...access.headers },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          status: 'read',
          message_id: inboundId,
          typing_indicator: { type: 'text' },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      // Sin aviso: no afecta la conversación
    }
  }

  /** Foto con pie. Nunca lanza */
  async sendPhoto(
    cfg: WhatsAppBotConfig,
    address: string,
    photo: ProductPhoto,
    caption: string,
  ): Promise<SendResult> {
    try {
      if (cfg.whatsappProvider === 'evolution_api') {
        // El eco de una foto llega con esta marca delante del pie
        this.remember(cfg.branchId, `[Imagen] ${caption}`);
        const mime = 'mime' in photo ? photo.mime : 'image/jpeg';
        return await this.postEvolution(cfg, 'message/sendMedia', {
          number: address,
          mediatype: 'image',
          mimetype: mime,
          caption,
          media: 'link' in photo ? photo.link : photo.data.toString('base64'),
          fileName: mime === 'image/png' ? 'platillo.png' : 'platillo.jpg',
        });
      }
      const image = 'link' in photo ? { link: photo.link } : await this.uploadToMeta(cfg, photo);
      if (!image) return { status: 'fallido', detail: 'WhatsApp no aceptó la foto.' };
      return await this.postMeta(cfg, address, { type: 'image', image: { ...image, caption } });
    } catch (error) {
      this.logger.warn(`Foto de WhatsApp sin enviar: ${(error as Error).name}`);
      return { status: 'fallido', detail: 'WhatsApp no respondió.', unsure: true };
    }
  }

  /** Nota de voz en Ogg Opus. Nunca lanza */
  async sendVoice(cfg: WhatsAppBotConfig, address: string, audio: Buffer): Promise<SendResult> {
    try {
      if (cfg.whatsappProvider === 'evolution_api') {
        this.remember(cfg.branchId, '[Nota de voz]');
        return await this.postEvolution(cfg, 'message/sendWhatsAppAudio', {
          number: address,
          audio: audio.toString('base64'),
        });
      }
      const media = await this.uploadToMeta(cfg, { mime: 'audio/ogg', data: audio }, 'voz.ogg');
      if (!media) return { status: 'fallido', detail: 'WhatsApp no aceptó la nota de voz.' };
      return await this.postMeta(cfg, address, {
        type: 'audio',
        audio: { id: media.id, voice: true },
      });
    } catch (error) {
      this.logger.warn(`Nota de voz sin enviar: ${(error as Error).name}`);
      return { status: 'fallido', detail: 'WhatsApp no respondió.', unsure: true };
    }
  }

  /** Baja la nota de voz o imagen que mandó un cliente; null si no se pudo. Nunca lanza */
  async downloadMedia(cfg: WhatsAppBotConfig, media: IncomingMedia): Promise<Buffer | null> {
    try {
      const data =
        cfg.whatsappProvider === 'evolution_api'
          ? await this.mediaFromEvolution(cfg, media)
          : await this.mediaFromMeta(cfg, media);
      return data && data.length > 0 && data.length <= MAX_MEDIA_BYTES ? data : null;
    } catch (error) {
      this.logger.warn(`Archivo de WhatsApp sin bajar: ${(error as Error).name}`);
      return null;
    }
  }

  private async mediaFromMeta(cfg: WhatsAppBotConfig, media: IncomingMedia) {
    const access = this.metaAccess(cfg);
    if (!access || !media.id || !/^\d+$/.test(media.id)) return null;
    const signal = AbortSignal.timeout(MEDIA_TIMEOUT_MS);
    const info = await fetch(metaGraphUrl(media.id), { headers: access.headers, signal });
    if (!info.ok) return null;
    const { url, file_size: size } = (await info.json()) as { url?: string; file_size?: number };
    if (!url?.startsWith('https://') || Number(size) > MAX_MEDIA_BYTES) return null;
    const file = await fetch(url, { headers: access.headers, signal });
    return file.ok ? Buffer.from(await file.arrayBuffer()) : null;
  }

  private async mediaFromEvolution(cfg: WhatsAppBotConfig, media: IncomingMedia) {
    const access = this.evolutionAccess(cfg);
    if (!access || !media.raw) return null;
    const res = await fetch(access.url('chat/getBase64FromMediaMessage'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...access.headers },
      body: JSON.stringify({ message: media.raw, convertToMp4: false }),
      signal: AbortSignal.timeout(MEDIA_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const { base64 } = (await res.json()) as { base64?: string };
    return base64 && base64.length < MAX_MEDIA_BYTES * 1.4 ? Buffer.from(base64, 'base64') : null;
  }

  private async uploadToMeta(
    cfg: WhatsAppBotConfig,
    photo: { mime: string; data: Buffer },
    name = photo.mime === 'image/png' ? 'platillo.png' : 'platillo.jpg',
  ): Promise<{ id: string } | null> {
    const access = this.metaAccess(cfg);
    if (!access) return null;
    const form = new FormData();
    form.set('messaging_product', 'whatsapp');
    form.set('type', photo.mime);
    form.set(
      'file',
      new Blob([new Uint8Array(photo.data)], { type: photo.mime }),
      name,
    );
    const res = await fetch(access.url('media'), {
      method: 'POST',
      headers: access.headers,
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS * 2),
    });
    if (!res.ok) {
      this.logger.warn(`WhatsApp rechazó un archivo (${res.status})`);
      return null;
    }
    const { id } = (await res.json()) as { id?: string };
    return id ? { id } : null;
  }

  /** Plantilla aprobada por Meta, para quien no ha escrito en 24 horas. Nunca lanza */
  async sendTemplate(
    cfg: WhatsAppBotConfig,
    address: string,
    template: { name: string; language: string },
    values: string[],
  ): Promise<SendResult> {
    try {
      return await this.postMeta(cfg, address, this.templateMessage(template, values));
    } catch (error) {
      this.logger.warn(`Plantilla de WhatsApp sin enviar: ${(error as Error).name}`);
      return { status: 'fallido', detail: 'WhatsApp no respondió.', unsure: true };
    }
  }

  private templateMessage(template: { name: string; language: string }, values: string[]) {
    return {
      type: 'template',
      template: {
        name: template.name,
        language: { code: template.language || 'es_MX' },
        components: [
          {
            type: 'body',
            // Meta rechaza saltos de línea y espacios seguidos dentro de un dato
            parameters: values.map((value) => ({
              type: 'text',
              text: value.replace(/\s+/g, ' ').trim(),
            })),
          },
        ],
      },
    };
  }

  /** Distingue lo que envió Restia de lo que el equipo escribe desde el celular */
  wasSentByRestia(branchId: string, text: string): boolean {
    return (this.recentlySent.get(branchId) ?? []).some(
      (sent) => sent.text === text.trim() && Date.now() - sent.at < ECHO_MS,
    );
  }

  private remember(branchId: string, text: string): void {
    const fresh = (this.recentlySent.get(branchId) ?? []).filter(
      (sent) => Date.now() - sent.at < ECHO_MS,
    );
    this.recentlySent.set(branchId, [...fresh, { text: text.trim(), at: Date.now() }]);
  }

  /** Avisa al cliente de su reserva nueva. Nunca lanza: la reserva vale aunque el aviso falle */
  async confirmReservation(
    reservation: ReservationRecord,
    confirmedText: string,
  ): Promise<string | undefined> {
    let result: Omit<WhatsappDelivery, 'at'>;
    let id: string | undefined;
    try {
      const { status, detail, messageId } = await this.sendReservation(reservation, confirmedText);
      id = messageId;
      result = { status, ...(detail ? { detail } : {}) };
    } catch (error) {
      this.logger.warn(`Aviso de reserva sin enviar: ${(error as Error).name}`);
      result = { status: 'fallido', detail: 'WhatsApp no respondió.' };
    }
    reservation.whatsapp = { ...result, at: new Date().toISOString() };
    this.store.persistAndAudit();
    return id;
  }

  private async sendReservation(
    r: ReservationRecord,
    confirmedText: string,
  ): Promise<SendResult> {
    const db = this.store.getRawDatabase();
    const cfg = db.whatsappConfigByBranch[r.branchId];
    if (!cfg || cfg.organizationId !== r.organizationId) return { status: 'sin_conexion' };
    const to = whatsappNumber(r.customerPhone);
    if (!to) return { status: 'sin_telefono' };

    const since = Date.now() - DAY_MS;
    const recent = (db.reservationsByBranch[r.branchId] ?? []).filter(
      (x) => x.whatsapp?.status === 'enviado' && Date.parse(x.whatsapp.at) > since,
    );
    if (
      recent.length >= cfg.dailyMessageLimit ||
      recent.filter((x) => whatsappNumber(x.customerPhone) === to).length >= MAX_PER_PHONE
    ) {
      return { status: 'fallido', detail: 'Se alcanzó el límite de avisos del día.' };
    }

    const business =
      db.organizations.find((o) => o.id === r.organizationId)?.name ?? 'el restaurante';
    const date = spokenDate(r.dateLocal);
    const people = `${r.partySize} ${r.partySize === 1 ? 'persona' : 'personas'}`;
    const text =
      r.status === 'lista_espera'
        ? `Hola ${r.customerName}, en ${business} recibimos tu solicitud para el ${date} a las ${r.timeLocal} (${people}). Por ahora estás en lista de espera; te avisamos si se libera una mesa.`
        : confirmedText;

    return cfg.whatsappProvider === 'evolution_api'
      ? this.viaEvolution(cfg, to, text)
      : this.viaMeta(cfg, to, text, r, [r.customerName, business, date, r.timeLocal, people]);
  }

  private async viaEvolution(cfg: WhatsAppBotConfig, number: string, text: string) {
    this.remember(cfg.branchId, text);
    return this.postEvolution(cfg, 'message/sendText', { number, text });
  }

  private evolutionAccess(cfg: WhatsAppBotConfig) {
    const baseUrl = (process.env.EVOLUTION_API_URL ?? '').trim().replace(/\/+$/, '');
    const apikey = (process.env.EVOLUTION_API_KEY ?? '').trim();
    const qr = cfg.qrSession;
    if (!baseUrl || !apikey || qr?.mode !== 'evolution_live' || qr.status !== 'connected') {
      return null;
    }
    return {
      url: (path: string) => `${baseUrl}/${path}/${encodeURIComponent(qr.instanceName)}`,
      headers: { apikey },
    };
  }

  private async postEvolution(cfg: WhatsAppBotConfig, path: string, body: object) {
    const access = this.evolutionAccess(cfg);
    if (!access) return { status: 'sin_conexion' as const };
    return this.post(access.url(path), access.headers, body);
  }

  private metaAccess(cfg: WhatsAppBotConfig) {
    const stored =
      this.store.getRawDatabase().encryptedProviderSecrets?.[metaTokenKey(cfg.branchId)];
    const numberId = cfg.metaPhoneNumberId;
    if (!stored || !numberId) return null;
    return {
      url: (path: string) => metaGraphUrl(`${encodeURIComponent(numberId)}/${path}`),
      headers: { Authorization: `Bearer ${decryptValue('providers', stored)}` },
    };
  }

  private async viaMeta(
    cfg: WhatsAppBotConfig,
    to: string,
    text: string,
    r: ReservationRecord,
    values: string[],
  ) {
    // La plantilla dice que la reserva está confirmada: no sirve para la lista de espera
    const template = r.status === 'lista_espera' ? '' : cfg.metaTemplateName;
    return this.postMeta(
      cfg,
      to,
      template
        ? this.templateMessage(
            { name: template, language: cfg.metaTemplateLanguage ?? '' },
            values,
          )
        : { type: 'text', text: { body: text } },
    );
  }

  private async postMeta(cfg: WhatsAppBotConfig, address: string, message: object) {
    const access = this.metaAccess(cfg);
    if (!access) return { status: 'sin_conexion' as const };
    // Quien oculta su número con un nombre de usuario se atiende por su identificador
    const target = /^\d+$/.test(address) ? { to: address } : { recipient: address };
    return this.post(
      access.url('messages'),
      access.headers,
      { messaging_product: 'whatsapp', recipient_type: 'individual', ...target, ...message },
    );
  }

  private async post(
    url: string,
    headers: Record<string, string>,
    body: unknown,
  ): Promise<SendResult> {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) {
      const data = (await Promise.resolve()
        .then(() => res.json())
        .catch(() => null)) as {
        messages?: Array<{ id?: string }>;
        key?: { id?: string };
      } | null;
      const messageId = data?.messages?.[0]?.id ?? data?.key?.id;
      return { status: 'enviado', ...(messageId ? { messageId } : {}) };
    }
    this.logger.warn(`WhatsApp rechazó un mensaje (${res.status})`);
    return {
      status: 'fallido',
      detail:
        res.status === 401 || res.status === 403
          ? 'WhatsApp rechazó la clave. Revisa la conexión.'
          : `WhatsApp no aceptó el mensaje (${res.status}). Revisa el teléfono y la plantilla.`,
    };
  }
}
