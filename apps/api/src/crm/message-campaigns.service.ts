import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  CAMPAIGN_CHANNEL_LABELS,
  CAMPAIGN_LIMITS as LIMITS,
  CAMPAIGN_VARIABLES,
  campaignStats,
  canReceivePromos,
  EMAIL_SEGMENT_LABELS,
  renderCampaign,
  type CampaignChannel,
  type CampaignReach,
  type CampaignRecipient,
  type CampaignsState,
  type CustomerRecord,
  type EmailSegment,
  type MessageCampaign,
  type MessageCampaignSummary,
  type SaveMessageCampaignInput,
  type WhatsAppBotConfig,
} from '@mesa-norte/contracts';
import { randomUUID } from 'node:crypto';
import { AiWhatsappService } from '../ai/ai-whatsapp.service';
import { localClock } from '../common/local-clock';
import { RateLimit } from '../common/rate-limit';
import { whatsappNumber, WhatsappSenderService } from '../notifications/whatsapp-sender.service';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { AutomationsService, OPT_OUT_LINE } from './automations.service';
import { assertPage, linkTo, publicPages } from './campaign-links';
import { CustomerInsightsService, hasTag, phoneKey, tagCounts } from './customer-insights.service';
import { SocialService } from './social.service';

const MINUTE = 60_000;
const DAY = 86_400_000;
/** La lista de quién lo recibió se borra después; quedan las cifras */
const KEPT_MS = 100 * DAY;
const FLUSH_MS = 30_000;
const MAX_TESTS_PER_HOUR = 10;
/** Mensajes por minuto. Con QR van despacio para que WhatsApp no bloquee el número */
const PER_SWEEP = { meta: 20, qr: 2 };
/** Rechazos seguidos que indican un problema de la cuenta y no de cada cliente */
const MAX_REJECTED = 3;
const SOCIAL_OPT_OUT_LINE = 'Escribe BAJA para no recibir promociones.';
const MAYBE = 'No hubo confirmación. Puede que sí haya llegado, por eso no se repite.';

const line = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '';

interface Actor {
  userId: string;
  fullName: string;
}

type Outcome =
  | { kind: 'enviado'; messageId?: string }
  | { kind: 'omitido'; detail: string }
  /** `account`: la conexión falla para todos */
  | { kind: 'rechazado'; detail: string; account?: boolean }
  | { kind: 'dudoso' };

/** Campañas por WhatsApp, Instagram y Messenger de cada sucursal */
@Injectable()
export class MessageCampaignsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MessageCampaignsService.name);
  private readonly tests = new RateLimit(60 * MINUTE);
  private timer?: NodeJS.Timeout;
  private flush?: NodeJS.Timeout;
  private sweeping = false;

  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
    @Inject(CustomerInsightsService) private readonly insights: CustomerInsightsService,
    @Inject(AutomationsService) private readonly automations: AutomationsService,
    @Inject(WhatsappSenderService) private readonly sender: WhatsappSenderService,
    @Inject(AiWhatsappService) private readonly assistant: AiWhatsappService,
    @Inject(SocialService) private readonly social: SocialService,
  ) {}

  onModuleInit(): void {
    this.closeInterrupted();
    this.timer = setInterval(() => void this.sweep(), MINUTE);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
    if (!this.flush) return;
    clearTimeout(this.flush);
    this.store.persistAndAudit();
  }

  /** Lo que se estaba enviando al apagarse no se repite */
  closeInterrupted(): void {
    let changed = false;
    for (const r of this.all().flatMap((c) => c.recipients)) {
      if (r.status !== 'enviando') continue;
      Object.assign(r, { status: 'fallido', detail: MAYBE });
      changed = true;
    }
    if (changed) this.store.persistAndAudit();
  }

  private all(): MessageCampaign[] {
    return Object.values(this.store.getRawDatabase().messageCampaignsByBranch ?? {}).flat();
  }

  private campaigns(branchId: string): MessageCampaign[] {
    return ((this.store.getRawDatabase().messageCampaignsByBranch ??= {})[branchId] ??= []);
  }

  private find(organizationId: string, branchId: string, id: string): MessageCampaign {
    const campaign = this.campaigns(branchId).find(
      (c) => c.id === id && c.organizationId === organizationId,
    );
    if (!campaign) throw new NotFoundException('Esta campaña ya no existe.');
    return campaign;
  }

  private clock(organizationId: string, branchId: string, at = new Date()) {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    return localClock(at, branch?.timezone ?? 'America/Mexico_City');
  }

  private entitled(campaign: MessageCampaign): boolean {
    const { organizationId, branchId, channel } = campaign;
    if (channel === 'whatsapp' && !this.automations.entitled(organizationId, branchId)) return false;
    if (this.saas.isBlocked(organizationId)) return false;
    try {
      this.saas.assertModuleEntitled(organizationId, branchId, 'crm');
      return true;
    } catch {
      return false;
    }
  }

  // ---------- A quién ----------

  /** Clientes que aceptan WhatsApp, sin repetir teléfonos */
  private reachable(organizationId: string): CustomerRecord[] {
    const seen = new Set<string>();
    return (this.store.getRawDatabase().customersByOrg[organizationId] ?? []).filter((c) => {
      const number = whatsappNumber(c.phone);
      if (!canReceivePromos(c, 'whatsapp') || !number || seen.has(number)) return false;
      seen.add(number);
      return true;
    });
  }

  private audience(campaign: MessageCampaign): { people: CampaignRecipient[]; reach: CampaignReach } {
    const { organizationId, branchId, channel, audience } = campaign;
    const reach: CampaignReach = { ready: 0, resting: 0, needTemplate: 0, attended: 0 };
    const now = Date.now();
    const { restDays } = this.automations.limits(organizationId, branchId);
    const people: CampaignRecipient[] = [];
    const add = (id: string, name: string, phone: string) =>
      people.push({ id, name, phone, status: 'pendiente', detail: '' });
    if (channel === 'whatsapp') {
      const cfg = this.automations.config(organizationId, branchId);
      const matches = this.insights.matcher(organizationId, this.clock(organizationId, branchId).date);
      const resting = this.automations.resting(organizationId, restDays, now);
      for (const c of this.reachable(organizationId)) {
        if (!matches(c, audience.segment) || !hasTag(c, audience.tag)) continue;
        if (resting.has(phoneKey(c.phone))) reach.resting += 1;
        else if (cfg && this.automations.conversation(cfg, c.phone)?.botPaused) reach.attended += 1;
        else if (cfg && !campaign.templateName && !this.automations.windowOpen(cfg, c.phone)) {
          reach.needTemplate += 1;
        } else add(c.id, c.name, c.phone);
      }
    } else {
      for (const c of this.social.reachable(organizationId, branchId, channel)) {
        if (c.lastPromoAt && now - Date.parse(c.lastPromoAt) < restDays * DAY) reach.resting += 1;
        else add(c.id, c.name, '');
      }
    }
    reach.ready = people.length;
    return { people, reach };
  }

  private assertAudience(campaign: MessageCampaign): CampaignRecipient[] {
    const { people } = this.audience(campaign);
    if (people.length === 0) {
      throw new BadRequestException('Por ahora no hay nadie a quien se le pueda enviar.');
    }
    if (people.length > LIMITS.recipients) {
      throw new BadRequestException(
        `Son ${people.length} personas y el máximo por campaña es ${LIMITS.recipients}. Elige un grupo o una etiqueta.`,
      );
    }
    return people;
  }

  // ---------- Administración ----------

  private summary(campaign: MessageCampaign): MessageCampaignSummary {
    const { recipients, closedStats, webOrigin: _webOrigin, ...rest } = campaign;
    return { ...rest, stats: closedStats ?? campaignStats(recipients) };
  }

  state(organizationId: string, branchId: string, isOwner: boolean): CampaignsState {
    const db = this.store.getRawDatabase();
    const { date, time } = this.clock(organizationId, branchId);
    const cfg = this.automations.config(organizationId, branchId);
    const reachable = this.reachable(organizationId);
    const matches = this.insights.matcher(organizationId, date);
    const connection = this.social.connection(organizationId, branchId);
    const { fromHour, toHour, restDays } = this.automations.limits(organizationId, branchId);
    return {
      today: date,
      time,
      business: this.automations.business(organizationId),
      isOwner,
      limits: { fromHour, toHour, restDays },
      whatsapp: {
        connected: cfg !== null && this.automations.connected(cfg),
        included: this.automations.entitled(organizationId, branchId),
        usesMeta: cfg?.whatsappProvider === 'whatsapp_cloud_api',
      },
      connections: {
        instagram: Boolean(connection?.instagramId),
        messenger: connection !== null,
      },
      reach: Object.fromEntries(
        (Object.keys(EMAIL_SEGMENT_LABELS) as EmailSegment[]).map((segment) => [
          segment,
          reachable.filter((c) => matches(c, segment)).length,
        ]),
      ) as CampaignsState['reach'],
      socialReach: {
        instagram: this.social.reachable(organizationId, branchId, 'instagram').length,
        messenger: this.social.reachable(organizationId, branchId, 'messenger').length,
      },
      tags: tagCounts(reachable),
      pages: publicPages(db, organizationId, branchId),
      coupons: (db.floorsByBranch[branchId]?.coupons ?? []).map(({ code, label }) => ({ code, label })),
      campaigns: this.campaigns(branchId)
        .filter((c) => c.organizationId === organizationId)
        .map((c) => this.summary(c)),
      links: (db.sharedLinksByBranch?.[branchId] ?? []).filter(
        (l) => l.organizationId === organizationId,
      ),
    };
  }

  save(
    organizationId: string,
    branchId: string,
    id: string | null,
    input: SaveMessageCampaignInput,
    actor: Actor,
  ): { campaign: MessageCampaignSummary; reach: CampaignReach } {
    const db = this.store.getRawDatabase();
    const existing = id ? this.find(organizationId, branchId, id) : null;
    if (existing && existing.status !== 'borrador') {
      throw new ConflictException(
        existing.status === 'programada'
          ? 'Cancela la programación antes de cambiar la campaña.'
          : 'Esta campaña ya se envió. Haz una copia para cambiarla.',
      );
    }
    if (!existing && this.campaigns(branchId).length >= LIMITS.campaigns) {
      throw new BadRequestException(`Puedes guardar hasta ${LIMITS.campaigns} campañas. Elimina alguna.`);
    }
    const channel = input.channel ?? existing?.channel ?? 'whatsapp';
    if (!Object.hasOwn(CAMPAIGN_CHANNEL_LABELS, channel)) {
      throw new BadRequestException('Elige por dónde se envía.');
    }
    const segment = input.audience?.segment ?? existing?.audience.segment ?? 'todos';
    if (!Object.hasOwn(EMAIL_SEGMENT_LABELS, segment)) {
      throw new BadRequestException('Elige a quién se le envía.');
    }
    const path = line(input.path ?? existing?.link?.path, 300);
    if (path) assertPage(db, organizationId, branchId, path);
    const text = this.readText(String(input.text ?? existing?.text ?? ''), Boolean(path), channel, organizationId);
    const template = this.readTemplate(input, existing, channel);
    const now = new Date().toISOString();
    const fields = {
      channel,
      name: line(input.name ?? existing?.name, LIMITS.name) || line(text, 40),
      text,
      ...template,
      audience: { segment, tag: line(input.audience?.tag ?? existing?.audience.tag, 30) },
      link: linkTo(db, existing?.link, path),
      updatedAt: now,
    };
    const campaign: MessageCampaign = existing ?? {
      ...fields,
      id: `camp-${randomUUID()}`,
      organizationId,
      branchId,
      webOrigin: '',
      status: 'borrador',
      scheduledFor: null,
      detail: '',
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      recipients: [],
    };
    Object.assign(campaign, fields);
    if (!existing) this.campaigns(branchId).unshift(campaign);
    this.audit(campaign, actor, 'campaign.saved', `Guardó la campaña «${campaign.name}»`);
    return { campaign: this.summary(campaign), reach: this.audience(campaign).reach };
  }

  private readText(
    raw: string,
    hasLink: boolean,
    channel: CampaignChannel,
    organizationId: string,
  ): string {
    const text = raw.replace(/\r\n/g, '\n').trim();
    if (text.length < 3) throw new BadRequestException('Escribe el mensaje.');
    if (text.length > LIMITS.text) {
      throw new BadRequestException(`El mensaje puede tener hasta ${LIMITS.text} letras.`);
    }
    const unknown = [...text.matchAll(/\{([^{}]*)\}/g)].find(
      ([, name]) => !(CAMPAIGN_VARIABLES as readonly string[]).includes(name!),
    );
    if (unknown) {
      throw new BadRequestException(
        `El mensaje no puede usar ${unknown[0]}. Usa: ${CAMPAIGN_VARIABLES.map((v) => `{${v}}`).join(', ')}.`,
      );
    }
    if (text.includes('{enlace}') && !hasLink) {
      throw new BadRequestException('Elige qué página abre {enlace} o quítalo del mensaje.');
    }
    if (channel === 'instagram') {
      // Se mide con un nombre y una dirección largos para que ninguno se rechace
      const longest = `${renderCampaign(text, {
        nombre: 'x'.repeat(20),
        negocio: this.automations.business(organizationId),
        enlace: hasLink ? 'x'.repeat(70) : '',
      })}\n\n${SOCIAL_OPT_OUT_LINE}`;
      if (Buffer.byteLength(longest) > LIMITS.instagramBytes) {
        throw new BadRequestException('Instagram no acepta mensajes tan largos. Acórtalo un poco.');
      }
    }
    return text;
  }

  private readTemplate(
    input: SaveMessageCampaignInput,
    existing: MessageCampaign | null,
    channel: CampaignChannel,
  ) {
    if (channel !== 'whatsapp') return { templateName: '', templateLanguage: 'es_MX' };
    const templateName = String(input.templateName ?? existing?.templateName ?? '').trim();
    if (templateName && !/^[a-z0-9_]{1,512}$/.test(templateName)) {
      throw new BadRequestException(
        'El nombre de la plantilla lleva solo minúsculas, números y guion bajo.',
      );
    }
    const templateLanguage =
      String(input.templateLanguage ?? existing?.templateLanguage ?? '').trim() || 'es_MX';
    if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(templateLanguage)) {
      throw new BadRequestException('El idioma de la plantilla se escribe como es_MX.');
    }
    return { templateName, templateLanguage };
  }

  remove(organizationId: string, branchId: string, id: string, actor: Actor): { ok: true } {
    const campaign = this.find(organizationId, branchId, id);
    if (campaign.status === 'enviando') throw new ConflictException('Primero detén el envío.');
    const all = this.campaigns(branchId);
    all.splice(all.indexOf(campaign), 1);
    this.audit(campaign, actor, 'campaign.deleted', `Eliminó la campaña «${campaign.name}»`);
    return { ok: true };
  }

  recipients(organizationId: string, branchId: string, id: string): { recipients: CampaignRecipient[] } {
    return { recipients: this.find(organizationId, branchId, id).recipients };
  }

  private assertConnected(campaign: MessageCampaign): void {
    const { organizationId, branchId, channel } = campaign;
    if (channel === 'whatsapp') {
      if (!this.automations.entitled(organizationId, branchId)) {
        throw new ConflictException('Tu plan no incluye WhatsApp.');
      }
      const cfg = this.automations.config(organizationId, branchId);
      if (!cfg || !this.automations.connected(cfg)) {
        throw new ConflictException('Primero conecta WhatsApp en WhatsApp e IA.');
      }
      return;
    }
    const connection = this.social.connection(organizationId, branchId);
    if (!connection || (channel === 'instagram' && !connection.instagramId)) {
      throw new ConflictException(`Primero conecta ${CAMPAIGN_CHANNEL_LABELS[channel]}.`);
    }
  }

  /** Envía ahora o deja programada */
  launch(
    organizationId: string,
    branchId: string,
    id: string,
    scheduledFor: unknown,
    webOrigin: string,
    actor: Actor,
  ): { campaign: MessageCampaignSummary } {
    const campaign = this.find(organizationId, branchId, id);
    if (campaign.status !== 'borrador') {
      throw new ConflictException('Esta campaña ya se envió o está programada.');
    }
    this.assertConnected(campaign);
    if (campaign.link) {
      assertPage(this.store.getRawDatabase(), organizationId, branchId, campaign.link.path);
    }
    campaign.webOrigin = webOrigin;
    if (scheduledFor) {
      const when = String(scheduledFor);
      const at = new Date(`${when}:00Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(when) ||
        Number.isNaN(at.getTime()) ||
        at.toISOString().slice(0, 16) !== when
      ) {
        throw new BadRequestException('Revisa el día y la hora.');
      }
      const { date, time } = this.clock(organizationId, branchId);
      if (when <= `${date}T${time}`) {
        throw new BadRequestException('Elige un momento que todavía no pasa.');
      }
      // En Instagram y Messenger se sabe a quién se puede escribir hasta ese momento
      if (campaign.channel === 'whatsapp') this.assertAudience(campaign);
      Object.assign(campaign, { status: 'programada', scheduledFor: when, detail: '' });
      this.audit(
        campaign,
        actor,
        'campaign.scheduled',
        `Programó la campaña «${campaign.name}» para ${when.replace('T', ' ')}`,
      );
    } else {
      this.start(campaign);
      this.audit(
        campaign,
        actor,
        'campaign.started',
        `Envió la campaña «${campaign.name}» a ${campaign.recipients.length} personas`,
      );
      void this.sweep();
    }
    return { campaign: this.summary(campaign) };
  }

  private start(campaign: MessageCampaign): void {
    campaign.recipients = this.assertAudience(campaign);
    Object.assign(campaign, {
      status: 'enviando',
      scheduledFor: null,
      startedAt: new Date().toISOString(),
      detail: '',
    });
  }

  /** Cancela la programación, detiene el envío o lo continúa */
  change(
    organizationId: string,
    branchId: string,
    id: string,
    action: unknown,
    actor: Actor,
  ): { campaign: MessageCampaignSummary } {
    const campaign = this.find(organizationId, branchId, id);
    const from = campaign.status;
    if (action === 'cancelar' && from === 'programada') {
      Object.assign(campaign, { status: 'borrador', scheduledFor: null });
    } else if (action === 'detener' && from === 'enviando') {
      Object.assign(campaign, { status: 'detenida', detail: 'La detuviste antes de terminar.' });
    } else if (action === 'continuar' && from === 'detenida') {
      this.assertConnected(campaign);
      if (campaign.recipients.length === 0) this.start(campaign);
      Object.assign(campaign, { status: 'enviando', detail: '' });
    } else {
      throw new ConflictException('El envío cambió. Actualiza la página.');
    }
    this.audit(campaign, actor, 'campaign.changed', `Campaña «${campaign.name}»: ${String(action)}`);
    if (action === 'continuar') void this.sweep();
    return { campaign: this.summary(campaign) };
  }

  /** Manda el mensaje a un teléfono del equipo, tal como lo recibirán los clientes */
  async test(
    organizationId: string,
    branchId: string,
    id: string,
    phone: unknown,
    webOrigin: string,
    actor: Actor,
  ): Promise<{ ok: true }> {
    const campaign = this.find(organizationId, branchId, id);
    if (campaign.channel !== 'whatsapp') {
      throw new BadRequestException('La prueba solo está disponible para WhatsApp.');
    }
    this.assertConnected(campaign);
    const number = whatsappNumber(String(phone ?? ''));
    if (!number) throw new BadRequestException('Escribe un teléfono de 10 dígitos.');
    if (!this.tests.allow(organizationId, MAX_TESTS_PER_HOUR)) {
      throw new BadRequestException('Ya mandaste varias pruebas. Espera una hora.');
    }
    const cfg = this.automations.config(organizationId, branchId)!;
    if (!campaign.templateName && !this.automations.windowOpen(cfg, number)) {
      throw new BadRequestException(
        'Meta pide que ese teléfono le escriba primero a tu negocio, o que uses una plantilla.',
      );
    }
    const result = await this.sendWhatsapp(cfg, { ...campaign, webOrigin }, number, actor.fullName);
    if (result.status === 'enviado') return { ok: true };
    throw new BadRequestException(result.detail ?? 'WhatsApp no está conectado.');
  }

  private audit(campaign: MessageCampaign, actor: Actor, action: string, reason: string): void {
    this.store.persistAndAudit({
      organizationId: campaign.organizationId,
      branchId: campaign.branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action,
      targetType: 'message_campaign',
      targetId: campaign.id,
      reason,
    });
  }

  // ---------- Envío ----------

  /** Empieza lo programado y avanza lo que se está enviando */
  async sweep(now = new Date()): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      for (const campaign of this.all()) {
        const { organizationId, branchId } = campaign;
        try {
          if (campaign.status === 'programada') {
            const { date, time } = this.clock(organizationId, branchId, now);
            if (campaign.scheduledFor! > `${date}T${time}` || !this.entitled(campaign)) continue;
            this.startScheduled(campaign);
          }
          if (campaign.status === 'enviando' && this.entitled(campaign)) {
            await this.deliver(campaign, now);
          }
          this.forget(campaign, now.getTime());
        } catch (error) {
          this.logger.warn(`Campaña sin revisar: ${(error as Error)?.name ?? 'error'}`);
        }
      }
    } finally {
      this.sweeping = false;
    }
  }

  private startScheduled(campaign: MessageCampaign): void {
    try {
      this.start(campaign);
    } catch (error) {
      Object.assign(campaign, {
        status: 'detenida',
        scheduledFor: null,
        detail: (error as Error).message,
      });
    }
    this.store.persistAndAudit();
  }

  private pause(campaign: MessageCampaign, detail: string): void {
    if (campaign.detail === detail) return;
    campaign.detail = detail;
    this.store.persistAndAudit();
  }

  /** Cuántos salieron hoy por WhatsApp en campañas de la sucursal */
  private sentToday(branchId: string, organizationId: string, now: Date): number {
    const { date } = this.clock(organizationId, branchId, now);
    return this.campaigns(branchId)
      .filter((c) => c.channel === 'whatsapp')
      .flatMap((c) => c.recipients)
      .filter(
        (r) =>
          r.at &&
          r.status !== 'omitido' &&
          now.getTime() - Date.parse(r.at) < DAY &&
          this.clock(organizationId, branchId, new Date(r.at)).date === date,
      ).length;
  }

  private async deliver(campaign: MessageCampaign, now: Date): Promise<void> {
    const { organizationId, branchId, channel } = campaign;
    const limits = this.automations.limits(organizationId, branchId);
    const hour = Number(this.clock(organizationId, branchId, now).time.slice(0, 2));
    if (hour < limits.fromHour || hour >= limits.toHour) {
      return this.pause(campaign, `Continúa entre las ${limits.fromHour}:00 y las ${limits.toHour}:00.`);
    }
    const qr =
      channel === 'whatsapp' &&
      this.automations.config(organizationId, branchId)?.whatsappProvider === 'evolution_api';
    let left: number = qr ? PER_SWEEP.qr : PER_SWEEP.meta;
    if (qr) {
      const today = LIMITS.qrPerDay - this.sentToday(branchId, organizationId, now);
      if (today <= 0) {
        return this.pause(
          campaign,
          `Hoy ya salieron ${LIMITS.qrPerDay}. Sigue mañana para que WhatsApp no bloquee tu número.`,
        );
      }
      left = Math.min(left, today);
    }
    campaign.detail = '';
    const rejected: CampaignRecipient[] = [];
    let unsure = 0;
    while (left > 0) {
      // Se pudo detener o eliminar mientras se enviaba el anterior
      if (campaign.status !== 'enviando' || !this.campaigns(branchId).includes(campaign)) return;
      const next = campaign.recipients.find((r) => r.status === 'pendiente');
      if (!next) break;
      next.status = 'enviando';
      next.at = new Date().toISOString();
      const outcome = await this.sendTo(campaign, next);
      if (outcome.kind === 'omitido') {
        Object.assign(next, { status: 'omitido', detail: outcome.detail, at: undefined });
        continue;
      }
      left -= 1;
      if (outcome.kind === 'enviado') {
        Object.assign(next, { status: 'enviado', detail: '', messageId: outcome.messageId });
        rejected.length = 0;
        unsure = 0;
      } else if (outcome.kind === 'dudoso') {
        Object.assign(next, { status: 'fallido', detail: MAYBE });
        unsure += 1;
      } else {
        Object.assign(next, { status: 'fallido', detail: outcome.detail });
        rejected.push(next);
      }
      const account = outcome.kind === 'rechazado' && outcome.account;
      if (account || rejected.length >= MAX_REJECTED || unsure >= MAX_REJECTED) {
        // Los rechazados no recibieron nada: se intentan otra vez al continuar
        for (const r of rejected) Object.assign(r, { status: 'pendiente', detail: '', at: undefined });
        campaign.detail =
          outcome.kind === 'rechazado'
            ? outcome.detail
            : `${CAMPAIGN_CHANNEL_LABELS[channel]} dejó de responder. Continúa el envío en unos minutos.`;
        if (campaign.status === 'enviando') campaign.status = 'detenida';
      }
      this.store.persistAndAudit();
    }
    if (campaign.status === 'enviando' && !campaign.recipients.some((r) => r.status === 'pendiente')) {
      Object.assign(campaign, { status: 'enviada', detail: '', finishedAt: new Date().toISOString() });
    }
    this.store.persistAndAudit();
  }

  private body(campaign: MessageCampaign, name: string): { text: string; link: string } {
    const link = campaign.link ? `${campaign.webOrigin}/l/${campaign.link.code}` : '';
    const text = renderCampaign(campaign.text, {
      nombre: name,
      negocio: this.automations.business(campaign.organizationId),
      enlace: link,
    });
    const footer = campaign.channel === 'whatsapp' ? OPT_OUT_LINE : SOCIAL_OPT_OUT_LINE;
    return { text: `${text}\n\n${footer}`, link };
  }

  private async sendWhatsapp(
    cfg: WhatsAppBotConfig,
    campaign: MessageCampaign,
    phone: string,
    name: string,
  ) {
    const number = whatsappNumber(phone)!;
    const { text, link } = this.body(campaign, name);
    const address = this.automations.conversation(cfg, phone)?.replyAddress ?? number;
    // Con QR no hay plantillas; con Meta la plantilla sale igual para todos
    const result =
      campaign.templateName && cfg.whatsappProvider === 'whatsapp_cloud_api'
        ? await this.sender.sendTemplate(
            cfg,
            address,
            { name: campaign.templateName, language: campaign.templateLanguage },
            [
              name.trim().split(/\s+/)[0] || 'cliente',
              this.automations.business(campaign.organizationId),
              ...(link ? [link] : []),
            ],
          )
        : await this.sender.sendText(cfg, address, text);
    return { ...result, text, number };
  }

  private async sendTo(campaign: MessageCampaign, r: CampaignRecipient): Promise<Outcome> {
    const { organizationId, branchId, channel } = campaign;
    if (channel !== 'whatsapp') return this.sendSocial(campaign, r);
    const customer = (this.store.getRawDatabase().customersByOrg[organizationId] ?? []).find(
      (c) => c.id === r.id,
    );
    if (!customer || !canReceivePromos(customer, 'whatsapp') || customer.phone !== r.phone) {
      return { kind: 'omitido', detail: 'Ya no acepta promociones o cambió su teléfono.' };
    }
    const cfg = this.automations.config(organizationId, branchId);
    if (!cfg || !this.automations.connected(cfg)) {
      return { kind: 'rechazado', detail: 'WhatsApp no está conectado.', account: true };
    }
    if (this.automations.conversation(cfg, r.phone)?.botPaused) {
      return { kind: 'omitido', detail: 'Tu equipo lo estaba atendiendo.' };
    }
    if (!campaign.templateName && !this.automations.windowOpen(cfg, r.phone)) {
      return { kind: 'omitido', detail: 'Pasaron 24 horas desde su último mensaje y falta plantilla.' };
    }
    // Se guarda antes de enviar: si el servidor se apaga a la mitad, no se manda dos veces
    this.store.persistAndAudit();
    const result = await this.sendWhatsapp(cfg, campaign, r.phone, customer.name);
    if (result.status === 'enviado') {
      this.assistant.recordAutomatic(cfg, {
        phone: `+${result.number}`,
        name: customer.name,
        text: result.text,
        eventId: `campana:${campaign.id}:${r.id}`,
        messageId: result.messageId,
      });
      return { kind: 'enviado', messageId: result.messageId };
    }
    if (result.unsure) return { kind: 'dudoso' };
    return {
      kind: 'rechazado',
      detail: result.detail ?? 'WhatsApp no está conectado.',
      account: result.status === 'sin_conexion',
    };
  }

  private async sendSocial(campaign: MessageCampaign, r: CampaignRecipient): Promise<Outcome> {
    const connection = this.social.connection(campaign.organizationId, campaign.branchId);
    if (!connection) {
      return { kind: 'rechazado', detail: 'La cuenta no está conectada.', account: true };
    }
    const contact = this.social.contacts(campaign.branchId).find((c) => c.id === r.id);
    if (!contact || !this.social.open(contact)) {
      return { kind: 'omitido', detail: 'Pasaron 24 horas desde su último mensaje o pidió la baja.' };
    }
    contact.lastPromoAt = new Date().toISOString();
    this.store.persistAndAudit();
    const result = await this.social.send(connection, contact, this.body(campaign, contact.name).text);
    if (result.ok) return { kind: 'enviado', messageId: result.messageId };
    if (result.unsure) return { kind: 'dudoso' };
    delete contact.lastPromoAt;
    return { kind: 'rechazado', detail: result.detail };
  }

  /** Meta avisa después si el WhatsApp se entregó, se leyó o falló */
  status(organizationId: string, branchId: string, messageId: string, status: string): void {
    if (!messageId || !['delivered', 'read', 'failed'].includes(status)) return;
    for (const campaign of this.store.getRawDatabase().messageCampaignsByBranch?.[branchId] ?? []) {
      if (campaign.organizationId !== organizationId) continue;
      const r = campaign.recipients.find((x) => x.messageId === messageId);
      if (!r) continue;
      if (status === 'failed') {
        Object.assign(r, { status: 'fallido', detail: 'WhatsApp no pudo entregarlo.' });
      } else {
        r.delivered = true;
        if (status === 'read') r.read = true;
      }
      return this.saveSoon();
    }
  }

  /** Llegan muchos avisos seguidos: se guardan juntos */
  private saveSoon(): void {
    if (this.flush) return;
    this.flush = setTimeout(() => {
      this.flush = undefined;
      this.store.persistAndAudit();
    }, FLUSH_MS);
    this.flush.unref();
  }

  private forget(campaign: MessageCampaign, now: number): void {
    if (
      campaign.status !== 'enviada' ||
      campaign.closedStats ||
      now - Date.parse(campaign.finishedAt ?? campaign.updatedAt) < KEPT_MS
    ) {
      return;
    }
    campaign.closedStats = campaignStats(campaign.recipients);
    campaign.recipients = [];
    this.store.persistAndAudit();
  }
}
