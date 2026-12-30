import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type {
  OwnerAlertLevel,
  OwnerAssistantRecord,
  OwnerAssistantState,
  TaskRecord,
  UpdateOwnerAssistantInput,
  WhatsAppBotConfig,
  WhatsAppConversation,
  FormRecord,
  FormResponse,
} from '@mesa-norte/contracts';
import * as crypto from 'node:crypto';
import { localDate, localHour } from '../finance/bank-ledger';
import { whatsappNumber, WhatsappSenderService } from '../notifications/whatsapp-sender.service';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';
import type { AiImage } from './ai-provider.service';
import { AiWhatsappService, type InboundMedia, type InboundWhatsAppResult } from './ai-whatsapp.service';
import { OwnerReportService } from './owner-report.service';

const MINUTE = 60_000;
const CODE_MS = 15 * MINUTE;
const MAX_WRONG_CODES = 10;
/** Meta cuenta 24 horas; el margen evita que el mensaje llegue tarde */
const WINDOW_MS = 24 * 60 * MINUTE - 5 * MINUTE;
const LATE_MS = 30 * MINUTE;
/** Pasado este tiempo el resumen de la mañana ya no se manda */
const SUMMARY_GRACE_HOURS = 3;
const MAX_SUMMARY_ATTEMPTS = 3;
const MAX_REPLIES = 20;
const REPLIES_MS = 10 * MINUTE;
const MAX_ALERTS_PER_HOUR = 20;
const ALERT_LEVELS: OwnerAlertLevel[] = ['todas', 'quejas', 'ninguna'];

interface Actor {
  userId: string;
  fullName: string;
}

export interface OwnerMessage {
  id: string;
  /** Identidad ya normalizada: +52… u oculto:… */
  phone: string;
  address: string;
  kind: string;
  content: string;
  sentAtMs: number;
  /** Escucha la nota de voz o baja la imagen */
  read?: () => Promise<InboundMedia | null>;
}

export interface OwnerRequest {
  text: string;
  images?: AiImage[];
}

/** Quien contesta al propietario. Se registra solo al iniciar: el copiloto usa servicios que dependen de este */
export interface OwnerCopilot {
  attend(
    organizationId: string,
    branchId: string,
    request: OwnerRequest,
  ): Promise<{ ok: boolean; text: string }>;
  forget(organizationId: string, branchId: string): void;
}

/**
 * WhatsApp del dueño: resumen de cada mañana, copiloto y avisos de clientes que esperan a una
 * persona. Solo atiende el número que el dueño comprobó con su código.
 */
@Injectable()
export class OwnerAssistantService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OwnerAssistantService.name);
  private readonly codes = new Map<
    string,
    { code: string; expiresAt: number; wrong: number; actor: Actor }
  >();
  private readonly sentAt = new Map<string, number[]>();
  private copilot?: OwnerCopilot;
  private timer?: NodeJS.Timeout;
  private sweeping = false;

  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(AiWhatsappService) private readonly assistant: AiWhatsappService,
    @Inject(OwnerReportService) private readonly report: OwnerReportService,
    @Inject(WhatsappSenderService) private readonly sender: WhatsappSenderService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
  ) {}

  useCopilot(copilot: OwnerCopilot): void {
    this.copilot = copilot;
  }

  onModuleInit(): void {
    this.timer = setInterval(() => void this.sweep(), 5 * MINUTE);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  // ---------- Configuración ----------

  private find(organizationId: string, branchId: string): OwnerAssistantRecord | null {
    const record = this.store.getRawDatabase().ownerAssistantByBranch?.[branchId];
    return record?.organizationId === organizationId ? record : null;
  }

  private record(organizationId: string, branchId: string): OwnerAssistantRecord {
    const saved = this.find(organizationId, branchId);
    if (saved) return saved;
    const fresh: OwnerAssistantRecord = {
      organizationId,
      branchId,
      phone: '',
      address: '',
      verifiedAt: null,
      verifiedBy: '',
      lastMessageAt: null,
      dailyEnabled: true,
      hour: 8,
      alerts: 'todas',
      templateName: '',
      templateLanguage: 'es_MX',
    };
    (this.store.getRawDatabase().ownerAssistantByBranch ??= {})[branchId] = fresh;
    return fresh;
  }

  private pendingCode(branchId: string) {
    const pending = this.codes.get(branchId);
    if (pending && pending.expiresAt <= Date.now()) this.codes.delete(branchId);
    return this.codes.get(branchId) ?? null;
  }

  state(organizationId: string, branchId: string): OwnerAssistantState {
    const cfg = this.assistant.getOrInitConfig(organizationId, branchId);
    const saved = this.record(organizationId, branchId);
    const pending = this.pendingCode(branchId);
    const business = whatsappNumber(
      (cfg.whatsappProvider === 'evolution_api' ? cfg.qrSession?.connectedPhone : null) ||
        cfg.phoneNumber,
    );
    return {
      phone: saved.phone,
      verifiedAt: saved.verifiedAt,
      dailyEnabled: saved.dailyEnabled,
      hour: saved.hour,
      alerts: saved.alerts,
      templateName: saved.templateName,
      templateLanguage: saved.templateLanguage,
      ...(saved.lastDelivery ? { lastDelivery: saved.lastDelivery } : {}),
      pending: pending
        ? {
            code: `RESTIA ${pending.code}`,
            expiresAt: new Date(pending.expiresAt).toISOString(),
            link: business
              ? `https://wa.me/${business}?text=${encodeURIComponent(`RESTIA ${pending.code}`)}`
              : null,
          }
        : null,
      needsTemplate: cfg.whatsappProvider === 'whatsapp_cloud_api' && !saved.templateName,
    };
  }

  /** El número queda comprobado porque el código llega desde ese mismo WhatsApp */
  createCode(organizationId: string, branchId: string, actor: Actor): OwnerAssistantState {
    this.codes.set(branchId, {
      code: String(crypto.randomInt(10_000_000, 100_000_000)),
      expiresAt: Date.now() + CODE_MS,
      wrong: 0,
      actor,
    });
    return this.state(organizationId, branchId);
  }

  update(
    organizationId: string,
    branchId: string,
    input: UpdateOwnerAssistantInput,
    actor: Actor,
  ): OwnerAssistantState {
    const saved = this.record(organizationId, branchId);
    const next = { ...saved };
    if (input.dailyEnabled !== undefined) next.dailyEnabled = input.dailyEnabled === true;
    if (input.hour !== undefined) {
      next.hour = Number(input.hour);
      if (!Number.isInteger(next.hour) || next.hour < 0 || next.hour > 23) {
        throw new BadRequestException('Elige una hora entre 0 y 23.');
      }
    }
    if (input.alerts !== undefined) {
      if (!ALERT_LEVELS.includes(input.alerts)) {
        throw new BadRequestException('Elige qué avisos quieres recibir.');
      }
      next.alerts = input.alerts;
    }
    if (input.templateName !== undefined) {
      next.templateName = String(input.templateName).trim();
      if (next.templateName && !/^[a-z0-9_]{1,512}$/.test(next.templateName)) {
        throw new BadRequestException(
          'El nombre de la plantilla lleva solo minúsculas, números y guion bajo.',
        );
      }
    }
    if (input.templateLanguage !== undefined) {
      next.templateLanguage = String(input.templateLanguage).trim() || 'es_MX';
      if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(next.templateLanguage)) {
        throw new BadRequestException('El idioma de la plantilla se escribe como es_MX.');
      }
    }
    Object.assign(saved, next);
    this.audit(saved, actor, 'owner_assistant.updated', 'Cambió los avisos del propietario');
    return this.state(organizationId, branchId);
  }

  removeNumber(organizationId: string, branchId: string, actor: Actor): OwnerAssistantState {
    const saved = this.record(organizationId, branchId);
    this.codes.delete(branchId);
    this.copilot?.forget(organizationId, branchId);
    Object.assign(saved, {
      phone: '',
      address: '',
      verifiedAt: null,
      verifiedBy: '',
      lastMessageAt: null,
    });
    delete saved.lastDelivery;
    this.audit(saved, actor, 'owner_assistant.number_removed', 'Quitó el número del propietario');
    return this.state(organizationId, branchId);
  }

  /** Muestra el resumen y, si se pide, lo manda en ese momento */
  async summaryNow(
    organizationId: string,
    branchId: string,
    send: boolean,
  ): Promise<{ text: string; state: OwnerAssistantState }> {
    const text = this.report.dailyText(organizationId, branchId);
    if (send) {
      const saved = this.record(organizationId, branchId);
      if (!saved.phone) throw new BadRequestException('Primero da de alta tu número.');
      await this.send(saved, 'resumen', text, this.report.headline(organizationId, branchId));
    }
    return { text, state: this.state(organizationId, branchId) };
  }

  private audit(record: OwnerAssistantRecord, actor: Actor, action: string, reason: string): void {
    this.store.persistAndAudit({
      organizationId: record.organizationId,
      branchId: record.branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action,
      targetType: 'owner_assistant',
      targetId: record.branchId,
      reason,
    });
  }

  // ---------- Mensajes del dueño ----------

  private entitled(record: { organizationId: string; branchId: string }): boolean {
    if (this.saas.isBlocked(record.organizationId)) return false;
    try {
      this.saas.assertModuleEntitled(record.organizationId, record.branchId, 'whatsapp_ia');
      return true;
    } catch {
      return false;
    }
  }

  /** true si el mensaje es del dueño y no debe tratarse como el de un cliente */
  intercept(cfg: WhatsAppBotConfig, message: OwnerMessage): boolean {
    const { organizationId, branchId } = cfg;
    const late = message.sentAtMs > 0 && Date.now() - message.sentAtMs > LATE_MS;
    const activated = !late && this.redeemCode(cfg, message);
    const saved = this.find(organizationId, branchId);
    if (!activated && (!saved?.phone || saved.phone !== message.phone)) return false;

    const owner = this.record(organizationId, branchId);
    if (!this.assistant.claimEvent(organizationId, branchId, message.id)) return true;
    owner.address = message.address;
    if (!late) owner.lastMessageAt = new Date().toISOString();
    this.store.persistAndAudit();
    if (late || !this.entitled(owner) || !this.allow(`reply:${branchId}`, MAX_REPLIES, REPLIES_MS)) {
      return true;
    }
    void this.reply(owner, message, activated).catch((error: unknown) => {
      this.logger.error(`Mensaje del dueño sin atender: ${(error as Error)?.name ?? 'error'}`);
    });
    return true;
  }

  private redeemCode(cfg: WhatsAppBotConfig, message: OwnerMessage): boolean {
    const sent = /^\s*restia\s+(\d{8})\s*$/i.exec(message.content)?.[1];
    const pending = sent ? this.pendingCode(cfg.branchId) : null;
    if (!sent || !pending) return false;
    if (sent !== pending.code) {
      pending.wrong += 1;
      if (pending.wrong >= MAX_WRONG_CODES) this.codes.delete(cfg.branchId);
      return false;
    }
    this.codes.delete(cfg.branchId);
    this.copilot?.forget(cfg.organizationId, cfg.branchId);
    const saved = this.record(cfg.organizationId, cfg.branchId);
    saved.phone = message.phone;
    saved.verifiedAt = new Date().toISOString();
    saved.verifiedBy = pending.actor.fullName;
    delete saved.lastDelivery;
    this.audit(
      saved,
      pending.actor,
      'owner_assistant.number_verified',
      'Dio de alta el número del propietario con un código enviado por WhatsApp',
    );
    return true;
  }

  /** Límite de mensajes por periodo: otro asistente contestando no debe agotar los créditos */
  private allow(key: string, max: number, periodMs: number): boolean {
    const recent = (this.sentAt.get(key) ?? []).filter((at) => Date.now() - at < periodMs);
    const allowed = recent.length < max;
    if (allowed) recent.push(Date.now());
    this.sentAt.set(key, recent);
    return allowed;
  }

  private async reply(
    owner: OwnerAssistantRecord,
    message: OwnerMessage,
    activated: boolean,
  ): Promise<void> {
    if (activated) {
      const daily = owner.dailyEnabled
        ? `Cada día a las ${owner.hour}:00 te mando cómo va el negocio.`
        : '';
      return this.send(
        owner,
        'respuesta',
        `Listo, este número quedó registrado como el del propietario. ${daily}\n\nSoy tu copiloto. Pregúntame cuál es tu platillo más rentable o pídeme crear un producto; te pido confirmar antes de cambiar algo. Escribe *resumen* para ver cómo vas.`,
      );
    }
    const cfg = this.assistant.getOrInitConfig(owner.organizationId, owner.branchId);
    void this.sender.showTyping(cfg, owner.address, message.id);
    const media = message.kind === 'text' ? null : await message.read?.();
    const image = media?.image;
    if (message.kind !== 'text' && !media?.transcript && !image) {
      return this.send(
        owner,
        'respuesta',
        'No pude abrir ese archivo. ¿Me lo escribes, por favor?',
      );
    }
    const text = (media?.transcript ?? message.content.replace(/^\[Imagen\]/, '')).trim().slice(0, 2000);
    if (/^(resumen|detalle|ver detalle|men[uú]|ayuda|hola)[\s.!¡]*$/i.test(text)) {
      return this.send(owner, 'respuesta', this.report.dailyText(owner.organizationId, owner.branchId));
    }
    const answer = await this.answer(owner, { text, ...(image ? { images: [image] } : {}) });
    return this.send(owner, 'respuesta', answer);
  }

  /** Lo atiende el copiloto; si no puede, se manda el resumen para no dejar sin respuesta */
  private async answer(owner: OwnerAssistantRecord, message: OwnerRequest): Promise<string> {
    const { organizationId, branchId } = owner;
    const result = await this.copilot?.attend(organizationId, branchId, message);
    if (result?.ok) return result.text;
    const why = result?.text ?? 'El copiloto no está disponible.';
    return `${why} Te dejo el resumen:\n\n${this.report.dailyText(organizationId, branchId)}`.slice(0, 4000);
  }

  // ---------- Avisos ----------

  /** Un cliente se quejó o necesita a una persona. Nunca lanza */
  async notifyHandOff(
    conv: WhatsAppConversation,
    handOff: NonNullable<InboundWhatsAppResult['handOff']>,
  ): Promise<void> {
    try {
      const owner = this.find(conv.organizationId, conv.branchId);
      if (!owner?.phone || owner.alerts === 'ninguna') return;
      if (owner.alerts === 'quejas' && !handOff.complaint) return;
      if (!this.entitled(owner)) return;
      if (!this.allow(`alert:${conv.branchId}`, MAX_ALERTS_PER_HOUR, 60 * MINUTE)) return;
      const said =
        conv.messages.filter((m) => m.sender === 'customer').at(-1)?.content.slice(0, 300) ?? '';
      const phone = conv.customerPhone.startsWith('oculto:')
        ? 'número oculto'
        : conv.customerPhone;
      const reason = /\((.+)\)$/.exec(handOff.reason)?.[1] ?? handOff.reason;
      const about = handOff.summary || `Escribió: «${said}»`;
      const text = [
        handOff.complaint ? '*Queja de un cliente*' : '*Un cliente espera a una persona*',
        `${conv.customerName} · ${phone}`,
        about,
        ...(handOff.summary && said ? [`Su último mensaje: «${said}»`] : []),
        ...(handOff.complaint ? [] : [`Motivo: ${reason}`]),
        '',
        'El asistente dejó de contestarle. Respóndele desde la Bandeja de Restia o desde el WhatsApp del negocio.',
      ].join('\n');
      const short = `${handOff.complaint ? 'queja de' : 'espera respuesta'} ${conv.customerName} (${phone}). ${about}`;
      await this.send(owner, 'aviso', text, short.slice(0, 600));
    } catch (error) {
      this.logger.warn(`Aviso al dueño sin enviar: ${(error as Error)?.name ?? 'error'}`);
    }
  }

  /** Alguien calificó mal en una encuesta. Nunca lanza */
  async notifyLowRating(form: FormRecord, response: FormResponse): Promise<void> {
    try {
      const owner = this.find(form.organizationId, form.branchId);
      if (!owner?.phone || owner.alerts === 'ninguna' || !this.entitled(owner)) return;
      if (!this.allow(`alert:${form.branchId}`, MAX_ALERTS_PER_HOUR, 60 * MINUTE)) return;
      const who = [response.name || 'Sin nombre', response.phone].filter(Boolean).join(' · ');
      const text = [
        `*Calificación baja: ${response.rating} de 5*`,
        form.title,
        who,
        ...response.answers.map((a) => `${a.label}: ${a.value.join(', ').slice(0, 300)}`),
      ].join('\n');
      await this.send(
        owner,
        'aviso',
        text.slice(0, 1500),
        `calificación de ${response.rating} de 5 en «${form.title}» (${who})`.slice(0, 600),
      );
    } catch (error) {
      this.logger.warn(`Aviso al dueño sin enviar: ${(error as Error)?.name ?? 'error'}`);
    }
  }

  /** Una tarea marcada para avisar se venció */
  async notifyTask(task: TaskRecord): Promise<void> {
    const owner = this.find(task.organizationId, task.branchId);
    if (!owner?.phone || !this.entitled(owner)) return;
    if (!this.allow(`alert:${task.branchId}`, MAX_ALERTS_PER_HOUR, 60 * MINUTE)) return;
    const who = task.assigneeName || 'Sin responsable';
    const text = [
      '*Tarea vencida*',
      task.title,
      `Responsable: ${who}`,
      ...(task.customerName ? [`Cliente: ${task.customerName}`] : []),
    ].join('\n');
    await this.send(owner, 'aviso', text, `tarea vencida: ${task.title} (${who})`.slice(0, 600));
  }

  /** Manda los resúmenes que ya tocan. Se revisa cada cinco minutos */
  async sweep(now = new Date()): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const db = this.store.getRawDatabase();
      for (const owner of Object.values(db.ownerAssistantByBranch ?? {})) {
        try {
          await this.sendDaily(owner, now);
        } catch (error) {
          this.logger.warn(`Resumen sin enviar: ${(error as Error)?.name ?? 'error'}`);
        }
      }
    } finally {
      this.sweeping = false;
    }
  }

  private async sendDaily(owner: OwnerAssistantRecord, now: Date): Promise<void> {
    if (!owner.phone || !owner.dailyEnabled) return;
    const branch = this.store.findBranchScoped(owner.organizationId, owner.branchId);
    if (!branch) return;
    const today = localDate(now.toISOString(), branch.timezone);
    const hour = localHour(now.toISOString(), branch.timezone);
    if (owner.lastSummaryOn === today) return;
    if (hour < owner.hour || hour >= owner.hour + SUMMARY_GRACE_HOURS) return;
    if (!this.entitled(owner)) return;
    const { organizationId, branchId } = owner;
    await this.send(
      owner,
      'resumen',
      this.report.dailyText(organizationId, branchId, now),
      this.report.headline(organizationId, branchId, now),
    );
    const attempts = (owner.summaryAttempts ?? 0) + 1;
    const done = owner.lastDelivery?.ok || attempts >= MAX_SUMMARY_ATTEMPTS;
    owner.summaryAttempts = done ? 0 : attempts;
    if (done) owner.lastSummaryOn = today;
    this.store.persistAndAudit();
  }

  /** `short` es la versión de una línea para la plantilla de Meta */
  private async send(
    owner: OwnerAssistantRecord,
    kind: 'resumen' | 'aviso' | 'respuesta',
    text: string,
    short?: string,
  ): Promise<void> {
    const cfg = this.assistant.getOrInitConfig(owner.organizationId, owner.branchId);
    const open =
      cfg.whatsappProvider === 'evolution_api' ||
      Date.now() - Date.parse(owner.lastMessageAt ?? '1970-01-01') < WINDOW_MS;
    let result: { status: string; detail?: string };
    if (open) {
      result = await (kind === 'respuesta'
        ? this.sender.sendReply(cfg, owner.address, text)
        : this.sender.sendText(cfg, owner.address, text));
    } else if (owner.templateName && short) {
      const business =
        this.store.getRawDatabase().organizations.find((o) => o.id === owner.organizationId)?.name ??
        'tu negocio';
      result = await this.sender.sendTemplate(
        cfg,
        owner.address,
        { name: owner.templateName, language: owner.templateLanguage },
        [business, short],
      );
    } else {
      result = {
        status: 'fallido',
        detail:
          'Pasaron más de 24 horas desde tu último mensaje y Meta pide una plantilla aprobada para escribirte.',
      };
    }
    const ok = result.status === 'enviado';
    owner.lastDelivery = {
      kind,
      ok,
      ...(ok ? {} : { detail: result.detail ?? 'WhatsApp no está conectado.' }),
      at: new Date().toISOString(),
    };
    this.store.persistAndAudit();
  }
}
