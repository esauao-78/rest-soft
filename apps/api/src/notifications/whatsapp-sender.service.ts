import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ReservationRecord, WhatsappDelivery, WhatsAppBotConfig } from '@mesa-norte/contracts';
import { decryptValue } from '../common/data-cipher';
import { TenantStoreService } from '../store/tenant-store.service';

const TIMEOUT_MS = 8_000;
const DAY_MS = 86_400_000;
/** Un mismo teléfono no recibe más avisos que estos al día */
const MAX_PER_PHONE = 3;

/** Tiempo en que WhatsApp puede devolver como eco un mensaje enviado por Restia */
const ECHO_MS = 5 * 60_000;

export const metaTokenKey = (branchId: string) => `whatsapp:${branchId}`;
export const metaAppSecretKey = (branchId: string) => `whatsapp-app:${branchId}`;
export const metaGraphVersion = () => process.env.META_GRAPH_VERSION?.trim() || 'v23.0';
export const metaGraphUrl = (path: string) =>
  `https://graph.facebook.com/${metaGraphVersion()}/${path}`;

type SendResult = Omit<WhatsappDelivery, 'at'> & {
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
    const baseUrl = (process.env.EVOLUTION_API_URL ?? '').trim().replace(/\/+$/, '');
    const apikey = (process.env.EVOLUTION_API_KEY ?? '').trim();
    const qr = cfg.qrSession;
    if (!baseUrl || !apikey || qr?.mode !== 'evolution_live' || qr.status !== 'connected') {
      return { status: 'sin_conexion' as const };
    }
    this.remember(cfg.branchId, text);
    return this.post(
      `${baseUrl}/message/sendText/${encodeURIComponent(qr.instanceName)}`,
      { apikey },
      { number, text },
    );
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
    const stored =
      this.store.getRawDatabase().encryptedProviderSecrets?.[metaTokenKey(cfg.branchId)];
    if (!stored || !cfg.metaPhoneNumberId) return { status: 'sin_conexion' as const };
    // Quien oculta su número con un nombre de usuario se atiende por su identificador
    const target = /^\d+$/.test(address) ? { to: address } : { recipient: address };
    return this.post(
      metaGraphUrl(`${encodeURIComponent(cfg.metaPhoneNumberId)}/messages`),
      { Authorization: `Bearer ${decryptValue('providers', stored)}` },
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
