import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ReservationRecord, WhatsappDelivery, WhatsAppBotConfig } from '@mesa-norte/contracts';
import { decryptValue } from '../common/data-cipher';
import { TenantStoreService } from '../store/tenant-store.service';

const TIMEOUT_MS = 8_000;
const DAY_MS = 86_400_000;
/** Un mismo teléfono no recibe más avisos que estos al día */
const MAX_PER_PHONE = 3;

export const metaTokenKey = (branchId: string) => `whatsapp:${branchId}`;

/** Teléfono con lada de país y sin signos; un número de 10 dígitos se toma como de México */
export function whatsappNumber(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `52${digits}`;
  if (digits.length === 13 && digits.startsWith('521')) return `52${digits.slice(3)}`;
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}

const spokenDate = (dateLocal: string) =>
  new Intl.DateTimeFormat('es-MX', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${dateLocal}T12:00:00Z`));

@Injectable()
export class WhatsappSenderService {
  private readonly logger = new Logger(WhatsappSenderService.name);

  constructor(@Inject(TenantStoreService) private readonly store: TenantStoreService) {}

  /** Avisa al cliente de su reserva. Nunca lanza: la reserva vale aunque el aviso falle */
  async confirmReservation(reservation: ReservationRecord): Promise<void> {
    let result: Omit<WhatsappDelivery, 'at'>;
    try {
      result = await this.sendReservation(reservation);
    } catch (error) {
      this.logger.warn(`Aviso de reserva sin enviar: ${(error as Error).name}`);
      result = { status: 'fallido', detail: 'WhatsApp no respondió.' };
    }
    reservation.whatsapp = { ...result, at: new Date().toISOString() };
    this.store.persistAndAudit();
  }

  private async sendReservation(r: ReservationRecord): Promise<Omit<WhatsappDelivery, 'at'>> {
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
        : `Hola ${r.customerName}, tu reserva en ${business} quedó confirmada para el ${date} a las ${r.timeLocal}, ${people}. ¡Te esperamos! Si necesitas cambiarla, responde a este mensaje.`;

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
    const stored =
      this.store.getRawDatabase().encryptedProviderSecrets?.[metaTokenKey(cfg.branchId)];
    if (!stored || !cfg.metaPhoneNumberId) return { status: 'sin_conexion' as const };
    // La plantilla dice que la reserva está confirmada: no sirve para la lista de espera
    const template = r.status === 'lista_espera' ? '' : cfg.metaTemplateName;
    const version = process.env.META_GRAPH_VERSION?.trim() || 'v23.0';
    return this.post(
      `https://graph.facebook.com/${version}/${encodeURIComponent(cfg.metaPhoneNumberId)}/messages`,
      { Authorization: `Bearer ${decryptValue('providers', stored)}` },
      {
        messaging_product: 'whatsapp',
        to,
        ...(template
          ? {
              type: 'template',
              template: {
                name: template,
                language: { code: cfg.metaTemplateLanguage || 'es_MX' },
                components: [
                  {
                    type: 'body',
                    parameters: values.map((value) => ({ type: 'text', text: value })),
                  },
                ],
              },
            }
          : { type: 'text', text: { body: text } }),
      },
    );
  }

  private async post(
    url: string,
    headers: Record<string, string>,
    body: unknown,
  ): Promise<Omit<WhatsappDelivery, 'at'>> {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return { status: 'enviado' };
    this.logger.warn(`WhatsApp rechazó un aviso de reserva (${res.status})`);
    return {
      status: 'fallido',
      detail:
        res.status === 401 || res.status === 403
          ? 'WhatsApp rechazó la clave. Revisa la conexión.'
          : `WhatsApp no aceptó el mensaje (${res.status}). Revisa el teléfono y la plantilla.`,
    };
  }
}
