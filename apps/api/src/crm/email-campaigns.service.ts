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
  canReceivePromos,
  EMAIL_LIMITS as LIMITS,
  EMAIL_SEGMENT_LABELS,
  emailStats,
  inSegment,
  isEmailAddress,
  type CustomerRecord,
  type EmailAudience,
  type EmailCampaign,
  type EmailCampaignSummary,
  type EmailRecipient,
  type EmailSegment,
  type EmailState,
  type PublicEmailOptOut,
  type SaveEmailCampaignInput,
} from '@mesa-norte/contracts';
import { randomUUID } from 'node:crypto';
import { localClock } from '../common/local-clock';
import { RateLimit } from '../common/rate-limit';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { CustomerInsightsService } from './customer-insights.service';
import { EmailService, type Actor, type Origins } from './email.service';

const MINUTE = 60_000;
/** Máximo de Mailjet por llamada */
const BATCH = 50;
/** Salen de a poco: un envío de golpe se parece al correo no deseado */
const BATCHES_PER_SWEEP = 6;
/** La lista de quién lo recibió se borra después; quedan las cifras */
const KEPT_MS = 90 * 86_400_000;
const FLUSH_MS = 30_000;
const MAX_TESTS_PER_HOUR = 10;
const MAYBE = 'Mailjet no confirmó el envío. Puede que sí haya llegado, por eso no se repite.';

const line = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '';

/** Campañas de correo de cada sucursal */
@Injectable()
export class EmailCampaignsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailCampaignsService.name);
  private readonly tests = new RateLimit(60 * MINUTE);
  private timer?: NodeJS.Timeout;
  private flush?: NodeJS.Timeout;
  private sweeping = false;

  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
    @Inject(CustomerInsightsService) private readonly insights: CustomerInsightsService,
    @Inject(EmailService) private readonly email: EmailService,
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
    for (const campaign of this.all()) {
      for (const r of campaign.recipients) {
        if (r.status !== 'enviando') continue;
        Object.assign(r, { status: 'fallido', detail: MAYBE });
        changed = true;
      }
    }
    if (changed) this.store.persistAndAudit();
  }

  private all(): EmailCampaign[] {
    return Object.values(this.store.getRawDatabase().emailCampaignsByBranch ?? {}).flat();
  }

  private campaigns(branchId: string): EmailCampaign[] {
    return ((this.store.getRawDatabase().emailCampaignsByBranch ??= {})[branchId] ??= []);
  }

  private find(organizationId: string, branchId: string, id: string): EmailCampaign {
    const campaign = this.campaigns(branchId).find(
      (c) => c.id === id && c.organizationId === organizationId,
    );
    if (!campaign) throw new NotFoundException('Este correo ya no existe.');
    return campaign;
  }

  private clock(organizationId: string, branchId: string, at = new Date()) {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    return localClock(at, branch?.timezone ?? 'America/Mexico_City');
  }

  private entitled(organizationId: string, branchId: string): boolean {
    if (this.saas.isBlocked(organizationId)) return false;
    try {
      this.saas.assertModuleEntitled(organizationId, branchId, 'crm');
      return true;
    } catch {
      return false;
    }
  }

  // ---------- A quién ----------

  /** Clientes que aceptan correos, sin repetir direcciones */
  private reachable(organizationId: string): CustomerRecord[] {
    const seen = new Set<string>();
    return (this.store.getRawDatabase().customersByOrg[organizationId] ?? []).filter((c) => {
      const email = c.email.toLowerCase();
      if (!canReceivePromos(c, 'email') || !isEmailAddress(email) || seen.has(email)) return false;
      seen.add(email);
      return true;
    });
  }

  private selector(organizationId: string, branchId: string) {
    const db = this.store.getRawDatabase();
    const branchIds = db.branches.filter((b) => b.organizationId === organizationId).map((b) => b.id);
    const insights = this.insights.insights(organizationId, branchIds);
    const { date } = this.clock(organizationId, branchId);
    return (c: CustomerRecord, segment: EmailSegment) =>
      segment === 'todos' || inSegment(c, insights[c.id], segment, date);
  }

  private chosen(campaign: EmailCampaign): CustomerRecord[] {
    const { segment, tag } = campaign.audience;
    const matches = this.selector(campaign.organizationId, campaign.branchId);
    const wanted = tag.toLowerCase();
    return this.reachable(campaign.organizationId).filter(
      (c) =>
        matches(c, segment) && (!wanted || (c.tags ?? []).some((t) => t.toLowerCase() === wanted)),
    );
  }

  // ---------- Administración ----------

  private summary({ recipients, closedStats, ...campaign }: EmailCampaign): EmailCampaignSummary {
    return { ...campaign, stats: closedStats ?? emailStats(recipients) };
  }

  state(organizationId: string, branchId: string, isOwner: boolean): EmailState {
    const db = this.store.getRawDatabase();
    const connection = this.email.connection(organizationId);
    const reachable = this.reachable(organizationId);
    const matches = this.selector(organizationId, branchId);
    const tags = new Map<string, { tag: string; count: number }>();
    for (const tag of reachable.flatMap((c) => c.tags ?? [])) {
      const entry = tags.get(tag.toLowerCase()) ?? { tag, count: 0 };
      entry.count += 1;
      tags.set(tag.toLowerCase(), entry);
    }
    const store = db.storefrontByBranch[branchId];
    const { date, time } = this.clock(organizationId, branchId);
    return {
      today: date,
      time,
      business: this.store.findOrganizationById(organizationId)?.name ?? '',
      isOwner,
      connection: connection && {
        maskedKey: connection.maskedKey,
        fromEmail: connection.fromEmail,
        fromName: connection.fromName,
        replyTo: connection.replyTo,
        address: connection.address,
        tracking: connection.tracking,
        trackingDetail: connection.trackingDetail,
        connectedAt: connection.connectedAt,
      },
      campaigns: this.campaigns(branchId)
        .filter((c) => c.organizationId === organizationId)
        .map((c) => this.summary(c)),
      reach: Object.fromEntries(
        (Object.keys(EMAIL_SEGMENT_LABELS) as EmailSegment[]).map((segment) => [
          segment,
          reachable.filter((c) => matches(c, segment)).length,
        ]),
      ) as EmailState['reach'],
      tags: [...tags.values()].sort((a, b) => a.tag.localeCompare(b.tag)),
      photos: (db.storeDesignByBranch?.[branchId]?.images ?? []).filter((i) => i.kind === 'foto'),
      design: store?.design ?? null,
      hasStore: Boolean(store),
      pages: [
        ...(store ? [{ title: 'Tienda en línea', path: `/tienda?slug=${encodeURIComponent(store.slug)}` }] : []),
        { title: 'Reservar mesa', path: `/reservar?sucursal=${encodeURIComponent(branchId)}` },
        ...(db.promoPagesByBranch?.[branchId] ?? [])
          .filter((p) => p.organizationId === organizationId && p.published)
          .map((p) => ({ title: `Página: ${p.title}`, path: `/p/${p.slug}` })),
        ...(db.formsByBranch?.[branchId] ?? [])
          .filter((f) => f.organizationId === organizationId && f.active)
          .map((f) => ({ title: `Formulario: ${f.title}`, path: `/f/${f.slug}` })),
      ],
    };
  }

  save(
    organizationId: string,
    branchId: string,
    id: string | null,
    input: SaveEmailCampaignInput,
    actor: Actor,
  ): { campaign: EmailCampaignSummary; reach: number } {
    const existing = id ? this.find(organizationId, branchId, id) : null;
    if (existing && existing.status !== 'borrador') {
      throw new ConflictException(
        existing.status === 'programada'
          ? 'Cancela la programación antes de cambiar el correo.'
          : 'Este correo ya se envió. Haz una copia para cambiarlo.',
      );
    }
    if (!existing && this.campaigns(branchId).length >= LIMITS.campaigns) {
      throw new BadRequestException(`Puedes guardar hasta ${LIMITS.campaigns} correos. Elimina alguno.`);
    }
    const segment = input.audience?.segment ?? existing?.audience.segment ?? 'todos';
    if (!Object.hasOwn(EMAIL_SEGMENT_LABELS, segment)) {
      throw new BadRequestException('Elige a quién se le envía.');
    }
    const audience: EmailAudience = {
      segment,
      tag: line(input.audience?.tag ?? existing?.audience.tag, 30),
    };
    const content = this.email.readContent(
      branchId,
      existing?.content ?? null,
      input.content ?? {},
      false,
    );
    const name = line(input.name ?? existing?.name, LIMITS.name) || content.subject.slice(0, LIMITS.name);
    if (name.length < 3) throw new BadRequestException('Escribe un nombre o el asunto del correo.');
    const now = new Date().toISOString();
    const campaign: EmailCampaign = existing ?? {
      id: `correo-${randomUUID()}`,
      organizationId,
      branchId,
      name,
      content,
      audience,
      status: 'borrador',
      scheduledFor: null,
      detail: '',
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      finishedAt: null,
      recipients: [],
    };
    Object.assign(campaign, { name, content, audience, updatedAt: now });
    if (!existing) this.campaigns(branchId).unshift(campaign);
    this.audit(campaign, actor, 'email.saved', `Guardó el correo «${name}»`);
    return { campaign: this.summary(campaign), reach: this.chosen(campaign).length };
  }

  remove(organizationId: string, branchId: string, id: string, actor: Actor): { ok: true } {
    const campaign = this.find(organizationId, branchId, id);
    if (campaign.status === 'enviando') {
      throw new ConflictException('Primero detén el envío.');
    }
    const all = this.campaigns(branchId);
    all.splice(all.indexOf(campaign), 1);
    this.audit(campaign, actor, 'email.deleted', `Eliminó el correo «${campaign.name}»`);
    return { ok: true };
  }

  recipients(organizationId: string, branchId: string, id: string): { recipients: EmailRecipient[] } {
    return { recipients: this.find(organizationId, branchId, id).recipients };
  }

  /** Envía ahora o deja programado */
  launch(
    organizationId: string,
    branchId: string,
    id: string,
    scheduledFor: unknown,
    origins: Origins,
    actor: Actor,
  ): { campaign: EmailCampaignSummary } {
    const campaign = this.find(organizationId, branchId, id);
    if (campaign.status !== 'borrador') throw new ConflictException('Este correo ya se envió o está programado.');
    this.email.refreshOrigins(organizationId, origins);
    this.email.assertComplete(campaign.content);
    this.assertAudience(campaign);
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
      if (when <= `${date}T${time}`) throw new BadRequestException('Elige un momento que todavía no pasa.');
      campaign.status = 'programada';
      campaign.scheduledFor = when;
      this.audit(campaign, actor, 'email.scheduled', `Programó el correo «${campaign.name}» para ${when.replace('T', ' ')}`);
    } else {
      this.start(campaign);
      this.audit(
        campaign,
        actor,
        'email.started',
        `Envió el correo «${campaign.name}» a ${campaign.recipients.length} clientes`,
      );
      void this.sweep();
    }
    return { campaign: this.summary(campaign) };
  }

  private assertAudience(campaign: EmailCampaign): CustomerRecord[] {
    const chosen = this.chosen(campaign);
    if (chosen.length === 0) {
      throw new BadRequestException('Ningún cliente de ese grupo acepta correos todavía.');
    }
    if (chosen.length > LIMITS.recipients) {
      throw new BadRequestException(
        `Son ${chosen.length} clientes y el máximo por correo es ${LIMITS.recipients}. Elige un grupo o una etiqueta.`,
      );
    }
    return chosen;
  }

  private start(campaign: EmailCampaign): void {
    campaign.recipients = this.assertAudience(campaign).map((c) => ({
      customerId: c.id,
      name: c.name,
      email: c.email.toLowerCase(),
      status: 'pendiente',
      detail: '',
    }));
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
  ): { campaign: EmailCampaignSummary } {
    const campaign = this.find(organizationId, branchId, id);
    const from = campaign.status;
    if (action === 'cancelar' && from === 'programada') {
      Object.assign(campaign, { status: 'borrador', scheduledFor: null });
    } else if (action === 'detener' && from === 'enviando') {
      Object.assign(campaign, { status: 'detenida', detail: 'La detuviste antes de terminar.' });
    } else if (action === 'continuar' && from === 'detenida') {
      if (!this.email.connection(organizationId)) {
        throw new ConflictException('Primero conecta tu cuenta de Mailjet.');
      }
      if (campaign.recipients.length === 0) this.start(campaign);
      Object.assign(campaign, { status: 'enviando', detail: '' });
    } else {
      throw new ConflictException('El envío cambió. Actualiza la página.');
    }
    this.audit(campaign, actor, 'email.changed', `Correo «${campaign.name}»: ${String(action)}`);
    if (action === 'continuar') void this.sweep();
    return { campaign: this.summary(campaign) };
  }

  async test(
    organizationId: string,
    branchId: string,
    input: { content?: SaveEmailCampaignInput['content']; to?: unknown },
    origins: Origins,
    actor: Actor,
  ): Promise<{ ok: true }> {
    const to = line(input.to, 254).toLowerCase();
    if (!isEmailAddress(to)) throw new BadRequestException('Escribe un correo válido para la prueba.');
    const content = this.email.readContent(branchId, null, input.content ?? {}, true);
    this.email.refreshOrigins(organizationId, origins);
    if (!this.tests.allow(organizationId, MAX_TESTS_PER_HOUR)) {
      throw new BadRequestException('Ya mandaste varias pruebas. Espera una hora.');
    }
    const result = await this.email.send(
      organizationId,
      branchId,
      { ...content, subject: `Prueba: ${content.subject}` },
      [{ customerId: '', name: actor.fullName, email: to, customId: 'prueba' }],
    );
    const outcome = result.ok ? result.outcomes[0]! : null;
    if (outcome?.kind === 'enviado') return { ok: true };
    throw new BadRequestException(
      !result.ok
        ? result.detail
        : outcome?.kind === 'rechazado'
          ? outcome.detail
          : 'Mailjet no confirmó la prueba. Revisa tu bandeja antes de repetirla.',
    );
  }

  private audit(campaign: EmailCampaign, actor: Actor, action: string, reason: string): void {
    this.store.persistAndAudit({
      organizationId: campaign.organizationId,
      branchId: campaign.branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action,
      targetType: 'email_campaign',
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
            if (campaign.scheduledFor! > `${date}T${time}` || !this.entitled(organizationId, branchId)) continue;
            this.startScheduled(campaign);
          }
          if (campaign.status === 'enviando' && this.entitled(organizationId, branchId)) {
            await this.deliver(campaign);
          }
          this.forget(campaign, now.getTime());
        } catch (error) {
          this.logger.warn(`Correo sin revisar: ${(error as Error)?.name ?? 'error'}`);
        }
      }
    } finally {
      this.sweeping = false;
    }
  }

  private startScheduled(campaign: EmailCampaign): void {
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

  private async deliver(campaign: EmailCampaign): Promise<void> {
    const { organizationId, branchId } = campaign;
    for (let turn = 0; turn < BATCHES_PER_SWEEP; turn += 1) {
      // Se pudo detener o eliminar mientras se enviaba la tanda anterior
      if (campaign.status !== 'enviando' || !this.campaigns(branchId).includes(campaign)) return;
      const waiting = campaign.recipients.filter((r) => r.status === 'pendiente').slice(0, BATCH);
      const customers = new Map(
        (this.store.getRawDatabase().customersByOrg[organizationId] ?? []).map((c) => [c.id, c]),
      );
      const batch = waiting.filter((r) => {
        const customer = customers.get(r.customerId);
        if (customer && canReceivePromos(customer, 'email') && customer.email.toLowerCase() === r.email) {
          return true;
        }
        Object.assign(r, { status: 'omitido', detail: 'Ya no acepta correos o cambió su dirección.' });
        return false;
      });
      if (batch.length > 0) {
        for (const r of batch) r.status = 'enviando';
        // Se guarda antes de enviar: si el servidor se apaga a la mitad, no se manda dos veces
        this.store.persistAndAudit();
        const result = await this.email.send(
          organizationId,
          branchId,
          campaign.content,
          batch.map((r) => ({ ...r, customId: `c|${campaign.id}|${r.customerId}` })),
        );
        if (!result.ok) {
          for (const r of batch) r.status = 'pendiente';
          campaign.detail = result.detail;
          if (!result.wait && campaign.status === 'enviando') campaign.status = 'detenida';
          this.store.persistAndAudit();
          return;
        }
        // Si no aceptó ninguno, el problema es de la cuenta o del correo, no de cada cliente
        if (batch.length > 1 && result.outcomes.every((o) => o.kind === 'rechazado')) {
          for (const r of batch) r.status = 'pendiente';
          campaign.detail = (result.outcomes[0] as { detail: string }).detail;
          if (campaign.status === 'enviando') campaign.status = 'detenida';
          this.store.persistAndAudit();
          return;
        }
        batch.forEach((r, i) => {
          const outcome = result.outcomes[i]!;
          r.status = outcome.kind === 'enviado' ? 'enviado' : 'fallido';
          r.detail = outcome.kind === 'enviado' ? '' : outcome.kind === 'dudoso' ? MAYBE : outcome.detail;
        });
        const unsure = result.outcomes.every((o) => o.kind === 'dudoso');
        campaign.detail = unsure ? 'Mailjet dejó de responder. Continúa el envío en unos minutos.' : '';
        if (unsure && campaign.status === 'enviando') campaign.status = 'detenida';
      }
      if (campaign.status === 'enviando' && !campaign.recipients.some((r) => r.status === 'pendiente')) {
        Object.assign(campaign, { status: 'enviada', detail: '', finishedAt: new Date().toISOString() });
      }
      this.store.persistAndAudit();
    }
  }

  private forget(campaign: EmailCampaign, now: number): void {
    if (
      campaign.status !== 'enviada' ||
      campaign.closedStats ||
      now - Date.parse(campaign.finishedAt ?? campaign.updatedAt) < KEPT_MS
    ) {
      return;
    }
    campaign.closedStats = emailStats(campaign.recipients);
    campaign.recipients = [];
    this.store.persistAndAudit();
  }

  // ---------- Lo que pasa después ----------

  /** Avisos de Mailjet. Lo que no se reconoce se ignora para que no los repita */
  receive(organizationId: string, hook: string, body: unknown): { ok: true } {
    if (!this.email.validHook(organizationId, hook)) throw new NotFoundException();
    for (const event of (Array.isArray(body) ? body : [body]).slice(0, 2000)) {
      if (event && typeof event === 'object') {
        this.apply(organizationId, event as Record<string, unknown>);
      }
    }
    this.saveSoon();
    return { ok: true };
  }

  private apply(organizationId: string, event: Record<string, unknown>): void {
    const [, campaignId = '', customerId = ''] = String(event.CustomID ?? '').split('|');
    if (!customerId) return;
    const mark = (change: Partial<EmailRecipient>) => {
      const r = this.recipientOf(organizationId, campaignId, customerId);
      if (r) Object.assign(r, change);
    };
    switch (event.event) {
      case 'open':
        return mark({ opened: true });
      case 'click':
        return mark({ opened: true, clicked: true });
      case 'bounce':
      case 'blocked':
        if (event.hard_bounce === true) {
          this.email.markBounced(organizationId, customerId, String(event.email ?? ''));
        }
        return mark({
          bounced: true,
          detail:
            event.hard_bounce === true
              ? 'La dirección no existe. No se le volverá a escribir hasta que la corrijas.'
              : 'Su servidor de correo no lo aceptó.',
        });
      case 'spam':
      case 'unsub':
        this.email.revoke(organizationId, customerId);
        return mark({
          unsubscribed: true,
          detail: event.event === 'spam' ? 'Lo marcó como correo no deseado.' : 'Pidió no recibir más correos.',
        });
    }
  }

  private recipientOf(
    organizationId: string,
    campaignId: string,
    customerId: string,
  ): EmailRecipient | undefined {
    return this.all()
      .find((c) => c.id === campaignId && c.organizationId === organizationId)
      ?.recipients.find((r) => r.customerId === customerId);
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

  optOut(token: string): PublicEmailOptOut {
    const { organizationId, customerId, ref } = this.email.optOut(token);
    const r = this.recipientOf(organizationId, ref.split('|')[1] ?? '', customerId);
    if (r && !r.unsubscribed) {
      Object.assign(r, { unsubscribed: true, detail: 'Pidió no recibir más correos.' });
      this.saveSoon();
    }
    return { ...this.email.optOutInfo(token), done: true };
  }
}
