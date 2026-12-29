import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  AUTOMATION_RECIPES,
  canReceivePromos,
  DEFAULT_AUTOMATION_LIMITS,
  FLOW_VARIABLES,
  lastPurchaseOf,
  linkedCustomer,
  type AutomationKey,
  type AutomationLimits,
  type AutomationRecipe,
  type AutomationRun,
  type AutomationSettings,
  type AutomationsState,
  type BranchAutomations,
  type BranchSummary,
  type CustomerRecord,
  type FormRecord,
  type FormResponse,
  type ReservationRecord,
  type UpdateAutomationsInput,
  type WhatsAppBotConfig,
  type WhatsAppConversation,
} from '@mesa-norte/contracts';
import { randomUUID } from 'node:crypto';
import { AiWhatsappService, type InboundWhatsAppResult } from '../ai/ai-whatsapp.service';
import { fromWallMs, localClock, wallMs } from '../common/local-clock';
import {
  metaTokenKey,
  spokenDate,
  whatsappNumber,
  WhatsappSenderService,
} from '../notifications/whatsapp-sender.service';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { campaignSends } from './campaign-links';
import { CustomerInsightsService, phoneKey } from './customer-insights.service';
import { googleReviewUrl } from './google-review';
import { TasksService } from './tasks.service';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Meta cuenta 24 horas; el margen evita que el mensaje llegue tarde */
const WINDOW_MS = DAY - 5 * MINUTE;
const MAX_ATTEMPTS = 3;
const RETRY_MS = 5 * MINUTE;
/** Un recordatorio a menos de media hora ya no sirve */
const LATEST_REMINDER_MS = 30 * MINUTE;
/** Avisos de reserva que puede recibir un mismo teléfono en un día */
const MAX_NOTICES_PER_PHONE = 6;
/** Las promociones salen de a poco, no todas en el mismo minuto */
const PROMOS_PER_SWEEP = 2;
/** Después de un año sin venir ya no se le insiste */
const FORGOTTEN_MS = 365 * DAY;
const KEPT_MS = 400 * DAY;
const MAX_RATING_TASKS_PER_DAY = 20;
/** Si la noche o los límites lo retrasan, todavía se le pide al día siguiente */
const REVIEW_WINDOW_MS = 2 * DAY;
const SHOWN_RUNS = 200;
export const OPT_OUT_LINE = 'Responde BAJA para no recibir promociones.';
export const REPLY_OPTIONS = 'Responde:\n1 para confirmar\n2 para cambiarla\n3 para cancelarla';

const RECIPES = new Map(AUTOMATION_RECIPES.map((r) => [r.key, r]));
/** WhatsApp de publicidad: cuenta para el límite diario y el descanso entre mensajes */
const isPromo = (run: AutomationRun): boolean =>
  run.recipe === 'flujo' ? run.channel !== 'correo' : (RECIPES.get(run.recipe)?.promo ?? false);

/** Si el cliente cumple años hoy; los del 29 de febrero, el 28 cuando no hay 29 */
export function isBirthday(birthday: string | null | undefined, today: string): boolean {
  const leap = new Date(Date.UTC(Number(today.slice(0, 4)), 1, 29)).getUTCMonth() === 1;
  return (birthday === '02-29' && !leap ? '02-28' : birthday) === today.slice(5);
}

/** Lo que se manda en vez del texto y la plantilla de una receta */
type Message = Pick<AutomationSettings, 'text' | 'templateName' | 'templateLanguage'>;

export interface FlowMessage extends Message {
  enrollmentId: string;
  stepId: string;
  flowName: string;
  customer: CustomerRecord;
}

interface Actor {
  userId: string;
  fullName: string;
}

interface Outgoing {
  recipe: AutomationRun['recipe'];
  flowName?: string;
  /** Lo que hace única a esta ejecución */
  key: string;
  /** Reserva o cliente del que trata */
  subjectId: string;
  customerId: string | null;
  name: string;
  phone: string;
  values: Record<string, string>;
  /** Renglones que se agregan al texto configurado */
  footer?: string;
}

const people = (count: number) => `${count} ${count === 1 ? 'persona' : 'personas'}`;
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';

/** Recetas automáticas de reservas, clientes y equipo */
@Injectable()
export class AutomationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AutomationsService.name);
  private timer?: NodeJS.Timeout;
  private sweeping = false;

  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(AiWhatsappService) private readonly assistant: AiWhatsappService,
    @Inject(WhatsappSenderService) private readonly sender: WhatsappSenderService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
    @Inject(CustomerInsightsService) private readonly insights: CustomerInsightsService,
    @Inject(TasksService) private readonly tasks: TasksService,
  ) {}

  onModuleInit(): void {
    this.closeInterrupted();
    this.timer = setInterval(() => void this.sweep(), MINUTE);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  /** Lo que se estaba enviando al apagarse no se repite: puede que sí haya llegado */
  closeInterrupted(): void {
    let changed = false;
    for (const runs of Object.values(this.store.getRawDatabase().automationRunsByOrg ?? {})) {
      for (const run of runs) {
        if (run.status !== 'enviando') continue;
        run.status = 'fallido';
        run.attempts = MAX_ATTEMPTS;
        run.detail = 'Restia se reinició mientras se enviaba. Puede que sí haya llegado.';
        changed = true;
      }
    }
    if (changed) this.store.persistAndAudit();
  }

  // ---------- Configuración ----------

  private saved(organizationId: string, branchId: string): BranchAutomations | null {
    const record = this.store.getRawDatabase().automationsByBranch?.[branchId];
    return record?.organizationId === organizationId ? record : null;
  }

  limits(organizationId: string, branchId: string): AutomationLimits {
    return this.saved(organizationId, branchId)?.limits ?? DEFAULT_AUTOMATION_LIMITS;
  }

  settings(organizationId: string, branchId: string, key: AutomationKey): AutomationSettings {
    const recipe = RECIPES.get(key)!;
    return {
      enabled: recipe.initiallyOn ?? false,
      amount: recipe.amount?.initial ?? 0,
      text: recipe.defaultText,
      templateName: '',
      templateLanguage: 'es_MX',
      assigneeId: '',
      ...this.saved(organizationId, branchId)?.recipes[key],
    };
  }

  state(organizationId: string, branchId: string): AutomationsState {
    const cfg = this.config(organizationId, branchId);
    return {
      recipes: Object.fromEntries(
        AUTOMATION_RECIPES.map((r) => [r.key, this.settings(organizationId, branchId, r.key)]),
      ) as AutomationsState['recipes'],
      limits: this.limits(organizationId, branchId),
      runs: this.runs(organizationId)
        .filter((r) => r.branchId === branchId)
        .slice(0, SHOWN_RUNS),
      connected: cfg !== null && this.connected(cfg),
      usesMeta: cfg?.whatsappProvider === 'whatsapp_cloud_api',
      whatsappIncluded: this.entitled(organizationId, branchId),
      people: this.tasks.people(organizationId, branchId),
    };
  }

  update(
    organizationId: string,
    branchId: string,
    input: UpdateAutomationsInput,
    actor: Actor,
  ): AutomationsState {
    const saved = this.saved(organizationId, branchId);
    const next: BranchAutomations = {
      organizationId,
      branchId,
      recipes: { ...saved?.recipes },
      limits: { ...this.limits(organizationId, branchId) },
    };
    let reason = 'Cambió los límites de las automatizaciones';
    if (input.recipe !== undefined) {
      const recipe = RECIPES.get(input.recipe);
      if (!recipe) throw new BadRequestException('Esta automatización no existe.');
      const before = this.settings(organizationId, branchId, recipe.key);
      if (
        recipe.key === 'resena_google' &&
        input.settings?.enabled === true &&
        !googleReviewUrl(this.store.getRawDatabase(), organizationId, branchId)
      ) {
        throw new BadRequestException(
          'Primero guarda tu enlace de reseñas de Google en Formularios y encuestas.',
        );
      }
      const after = this.readSettings(recipe, before, input.settings ?? {}, organizationId, branchId);
      next.recipes[recipe.key] = after;
      reason =
        before.enabled === after.enabled
          ? `Ajustó la automatización «${recipe.name}»`
          : `${after.enabled ? 'Encendió' : 'Apagó'} la automatización «${recipe.name}»`;
    }
    if (input.limits) next.limits = this.readLimits(next.limits, input.limits);
    (this.store.getRawDatabase().automationsByBranch ??= {})[branchId] = next;
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'automations.updated',
      targetType: 'automation',
      targetId: input.recipe ?? 'limites',
      reason,
    });
    return this.state(organizationId, branchId);
  }

  private readSettings(
    recipe: AutomationRecipe,
    before: AutomationSettings,
    input: Partial<AutomationSettings>,
    organizationId: string,
    branchId: string,
  ): AutomationSettings {
    const next = { ...before };
    if (input.enabled !== undefined) next.enabled = input.enabled === true;
    if (input.amount !== undefined && recipe.amount) {
      next.amount = Number(input.amount);
      const { min, max, label } = recipe.amount;
      if (!Number.isInteger(next.amount) || next.amount < min || next.amount > max) {
        throw new BadRequestException(`${label}: escribe un número entre ${min} y ${max}.`);
      }
    }
    if (input.text !== undefined && recipe.defaultText) {
      next.text = String(input.text).trim() || recipe.defaultText;
      if (next.text.length > 900) throw new BadRequestException('El mensaje es demasiado largo.');
      const unknown = [...next.text.matchAll(/\{([^{}]*)\}/g)].find(
        ([, name]) => !recipe.variables.includes(name!),
      );
      if (unknown) {
        throw new BadRequestException(
          `Este mensaje no puede usar ${unknown[0]}. Usa: ${recipe.variables.map((v) => `{${v}}`).join(', ')}.`,
        );
      }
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
    if (input.assigneeId !== undefined && recipe.task) {
      next.assigneeId = String(input.assigneeId);
      if (
        next.assigneeId &&
        !this.tasks.people(organizationId, branchId).some((p) => p.id === next.assigneeId)
      ) {
        throw new BadRequestException('Esa persona ya no tiene acceso a la sucursal.');
      }
    }
    return next;
  }

  private readLimits(before: AutomationLimits, input: Partial<AutomationLimits>): AutomationLimits {
    const read = (key: keyof AutomationLimits, min: number, max: number, label: string) => {
      const value = Number(input[key] ?? before[key]);
      if (!Number.isInteger(value) || value < min || value > max) {
        throw new BadRequestException(`${label}: escribe un número entre ${min} y ${max}.`);
      }
      return value;
    };
    const next = {
      fromHour: read('fromHour', 0, 23, 'Hora de inicio'),
      toHour: read('toHour', 1, 24, 'Hora final'),
      promosPerDay: read('promosPerDay', 0, 500, 'Promociones por día'),
      restDays: read('restDays', 1, 90, 'Días de descanso'),
    };
    if (next.fromHour >= next.toHour) {
      throw new BadRequestException('La hora de inicio debe ser antes que la final.');
    }
    return next;
  }

  // ---------- Conexión ----------

  config(organizationId: string, branchId: string): WhatsAppBotConfig | null {
    const cfg = this.store.getRawDatabase().whatsappConfigByBranch[branchId];
    return cfg?.organizationId === organizationId ? cfg : null;
  }

  connected(cfg: WhatsAppBotConfig): boolean {
    return cfg.whatsappProvider === 'evolution_api'
      ? cfg.qrSession?.status === 'connected' && cfg.qrSession.mode === 'evolution_live'
      : Boolean(
          cfg.metaPhoneNumberId &&
            this.store.getRawDatabase().encryptedProviderSecrets?.[metaTokenKey(cfg.branchId)],
        );
  }

  entitled(organizationId: string, branchId: string): boolean {
    if (this.saas.isBlocked(organizationId)) return false;
    try {
      this.saas.assertModuleEntitled(organizationId, branchId, 'whatsapp_ia');
      return true;
    } catch {
      return false;
    }
  }

  isOn(organizationId: string, branchId: string, key: AutomationKey): boolean {
    return (
      this.settings(organizationId, branchId, key).enabled &&
      (RECIPES.get(key)!.task ? !this.saas.isBlocked(organizationId) : this.entitled(organizationId, branchId))
    );
  }

  conversation(cfg: WhatsAppBotConfig, phone: string): WhatsAppConversation | undefined {
    const key = phoneKey(phone);
    return (
      this.store.getRawDatabase().whatsappConversationsByBranch[cfg.branchId] ?? []
    ).find((c) => c.organizationId === cfg.organizationId && key !== '' && phoneKey(c.customerPhone) === key);
  }

  /** Se puede escribir texto libre: con QR siempre, con Meta solo si escribió hace menos de 24 h */
  windowOpen(cfg: WhatsAppBotConfig, phone: string): boolean {
    if (cfg.whatsappProvider === 'evolution_api') return true;
    const last = this.conversation(cfg, phone)
      ?.messages.filter((m) => m.direction === 'inbound')
      .at(-1);
    return Date.now() - Date.parse(last?.createdAt ?? '1970-01-01') < WINDOW_MS;
  }

  // ---------- Ejecuciones ----------

  runs(organizationId: string): AutomationRun[] {
    return ((this.store.getRawDatabase().automationRunsByOrg ??= {})[organizationId] ??= []);
  }

  newRun(
    organizationId: string,
    branchId: string,
    out: Pick<Outgoing, 'recipe' | 'flowName' | 'key' | 'customerId' | 'name' | 'phone'>,
  ): AutomationRun {
    const run: AutomationRun = {
      id: `run-${randomUUID()}`,
      key: out.key,
      recipe: out.recipe,
      ...(out.flowName ? { flowName: out.flowName } : {}),
      branchId,
      customerId: out.customerId,
      customerName: out.name,
      phone: out.phone,
      text: '',
      status: 'enviando',
      detail: '',
      attempts: 0,
      at: new Date().toISOString(),
    };
    this.runs(organizationId).unshift(run);
    return run;
  }

  /** Terminada, o falló hace tan poco que todavía no toca repetirla */
  private settled(organizationId: string, key: string): boolean {
    const run = this.runs(organizationId).find((r) => r.key === key);
    return (
      run !== undefined &&
      (run.status !== 'fallido' ||
        run.attempts >= MAX_ATTEMPTS ||
        Date.now() - Date.parse(run.at) < RETRY_MS)
    );
  }

  render(text: string, values: Record<string, string>): string {
    return text.replace(/\{(\w+)\}/g, (all, name: string) => values[name] ?? all);
  }

  private async send(
    cfg: WhatsAppBotConfig,
    out: Outgoing,
    settings: Message,
    variables: readonly string[],
  ): Promise<void> {
    const { organizationId, branchId } = cfg;
    if (this.settled(organizationId, out.key)) return;
    const run =
      this.runs(organizationId).find((r) => r.key === out.key) ??
      this.newRun(organizationId, branchId, out);
    run.status = 'enviando';
    run.attempts += 1;
    run.at = new Date().toISOString();
    run.detail = '';
    run.text = [this.render(settings.text, out.values), out.footer].filter(Boolean).join('\n\n');
    const close = (status: AutomationRun['status'], detail = '') => {
      run.status = status;
      run.detail = detail;
      this.store.persistAndAudit();
    };

    const number = whatsappNumber(out.phone);
    if (!number) return close('omitido', 'Falta un teléfono válido.');
    if (!this.connected(cfg)) return close('omitido', 'WhatsApp no está conectado.');
    const open = this.windowOpen(cfg, out.phone);
    if (!open && !settings.templateName) {
      return close(
        'omitido',
        'Hace más de 24 horas que no escribe y Meta pide una plantilla aprobada.',
      );
    }
    // Se guarda antes de enviar: si el servidor se apaga a la mitad, no se manda dos veces
    this.store.persistAndAudit();
    const address = this.conversation(cfg, out.phone)?.replyAddress ?? number;
    const result = open
      ? await this.sender.sendText(cfg, address, run.text)
      : await this.sender.sendTemplate(
          cfg,
          address,
          { name: settings.templateName, language: settings.templateLanguage },
          variables.map((name) => out.values[name] ?? ''),
        );
    if (result.status !== 'enviado') {
      return close('fallido', result.detail ?? 'WhatsApp no está conectado.');
    }
    this.assistant.recordAutomatic(cfg, {
      phone: `+${number}`,
      name: out.name,
      text: run.text,
      eventId: `auto:${out.recipe}:${out.subjectId}`,
      messageId: result.messageId,
    });
    close('hecho');
  }

  /** Mensaje de una receta, con el texto y la plantilla que tiene configurados */
  private sendRecipe(
    cfg: WhatsAppBotConfig,
    out: Outgoing & { recipe: AutomationKey },
  ): Promise<void> {
    return this.send(
      cfg,
      out,
      this.settings(cfg.organizationId, cfg.branchId, out.recipe),
      RECIPES.get(out.recipe)!.variables,
    );
  }

  /** Teléfonos que recibieron una promoción hace poco, de un flujo, una receta o una campaña */
  resting(organizationId: string, restDays: number, now: number, exceptPrefix = '\0'): Set<string> {
    return new Set(
      [
        ...this.runs(organizationId).filter(
          (r) => isPromo(r) && r.status !== 'omitido' && !r.key.startsWith(exceptPrefix),
        ),
        ...campaignSends(this.store.getRawDatabase(), organizationId),
      ]
        .filter((r) => now - Date.parse(r.at) < restDays * DAY)
        .map((r) => phoneKey(r.phone)),
    );
  }

  private promosOn(organizationId: string, branch: BranchSummary, date: string): number {
    return this.runs(organizationId).filter(
      (r) =>
        isPromo(r) &&
        r.branchId === branch.id &&
        r.status !== 'omitido' &&
        localClock(new Date(r.at), branch.timezone).date === date,
    ).length;
  }

  /**
   * WhatsApp de un flujo. Devuelve por qué debe esperar, o null cuando ya se resolvió:
   * enviado, omitido o fallido sin más intentos. El resultado queda en el historial.
   */
  async sendFlow(
    organizationId: string,
    branch: BranchSummary,
    message: FlowMessage,
    now: Date,
  ): Promise<string | null> {
    const { customer: c, enrollmentId, stepId } = message;
    const prefix = `flujo:${enrollmentId}:`;
    const key = prefix + stepId;
    const run = () => this.runs(organizationId).find((r) => r.key === key);
    const over = () => {
      const last = run();
      return last !== undefined && (last.status !== 'fallido' || last.attempts >= MAX_ATTEMPTS);
    };
    if (over()) return null;
    const skip = (detail: string) => {
      Object.assign(
        run() ??
          this.newRun(organizationId, branch.id, {
            recipe: 'flujo',
            flowName: message.flowName,
            key,
            customerId: c.id,
            name: c.name,
            phone: c.phone,
          }),
        { status: 'omitido', detail },
      );
      return null;
    };
    if (!canReceivePromos(c, 'whatsapp')) return skip('No ha aceptado promociones por WhatsApp.');
    if (!this.entitled(organizationId, branch.id)) return skip('Tu plan no incluye WhatsApp.');
    const cfg = this.config(organizationId, branch.id);
    if (!cfg || !this.connected(cfg)) return 'WhatsApp no está conectado.';
    if (this.conversation(cfg, c.phone)?.botPaused) return 'Espera a que tu equipo termine de atenderlo.';
    const limits = this.limits(organizationId, branch.id);
    if (!run()) {
      const { date } = localClock(now, branch.timezone);
      if (this.promosOn(organizationId, branch, date) >= limits.promosPerDay) {
        return 'Se llegó al límite de promociones de hoy.';
      }
      const phone = phoneKey(c.phone);
      // Los pasos del mismo recorrido llevan su propio ritmo
      if (this.resting(organizationId, limits.restDays, now.getTime(), prefix).has(phone)) return 'Recibió otra promoción hace poco y está en sus días de descanso.';
    }
    await this.send(
      cfg,
      {
        recipe: 'flujo',
        flowName: message.flowName,
        key,
        subjectId: `${enrollmentId}:${stepId}`,
        customerId: c.id,
        name: c.name,
        phone: c.phone,
        values: { nombre: firstName(c.name), negocio: this.business(organizationId) },
        footer: OPT_OUT_LINE,
      },
      message,
      FLOW_VARIABLES,
    );
    return over() ? null : 'WhatsApp falló. Se vuelve a intentar en unos minutos.';
  }

  // ---------- Reservas ----------

  private customerOf(r: ReservationRecord): CustomerRecord | undefined {
    return linkedCustomer(
      this.store.getRawDatabase().customersByOrg[r.organizationId] ?? [],
      { customerId: r.customerId ?? undefined, phone: r.customerPhone },
    );
  }

  business(organizationId: string): string {
    return this.store.findOrganizationById(organizationId)?.name ?? 'el restaurante';
  }

  private reservationValues(r: ReservationRecord): Record<string, string> {
    return {
      nombre: r.customerName,
      negocio: this.business(r.organizationId),
      fecha: spokenDate(r.dateLocal),
      hora: r.timeLocal,
      personas: people(r.partySize),
    };
  }

  private replyOptions(r: ReservationRecord): string | undefined {
    return this.isOn(r.organizationId, r.branchId, 'reserva_respuestas') ? REPLY_OPTIONS : undefined;
  }

  /** Confirma una reserva nueva. Nunca lanza: la reserva vale aunque el aviso falle */
  async reservationCreated(r: ReservationRecord): Promise<void> {
    const { organizationId, branchId } = r;
    const settings = this.settings(organizationId, branchId, 'reserva_confirmacion');
    if (!settings.enabled || this.customerOf(r)?.doNotDisturb) return;
    const text = this.render(settings.text, this.reservationValues(r));
    const messageId = await this.sender.confirmReservation(r, text);
    const cfg = this.config(organizationId, branchId);
    // Sin WhatsApp conectado no hay nada que contar en el historial
    if (!cfg || !r.whatsapp || r.whatsapp.status === 'sin_conexion') return;
    const run = this.newRun(organizationId, branchId, {
      recipe: 'reserva_confirmacion',
      key: `reserva_confirmacion:${r.id}`,
      customerId: r.customerId,
      name: r.customerName,
      phone: r.customerPhone,
    });
    const sent = r.whatsapp.status === 'enviado';
    Object.assign(run, {
      attempts: 1,
      text: r.status === 'lista_espera' ? 'Aviso de lista de espera' : text,
      status: sent ? 'hecho' : r.whatsapp.status === 'fallido' ? 'fallido' : 'omitido',
      detail: sent ? '' : (r.whatsapp.detail ?? 'Falta un teléfono válido.'),
    });
    const number = whatsappNumber(r.customerPhone);
    if (sent && number) {
      this.assistant.recordAutomatic(cfg, {
        phone: `+${number}`,
        name: r.customerName,
        text: run.text,
        eventId: `auto:reserva_confirmacion:${r.id}`,
        messageId,
      });
    }
    this.store.persistAndAudit();
  }

  /** El equipo cambió la fecha, la hora o las personas */
  reservationChanged(before: ReservationRecord, r: ReservationRecord): Promise<void> {
    const same =
      before.dateLocal === r.dateLocal &&
      before.timeLocal === r.timeLocal &&
      before.partySize === r.partySize;
    if (same || r.status !== 'confirmada') return Promise.resolve();
    return this.reservationNotice(r, 'reserva_cambiada', r.updatedAt);
  }

  /** Se canceló una reserva; `byCustomer` si fue el cliente, que ya recibió respuesta */
  async reservationCancelled(r: ReservationRecord, byCustomer: boolean): Promise<void> {
    this.offerFreedTable(r);
    if (!byCustomer) await this.reservationNotice(r, 'reserva_cancelada', r.updatedAt);
  }

  private async reservationNotice(
    r: ReservationRecord,
    recipe: AutomationKey,
    occurrence: string,
  ): Promise<void> {
    try {
      const cfg = this.config(r.organizationId, r.branchId);
      if (!cfg || !this.isOn(r.organizationId, r.branchId, recipe)) return;
      if (this.customerOf(r)?.doNotDisturb || this.isPast(r)) return;
      if (this.tooManyNotices(r)) return;
      await this.sendRecipe(cfg, {
        recipe,
        key: `${recipe}:${r.id}:${occurrence}`,
        subjectId: r.id,
        customerId: r.customerId,
        name: r.customerName,
        phone: r.customerPhone,
        values: this.reservationValues(r),
      });
    } catch (error) {
      this.logger.warn(`Aviso de reserva sin enviar: ${(error as Error)?.name ?? 'error'}`);
    }
  }

  private isPast(r: ReservationRecord): boolean {
    const branch = this.store.findBranchScoped(r.organizationId, r.branchId);
    if (!branch) return true;
    const { date, time } = localClock(new Date(), branch.timezone);
    return `${r.dateLocal}${r.timeLocal}` <= `${date}${time}`;
  }

  private tooManyNotices(r: ReservationRecord): boolean {
    const phone = phoneKey(r.customerPhone);
    return (
      this.runs(r.organizationId).filter(
        (run) =>
          run.recipe.startsWith('reserva_') &&
          run.status === 'hecho' &&
          phoneKey(run.phone) === phone &&
          Date.now() - Date.parse(run.at) < DAY,
      ).length >= MAX_NOTICES_PER_PHONE
    );
  }

  private offerFreedTable(r: ReservationRecord): void {
    const { organizationId, branchId } = r;
    if (!this.isOn(organizationId, branchId, 'lista_espera') || this.isPast(r)) return;
    const waiting = (this.store.getRawDatabase().reservationsByBranch[branchId] ?? []).filter(
      (w) => w.id !== r.id && w.status === 'lista_espera' && w.dateLocal === r.dateLocal,
    );
    const branch = this.store.findBranchScoped(organizationId, branchId);
    const key = `lista_espera:${r.id}`;
    if (waiting.length === 0 || !branch || this.settled(organizationId, key)) return;
    const { date, time } = localClock(new Date(), branch.timezone);
    this.taskRun(organizationId, branchId, 'lista_espera', key, {
      title: `Se liberó una mesa: ${spokenDate(r.dateLocal)} a las ${r.timeLocal}`,
      notes: [
        `Canceló ${r.customerName} (${people(r.partySize)}). En lista de espera ese día:`,
        ...waiting.map(
          (w) => `${w.timeLocal} ${w.customerName}, ${people(w.partySize)}, ${w.customerPhone || 'sin teléfono'}`,
        ),
      ].join('\n'),
      urgent: r.dateLocal === date,
      dueDate: date,
      dueTime: fromWallMs(wallMs(date, time) + HOUR).date === date
        ? fromWallMs(wallMs(date, time) + HOUR).time
        : '',
      reservationId: r.id,
    }, r);
  }

  private taskRun(
    organizationId: string,
    branchId: string,
    recipe: AutomationKey,
    key: string,
    task: Parameters<TasksService['createAutomatic']>[2],
    who: { customerId: string | null; customerName: string; customerPhone: string },
  ): void {
    const run = this.newRun(organizationId, branchId, {
      recipe,
      key,
      customerId: who.customerId,
      name: who.customerName,
      phone: who.customerPhone,
    });
    Object.assign(run, { status: 'hecho', attempts: 1, text: task.title, detail: 'Tarea creada' });
    this.tasks.createAutomatic(organizationId, branchId, {
      ...task,
      assigneeId: this.settings(organizationId, branchId, recipe).assigneeId,
    });
  }

  /** Un cliente se quejó por WhatsApp. Nunca lanza */
  complaint(
    conv: WhatsAppConversation,
    handOff: NonNullable<InboundWhatsAppResult['handOff']>,
  ): void {
    try {
      const { organizationId, branchId } = conv;
      const branch = this.store.findBranchScoped(organizationId, branchId);
      if (!handOff.complaint || !branch || !this.isOn(organizationId, branchId, 'queja_tarea')) return;
      const { date, time } = localClock(new Date(), branch.timezone);
      const key = `queja_tarea:${conv.id}:${date}`;
      if (this.settled(organizationId, key)) return;
      const due = fromWallMs(
        wallMs(date, time) + this.settings(organizationId, branchId, 'queja_tarea').amount * HOUR,
      );
      const customer = linkedCustomer(
        this.store.getRawDatabase().customersByOrg[organizationId] ?? [],
        { phone: conv.customerPhone },
      );
      const said = conv.messages.filter((m) => m.direction === 'inbound').at(-1)?.content ?? '';
      this.taskRun(organizationId, branchId, 'queja_tarea', key, {
        title: `Resolver la queja de ${conv.customerName}`.slice(0, 120),
        notes: [handOff.summary, `Escribió: «${said.slice(0, 400)}»`].filter(Boolean).join('\n'),
        urgent: true,
        dueDate: due.date,
        dueTime: due.time,
        customerId: customer?.id ?? null,
        customerName: customer?.name ?? '',
      }, {
        customerId: customer?.id ?? null,
        customerName: conv.customerName,
        customerPhone: conv.customerPhone,
      });
    } catch (error) {
      this.logger.warn(`Queja sin tarea: ${(error as Error)?.name ?? 'error'}`);
    }
  }

  /** Calificación baja en una encuesta. Nunca lanza: la respuesta ya quedó guardada */
  lowRating(form: FormRecord, response: FormResponse): void {
    try {
      const { organizationId, branchId } = form;
      const branch = this.store.findBranchScoped(organizationId, branchId);
      if (!branch) return;
      const { date, time } = localClock(new Date(), branch.timezone);
      // El enlace es público: una avalancha de respuestas no debe llenar la lista de tareas
      const today = this.runs(organizationId).filter(
        (r) =>
          r.branchId === branchId &&
          r.key.startsWith('queja_tarea:form:') &&
          localClock(new Date(r.at), branch.timezone).date === date,
      ).length;
      if (today >= MAX_RATING_TASKS_PER_DAY) return;
      const due = fromWallMs(
        wallMs(date, time) + this.settings(organizationId, branchId, 'queja_tarea').amount * HOUR,
      );
      const customer = (this.store.getRawDatabase().customersByOrg[organizationId] ?? []).find(
        (c) => c.id === response.customerId,
      );
      const name = response.name || 'un cliente';
      this.taskRun(organizationId, branchId, 'queja_tarea', `queja_tarea:form:${response.id}`, {
        title: `Atender la calificación de ${response.rating} de 5 que dio ${name}`.slice(0, 120),
        notes: [
          `Encuesta: ${form.title}`,
          ...response.answers.map((a) => `${a.label}: ${a.value.join(', ')}`),
          ...(response.phone ? [`Teléfono: ${response.phone}`] : []),
          ...(response.email ? [`Correo: ${response.email}`] : []),
        ].join('\n').slice(0, 2000),
        urgent: true,
        dueDate: due.date,
        dueTime: due.time,
        customerId: customer?.id ?? null,
        customerName: customer?.name ?? '',
      }, {
        customerId: customer?.id ?? null,
        customerName: response.name || 'Sin nombre',
        customerPhone: response.phone,
      });
    } catch (error) {
      this.logger.warn(`Calificación sin tarea: ${(error as Error)?.name ?? 'error'}`);
    }
  }

  // ---------- Por fecha ----------

  /** Manda lo que ya toca. Se revisa cada minuto y se recupera solo tras un reinicio */
  async sweep(now = new Date()): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const db = this.store.getRawDatabase();
      for (const branchId of Object.keys(db.automationsByBranch ?? {})) {
        const { organizationId } = db.automationsByBranch![branchId]!;
        const branch = this.store.findBranchScoped(organizationId, branchId);
        const cfg = this.config(organizationId, branchId);
        if (!branch || !cfg || !this.connected(cfg)) continue;
        try {
          await this.sweepBranch(cfg, branch, now);
        } catch (error) {
          this.logger.warn(`Automatizaciones sin revisar: ${(error as Error)?.name ?? 'error'}`);
        }
      }
      this.forgetOldRuns();
    } finally {
      this.sweeping = false;
    }
  }

  private forgetOldRuns(): void {
    const all = this.store.getRawDatabase().automationRunsByOrg ?? {};
    for (const [organizationId, runs] of Object.entries(all)) {
      if (!runs.some((r) => Date.now() - Date.parse(r.at) > KEPT_MS)) continue;
      all[organizationId] = runs.filter((r) => Date.now() - Date.parse(r.at) <= KEPT_MS);
      this.store.persistAndAudit();
    }
  }

  private async sweepBranch(cfg: WhatsAppBotConfig, branch: BranchSummary, now: Date): Promise<void> {
    const limits = this.limits(cfg.organizationId, cfg.branchId);
    const { date, time } = localClock(now, branch.timezone);
    const hour = Number(time.slice(0, 2));
    if (hour < limits.fromHour || hour >= limits.toHour) return;
    if (this.isOn(cfg.organizationId, cfg.branchId, 'reserva_recordatorio')) {
      await this.remind(cfg, branch, limits, wallMs(date, time));
    }
    await this.promote(cfg, branch, limits, date, now);
  }

  /** Momento de recordar; si cae fuera del horario, se adelanta a la última hora permitida */
  private reminderAt(r: ReservationRecord, hours: number, limits: AutomationLimits): number {
    const at = wallMs(r.dateLocal, r.timeLocal) - hours * HOUR;
    const { date, time } = fromWallMs(at);
    const hour = Number(time.slice(0, 2));
    const lastHour = wallMs(date, '00:00') + (limits.toHour - 1) * HOUR;
    if (hour >= limits.toHour) return lastHour;
    return hour < limits.fromHour ? lastHour - DAY : at;
  }

  private async remind(
    cfg: WhatsAppBotConfig,
    branch: BranchSummary,
    limits: AutomationLimits,
    now: number,
  ): Promise<void> {
    const { amount } = this.settings(cfg.organizationId, cfg.branchId, 'reserva_recordatorio');
    const due = (this.store.getRawDatabase().reservationsByBranch[cfg.branchId] ?? []).filter((r) => {
      if (r.status !== 'confirmada' || r.reminderSent) return false;
      const at = this.reminderAt(r, amount, limits);
      if (now < at || now > wallMs(r.dateLocal, r.timeLocal) - LATEST_REMINDER_MS) return false;
      // Quien acaba de reservar o de cambiar la fecha ya la tiene presente
      const set = localClock(new Date(r.scheduledAt ?? r.createdAt), branch.timezone);
      return wallMs(set.date, set.time) < at;
    });
    for (const r of due) {
      if (this.customerOf(r)?.doNotDisturb) continue;
      const key = `reserva_recordatorio:${r.id}:${r.dateLocal}T${r.timeLocal}`;
      await this.sendRecipe(cfg, {
        recipe: 'reserva_recordatorio',
        key,
        subjectId: r.id,
        customerId: r.customerId,
        name: r.customerName,
        phone: r.customerPhone,
        values: this.reservationValues(r),
        footer: this.replyOptions(r),
      });
      if (this.runs(cfg.organizationId).find((run) => run.key === key)?.status === 'hecho') {
        r.reminderSent = true;
        this.store.persistAndAudit();
      }
    }
  }

  private async promote(
    cfg: WhatsAppBotConfig,
    branch: BranchSummary,
    limits: AutomationLimits,
    today: string,
    now: Date,
  ): Promise<void> {
    const { organizationId, branchId } = cfg;
    const on = (['cumpleanos', 'premio_alcanzado', 'resena_google', 'cliente_sin_volver'] as const).filter((key) =>
      this.isOn(organizationId, branchId, key),
    );
    if (on.length === 0) return;
    const promos = this.runs(organizationId).filter(isPromo);
    let left = Math.min(
      PROMOS_PER_SWEEP,
      limits.promosPerDay - this.promosOn(organizationId, branch, today),
    );
    if (left <= 0) return;
    const rested = this.resting(organizationId, limits.restDays, now.getTime());
    // Un reintento sí puede repetir al cliente cuyo envío falló
    const retry = new Set(promos.filter((r) => r.status === 'fallido').map((r) => r.key));
    const db = this.store.getRawDatabase();
    const eligible = (db.customersByOrg[organizationId] ?? []).filter(
      (c) =>
        canReceivePromos(c, 'whatsapp') &&
        whatsappNumber(c.phone) !== null &&
        // A quien espera a una persona, por una queja por ejemplo, no se le manda publicidad
        !this.conversation(cfg, c.phone)?.botPaused,
    );
    const branchIds = db.branches.filter((b) => b.organizationId === organizationId).map((b) => b.id);
    const insights = on.some((key) => key === 'cliente_sin_volver' || key === 'resena_google')
      ? this.insights.insights(organizationId, branchIds, now.getTime())
      : {};
    const reviewUrl = googleReviewUrl(db, organizationId, branchId);
    for (const recipe of on) {
      const settings = this.settings(organizationId, branchId, recipe);
      for (const c of eligible) {
        if (left <= 0) return;
        const found = this.occasion(recipe, settings, c, insights[c.id], today, now.getTime(), reviewUrl);
        if (!found) continue;
        const key = `${recipe}:${c.id}:${found.occurrence}`;
        if (this.settled(organizationId, key)) continue;
        if (rested.has(phoneKey(c.phone)) && !retry.has(key)) continue;
        // Sin plantilla no hay forma de escribirle todavía: se intenta cuando la haya
        if (!settings.templateName && !this.windowOpen(cfg, c.phone)) continue;
        rested.add(phoneKey(c.phone));
        left -= 1;
        await this.sendRecipe(cfg, {
          recipe,
          key,
          subjectId: c.id,
          customerId: c.id,
          name: c.name,
          phone: c.phone,
          values: {
            nombre: firstName(c.name),
            negocio: this.business(organizationId),
            ...found.values,
          },
          footer: OPT_OUT_LINE,
        });
      }
    }
  }

  /** Si hoy le toca este mensaje, qué lo hace único y sus datos propios */
  private occasion(
    recipe: AutomationKey,
    settings: AutomationSettings,
    c: CustomerRecord,
    insight: Parameters<typeof lastPurchaseOf>[1],
    today: string,
    now: number,
    reviewUrl: string,
  ): { occurrence: string; values: Record<string, string> } | null {
    if (recipe === 'cumpleanos') {
      return isBirthday(c.birthday, today)
        ? { occurrence: String(Number(today.slice(0, 4))), values: {} }
        : null;
    }
    if (recipe === 'cliente_sin_volver') {
      const last = lastPurchaseOf(c, insight);
      const away = last ? now - Date.parse(last) : 0;
      return last && away >= settings.amount * DAY && away < FORGOTTEN_MS
        ? { occurrence: last, values: {} }
        : null;
    }
    if (recipe === 'resena_google') {
      const paid = insight?.lastOrderAt;
      const since = paid ? now - Date.parse(paid) : -1;
      return reviewUrl && since >= settings.amount * HOUR && since < settings.amount * HOUR + REVIEW_WINDOW_MS
        ? { occurrence: 'unica', values: { enlace: reviewUrl } }
        : null;
    }
    const db = this.store.getRawDatabase();
    const loyalty = db.loyaltyConfigByOrg[c.organizationId];
    if (!loyalty?.enabled) return null;
    const reward = loyalty.rewards
      .filter((r) => r.active && r.pointsCost <= c.pointsBalance)
      .sort((a, b) => b.pointsCost - a.pointsCost)[0];
    if (!reward) return null;
    // Al canjear y volver a juntar puntos se le avisa otra vez
    const redeemed = (db.loyaltyLedgerByOrg[c.organizationId] ?? []).filter(
      (e) => e.customerId === c.id && e.type === 'canje',
    ).length;
    return {
      occurrence: `${reward.id}:${redeemed}`,
      values: { premio: reward.name, puntos: String(c.pointsBalance) },
    };
  }

  /** Vuelve a intentar un envío que falló */
  async retry(organizationId: string, branchId: string, runId: string): Promise<AutomationsState> {
    const run = this.runs(organizationId).find((r) => r.id === runId && r.branchId === branchId);
    const cfg = this.config(organizationId, branchId);
    if (!run || !cfg) throw new NotFoundException('Este envío ya no existe.');
    if (run.status !== 'fallido') throw new BadRequestException('Este envío no falló.');
    if (run.channel === 'correo') {
      throw new BadRequestException('Los correos de un flujo no se pueden reenviar desde aquí.');
    }
    const number = whatsappNumber(run.phone);
    if (!number || !this.connected(cfg)) {
      throw new BadRequestException('WhatsApp no está conectado o falta un teléfono válido.');
    }
    if (!this.windowOpen(cfg, run.phone)) {
      throw new BadRequestException(
        'Hace más de 24 horas que no escribe y Meta ya no permite reenviarle este mensaje.',
      );
    }
    run.status = 'enviando';
    run.at = new Date().toISOString();
    this.store.persistAndAudit();
    const address = this.conversation(cfg, run.phone)?.replyAddress ?? number;
    const result = await this.sender.sendText(cfg, address, run.text);
    run.status = result.status === 'enviado' ? 'hecho' : 'fallido';
    run.detail = run.status === 'hecho' ? '' : (result.detail ?? 'WhatsApp no está conectado.');
    run.attempts = MAX_ATTEMPTS;
    if (run.status === 'hecho') {
      this.assistant.recordAutomatic(cfg, {
        phone: `+${number}`,
        name: run.customerName,
        text: run.text,
        eventId: `auto:${run.key.split(':').slice(0, 2).join(':')}`,
        messageId: result.messageId,
      });
    }
    this.store.persistAndAudit();
    return this.state(organizationId, branchId);
  }
}
