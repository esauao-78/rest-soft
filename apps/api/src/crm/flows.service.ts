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
  allFlowSteps,
  canReceivePromos,
  EMPTY_EMAIL,
  EMPTY_TRIGGER,
  FLOW_LIMITS as LIMITS,
  FLOW_TEST_LABELS,
  FLOW_TRIGGER_LABELS,
  FLOW_VARIABLES,
  lastPurchaseOf,
  linkedCustomer,
  nextFlowStep,
  type BranchSummary,
  type CustomerInsight,
  type CustomerRecord,
  type FlowEnrollment,
  type FlowRecord,
  type FlowsState,
  type FlowStep,
  type FlowSummary,
  type FlowTrigger,
  type SaveFlowInput,
} from '@mesa-norte/contracts';
import { randomUUID } from 'node:crypto';
import { fromWallMs, localClock, wallMs } from '../common/local-clock';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { AutomationsService, isBirthday } from './automations.service';
import { CrmService } from './crm.service';
import { CustomerInsightsService } from './customer-insights.service';
import { EmailService, type Actor } from './email.service';
import { TasksService } from './tasks.service';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const UNIT_MS = { minutos: MINUTE, horas: HOUR, dias: DAY } as const;
const MAX_WAIT = { minutos: 1440, horas: 720, dias: 180 } as const;
/** Al encender un flujo, los clientes entran de a poco */
const ENTRIES_PER_SWEEP = 20;
const STEPS_PER_SWEEP = 100;
/** Dos flujos que se pasan al cliente uno al otro no deben girar sin fin */
const ENTRIES_PER_DAY = 3;
const HOLD_MS = 5 * MINUTE;
/** Lo que no pudo salir en este tiempo ya no viene al caso */
const MAX_HOLD_MS = 14 * DAY;
const BIRTHDAY_HOLD_MS = DAY;
/** Después de un año sin venir ya no se le insiste */
const FORGOTTEN_MS = 365 * DAY;
const KEPT_MS = 90 * DAY;
const SHOWN = 300;

const line = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '';
const block = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim().slice(0, max).trim() : '';
const has = (customer: CustomerRecord, tag: string): boolean =>
  (customer.tags ?? []).some((t) => t.toLowerCase() === tag.toLowerCase());
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';

/** Resultado de un paso: sigue, espera por algo o se queda contando su espera */
type StepResult =
  | { next: string | null | undefined }
  | { hold: string }
  | { waitUntil: number };

interface Candidate {
  customer: CustomerRecord;
  /** El hecho por el que entra; no se repite */
  occurrence: string;
}

/** Automatizaciones que arma el restaurante paso a paso */
@Injectable()
export class FlowsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FlowsService.name);
  private timer?: NodeJS.Timeout;
  private sweeping = false;

  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
    @Inject(AutomationsService) private readonly automations: AutomationsService,
    @Inject(CustomerInsightsService) private readonly insights: CustomerInsightsService,
    @Inject(CrmService) private readonly crm: CrmService,
    @Inject(TasksService) private readonly tasks: TasksService,
    @Inject(EmailService) private readonly email: EmailService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.sweep(), MINUTE);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  private flows(branchId: string): FlowRecord[] {
    return ((this.store.getRawDatabase().flowsByBranch ??= {})[branchId] ??= []);
  }

  private enrollments(branchId: string): FlowEnrollment[] {
    return ((this.store.getRawDatabase().flowEnrollmentsByBranch ??= {})[branchId] ??= []);
  }

  private find(organizationId: string, branchId: string, id: string): FlowRecord {
    const flow = this.flows(branchId).find((f) => f.id === id && f.organizationId === organizationId);
    if (!flow) throw new NotFoundException('Este flujo ya no existe.');
    return flow;
  }

  private customers(organizationId: string): CustomerRecord[] {
    return this.store.getRawDatabase().customersByOrg[organizationId] ?? [];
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

  // ---------- Administración ----------

  private summary({ entered: _entered, ...flow }: FlowRecord): FlowSummary {
    const at: Record<string, number> = {};
    let active = 0;
    let finished = 0;
    for (const e of this.enrollments(flow.branchId)) {
      if (e.flowId !== flow.id) continue;
      if (e.status === 'terminado') finished += 1;
      if (e.status !== 'activo') continue;
      active += 1;
      if (e.stepId) at[e.stepId] = (at[e.stepId] ?? 0) + 1;
    }
    return { ...flow, active, finished, at };
  }

  state(organizationId: string, branchId: string): FlowsState {
    const cfg = this.automations.config(organizationId, branchId);
    const tags = new Map<string, string>();
    for (const tag of this.customers(organizationId).flatMap((c) => c.tags ?? [])) {
      if (!tags.has(tag.toLowerCase())) tags.set(tag.toLowerCase(), tag);
    }
    return {
      flows: this.flows(branchId)
        .filter((f) => f.organizationId === organizationId)
        .map((f) => this.summary(f)),
      tags: [...tags.values()].sort((a, b) => a.localeCompare(b)),
      forms: (this.store.getRawDatabase().formsByBranch?.[branchId] ?? [])
        .filter((f) => f.organizationId === organizationId)
        .map(({ id, title }) => ({ id, title })),
      people: this.tasks.people(organizationId, branchId),
      whatsapp: {
        included: this.automations.entitled(organizationId, branchId),
        connected: cfg !== null && this.automations.connected(cfg),
        usesMeta: cfg?.whatsappProvider === 'whatsapp_cloud_api',
      },
      emailConnected: this.email.connection(organizationId) !== null,
    };
  }

  save(
    organizationId: string,
    branchId: string,
    id: string | null,
    input: SaveFlowInput,
    actor: Actor,
  ): { flow: FlowSummary } {
    const existing = id ? this.find(organizationId, branchId, id) : null;
    if (!existing && this.flows(branchId).length >= LIMITS.flows) {
      throw new BadRequestException(`Puedes tener hasta ${LIMITS.flows} flujos. Elimina alguno.`);
    }
    const name = line(input.name ?? existing?.name, LIMITS.name);
    if (name.length < 3) throw new BadRequestException('Ponle un nombre de al menos 3 letras.');
    const trigger = this.readTrigger({ ...EMPTY_TRIGGER, ...existing?.trigger, ...input.trigger });
    const seen = new Set<string>();
    const steps =
      input.steps === undefined
        ? (existing?.steps ?? [])
        : this.readSteps(organizationId, branchId, input.steps, seen, 0);
    if (seen.size > LIMITS.steps) {
      throw new BadRequestException(`Un flujo puede tener hasta ${LIMITS.steps} pasos.`);
    }
    const now = new Date().toISOString();
    const next: FlowRecord = {
      id: existing?.id ?? `flujo-${randomUUID()}`,
      organizationId,
      branchId,
      name,
      enabled: existing?.enabled ?? false,
      enabledAt: existing?.enabledAt ?? null,
      once: input.once === undefined ? (existing?.once ?? false) : input.once === true,
      trigger,
      steps,
      entered: existing?.entered ?? {},
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    if (next.enabled) this.assertReady(next);
    // Con otro inicio, lo que ya había pasado antes del cambio no cuenta
    if (next.enabled && JSON.stringify(trigger) !== JSON.stringify(existing!.trigger)) {
      this.beginFrom(next, now);
    }
    if (existing) Object.assign(existing, next);
    else this.flows(branchId).unshift(next);
    this.audit(next, actor, 'flow.saved', `Guardó el flujo «${name}»`);
    return { flow: this.summary(existing ?? next) };
  }

  setEnabled(
    organizationId: string,
    branchId: string,
    id: string,
    enabled: unknown,
    actor: Actor,
  ): { flow: FlowSummary } {
    const flow = this.find(organizationId, branchId, id);
    if (flow.enabled !== (enabled === true)) {
      if (enabled === true) {
        this.assertReady(flow);
        flow.enabled = true;
        this.beginFrom(flow, new Date().toISOString());
      } else {
        flow.enabled = false;
        flow.enabledAt = null;
        this.stopAll(flow, 'Se apagó el flujo.');
      }
      this.audit(
        flow,
        actor,
        'flow.toggled',
        `${flow.enabled ? 'Encendió' : 'Apagó'} el flujo «${flow.name}»`,
      );
    }
    return { flow: this.summary(flow) };
  }

  /** Cuenta desde ahora: quien ya tenía la etiqueta no entra por tenerla */
  private beginFrom(flow: FlowRecord, now: string): void {
    flow.enabledAt = now;
    if (flow.trigger.kind !== 'etiqueta') return;
    for (const c of this.customers(flow.organizationId)) {
      if (has(c, flow.trigger.tag)) flow.entered[c.id] = 'etiqueta';
    }
  }

  private stopAll(flow: FlowRecord, detail: string): void {
    for (const e of this.enrollments(flow.branchId)) {
      if (e.flowId === flow.id && e.status === 'activo') this.end(e, 'detenido', detail);
    }
  }

  remove(organizationId: string, branchId: string, id: string, actor: Actor): { ok: true } {
    const flow = this.find(organizationId, branchId, id);
    const all = this.flows(branchId);
    all.splice(all.indexOf(flow), 1);
    this.store.getRawDatabase().flowEnrollmentsByBranch![branchId] = this.enrollments(branchId).filter(
      (e) => e.flowId !== id,
    );
    this.audit(flow, actor, 'flow.deleted', `Eliminó el flujo «${flow.name}»`);
    return { ok: true };
  }

  people(organizationId: string, branchId: string, id: string): { enrollments: FlowEnrollment[] } {
    this.find(organizationId, branchId, id);
    const mine = this.enrollments(branchId).filter((e) => e.flowId === id);
    return {
      enrollments: [
        ...mine.filter((e) => e.status === 'activo'),
        ...mine.filter((e) => e.status !== 'activo'),
      ].slice(0, SHOWN),
    };
  }

  /** Mete a un cliente a mano, por ejemplo para probar el flujo con uno mismo */
  async enroll(
    organizationId: string,
    branchId: string,
    id: string,
    customerId: unknown,
  ): Promise<{ flow: FlowSummary }> {
    const flow = this.find(organizationId, branchId, id);
    if (!flow.enabled) throw new ConflictException('Primero enciende el flujo.');
    const customer = this.customers(organizationId).find((c) => c.id === customerId);
    if (!customer) throw new NotFoundException('Este cliente ya no está en el directorio.');
    if (customer.unsubscribed || customer.doNotDisturb) {
      throw new ConflictException('Este cliente pidió no recibir mensajes.');
    }
    if (this.isInside(flow, customer.id)) {
      throw new ConflictException('Este cliente ya está dentro del flujo.');
    }
    this.enter(flow, customer);
    this.store.persistAndAudit();
    await this.sweep();
    return { flow: this.summary(flow) };
  }

  stop(organizationId: string, branchId: string, id: string, enrollmentId: string): { ok: true } {
    this.find(organizationId, branchId, id);
    const e = this.enrollments(branchId).find((x) => x.id === enrollmentId && x.flowId === id);
    if (e?.status === 'activo') {
      this.end(e, 'detenido', 'Lo sacó tu equipo.');
      this.store.persistAndAudit();
    }
    return { ok: true };
  }

  private audit(flow: FlowRecord, actor: Actor, action: string, reason: string): void {
    this.store.persistAndAudit({
      organizationId: flow.organizationId,
      branchId: flow.branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action,
      targetType: 'flow',
      targetId: flow.id,
      reason,
    });
  }

  // ---------- Lectura de lo que se guarda ----------

  private whole(value: unknown, min: number, max: number, label: string): number {
    const number = Number(value);
    if (!Number.isInteger(number) || number < min || number > max) {
      throw new BadRequestException(`${label}: escribe un número entre ${min} y ${max}.`);
    }
    return number;
  }

  private readTrigger(input: FlowTrigger): FlowTrigger {
    if (!Object.hasOwn(FLOW_TRIGGER_LABELS, input.kind)) {
      throw new BadRequestException('Elige con qué empieza el flujo.');
    }
    return {
      kind: input.kind,
      minCents: this.whole(input.minCents, 0, 10_000_000, 'Compra mínima'),
      tag: line(input.tag, LIMITS.tag),
      formId: line(input.formId, 100),
      days: this.whole(input.days, 7, 180, 'Días sin volver'),
    };
  }

  private readText(value: unknown, max: number): string {
    const text = block(value, max);
    const unknown = [...text.matchAll(/\{([^{}]*)\}/g)].find(
      ([, name]) => !(FLOW_VARIABLES as readonly string[]).includes(name!),
    );
    if (unknown) {
      throw new BadRequestException(`No se puede usar ${unknown[0]}. Usa {nombre} o {negocio}.`);
    }
    return text;
  }

  private readSteps(
    organizationId: string,
    branchId: string,
    input: unknown,
    seen: Set<string>,
    depth: number,
  ): FlowStep[] {
    if (!Array.isArray(input) || input.length > LIMITS.steps) {
      throw new BadRequestException(`Un flujo puede tener hasta ${LIMITS.steps} pasos.`);
    }
    return input.map((raw: Record<string, unknown> | null): FlowStep => {
      const s = raw ?? {};
      const id = typeof s.id === 'string' && /^[\w-]{1,60}$/.test(s.id) && !seen.has(s.id)
        ? s.id
        : `p-${randomUUID()}`;
      seen.add(id);
      switch (s.kind) {
        case 'esperar': {
          const unit = s.unit as keyof typeof UNIT_MS;
          if (!Object.hasOwn(UNIT_MS, unit)) throw new BadRequestException('Elige cuánto esperar.');
          return { id, kind: 'esperar', unit, amount: this.whole(s.amount, 1, MAX_WAIT[unit], 'Espera') };
        }
        case 'whatsapp': {
          const templateName = line(s.templateName, 512);
          const templateLanguage = line(s.templateLanguage, 10) || 'es_MX';
          if (templateName && !/^[a-z0-9_]+$/.test(templateName)) {
            throw new BadRequestException(
              'El nombre de la plantilla lleva solo minúsculas, números y guion bajo.',
            );
          }
          if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(templateLanguage)) {
            throw new BadRequestException('El idioma de la plantilla se escribe como es_MX.');
          }
          return { id, kind: 'whatsapp', text: this.readText(s.text, LIMITS.text), templateName, templateLanguage };
        }
        case 'correo':
          return {
            id,
            kind: 'correo',
            content: this.email.readContent(
              branchId,
              EMPTY_EMAIL,
              (s.content as Partial<typeof EMPTY_EMAIL> | undefined) ?? {},
              false,
            ),
          };
        case 'etiqueta':
          return {
            id,
            kind: 'etiqueta',
            tag: line(s.tag, LIMITS.tag),
            action: s.action === 'quitar' ? 'quitar' : 'agregar',
          };
        case 'tarea': {
          const assigneeId = line(s.assigneeId, 100);
          return {
            id,
            kind: 'tarea',
            title: this.readText(line(s.title, LIMITS.taskTitle), LIMITS.taskTitle),
            notes: this.readText(s.notes, LIMITS.taskNotes),
            urgent: s.urgent === true,
            dueHours: this.whole(s.dueHours, 1, 720, 'Horas para hacer la tarea'),
            // Si ya no trabaja aquí, la tarea queda para cualquiera
            assigneeId: this.tasks.people(organizationId, branchId).some((p) => p.id === assigneeId)
              ? assigneeId
              : '',
          };
        }
        case 'condicion': {
          if (depth >= LIMITS.depth) {
            throw new BadRequestException(`Puedes poner hasta ${LIMITS.depth} condiciones una dentro de otra.`);
          }
          const test = s.test as keyof typeof FLOW_TEST_LABELS;
          if (!Object.hasOwn(FLOW_TEST_LABELS, test)) {
            throw new BadRequestException('Elige qué revisa la condición.');
          }
          return {
            id,
            kind: 'condicion',
            test,
            tag: line(s.tag, LIMITS.tag),
            cents: this.whole(s.cents ?? 0, 0, 100_000_000, 'Gasto'),
            yes: this.readSteps(organizationId, branchId, s.yes ?? [], seen, depth + 1),
            no: this.readSteps(organizationId, branchId, s.no ?? [], seen, depth + 1),
          };
        }
        default:
          throw new BadRequestException('Uno de los pasos no es válido.');
      }
    });
  }

  /** Un flujo apagado puede quedar a medias; para encenderlo debe estar completo */
  private assertReady(flow: FlowRecord): void {
    const { trigger } = flow;
    if (trigger.kind === 'etiqueta' && !trigger.tag) {
      throw new BadRequestException('Elige la etiqueta con la que empieza el flujo.');
    }
    if (
      trigger.kind === 'formulario' &&
      !(this.store.getRawDatabase().formsByBranch?.[flow.branchId] ?? []).some(
        (f) => f.id === trigger.formId && f.organizationId === flow.organizationId,
      )
    ) {
      throw new BadRequestException('Elige el formulario con el que empieza el flujo.');
    }
    if (flow.steps.length === 0) throw new BadRequestException('Agrega al menos un paso.');
    for (const step of allFlowSteps(flow.steps)) {
      if (step.kind === 'whatsapp' && step.text.length < 3) {
        throw new BadRequestException('Escribe el mensaje de cada WhatsApp.');
      }
      if (step.kind === 'correo') this.email.assertComplete(step.content);
      if (step.kind === 'tarea' && step.title.length < 3) {
        throw new BadRequestException('Escribe qué hay que hacer en cada tarea.');
      }
      const needsTag =
        step.kind === 'etiqueta' || (step.kind === 'condicion' && step.test === 'etiqueta');
      if (needsTag && !step.tag) throw new BadRequestException('Falta la etiqueta en uno de los pasos.');
      if (step.kind === 'condicion' && step.yes.length === 0 && step.no.length === 0) {
        throw new BadRequestException('Agrega un paso en el Sí o en el No de cada condición.');
      }
    }
  }

  // ---------- Quién entra ----------

  /** Mete a los clientes nuevos y avanza a los que ya les toca. Se recupera solo tras un reinicio */
  async sweep(now = new Date()): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const all = Object.values(this.store.getRawDatabase().flowsByBranch ?? {}).flat();
      for (const flow of all) {
        const branch = this.store.findBranchScoped(flow.organizationId, flow.branchId);
        if (!flow.enabled || !branch || !this.entitled(flow.organizationId, flow.branchId)) continue;
        try {
          this.detect(flow, branch, now);
          await this.advance(flow, branch, now);
        } catch (error) {
          this.logger.warn(`Flujo sin revisar: ${(error as Error)?.name ?? 'error'}`);
        }
      }
      this.forget(now.getTime());
    } finally {
      this.sweeping = false;
    }
  }

  private isInside(flow: FlowRecord, customerId: string): boolean {
    return this.enrollments(flow.branchId).some(
      (e) => e.flowId === flow.id && e.customerId === customerId && e.status === 'activo',
    );
  }

  private enter(flow: FlowRecord, customer: CustomerRecord, now = new Date()): void {
    this.enrollments(flow.branchId).unshift({
      id: `paso-${randomUUID()}`,
      flowId: flow.id,
      branchId: flow.branchId,
      customerId: customer.id,
      customerName: customer.name,
      stepId: flow.steps[0]?.id ?? null,
      waiting: false,
      dueAt: now.toISOString(),
      heldSince: null,
      enteredAt: now.toISOString(),
      endedAt: null,
      status: 'activo',
      detail: '',
    });
  }

  private detect(flow: FlowRecord, branch: BranchSummary, now: Date): void {
    let left = ENTRIES_PER_SWEEP;
    let changed = false;
    if (flow.trigger.kind === 'etiqueta' && !flow.once) {
      // Si se la quitan, al volver a ponérsela entra de nuevo
      for (const c of this.customers(flow.organizationId)) {
        if (flow.entered[c.id] && !has(c, flow.trigger.tag)) {
          delete flow.entered[c.id];
          changed = true;
        }
      }
    }
    for (const { customer, occurrence } of this.candidates(flow, branch, now)) {
      const before = flow.entered[customer.id];
      if (before === occurrence || (flow.once && before !== undefined)) continue;
      if (left <= 0) break;
      if (customer.unsubscribed || customer.doNotDisturb) continue;
      flow.entered[customer.id] = occurrence;
      changed = true;
      const today = this.enrollments(flow.branchId).filter(
        (e) =>
          e.flowId === flow.id &&
          e.customerId === customer.id &&
          (e.status === 'activo' || now.getTime() - Date.parse(e.enteredAt) < DAY),
      );
      if (today.some((e) => e.status === 'activo') || today.length >= ENTRIES_PER_DAY) continue;
      this.enter(flow, customer, now);
      left -= 1;
    }
    if (changed) this.store.persistAndAudit();
  }

  /** Clientes para los que ya pasó lo que inicia el flujo; de cada uno, solo lo más reciente */
  private candidates(flow: FlowRecord, branch: BranchSummary, now: Date): Candidate[] {
    const { organizationId, branchId, trigger } = flow;
    const db = this.store.getRawDatabase();
    const customers = this.customers(organizationId);
    const since = flow.enabledAt ?? now.toISOString();
    const latest = new Map<string, Candidate>();
    const add = (customer: CustomerRecord | undefined, occurrence: string) => {
      if (customer) latest.set(customer.id, { customer, occurrence });
    };
    switch (trigger.kind) {
      case 'cliente_nuevo':
        for (const c of customers) if (c.createdAt >= since) add(c, 'alta');
        break;
      case 'compra':
        for (const p of this.insights.purchasesSince(organizationId, branchId, since)) {
          if (p.cents >= Math.max(1, trigger.minCents)) add(p.customer, p.orderId);
        }
        break;
      case 'etiqueta':
        for (const c of customers) if (has(c, trigger.tag)) add(c, 'etiqueta');
        break;
      case 'formulario':
        for (const r of [...(db.formResponsesByBranch?.[branchId] ?? [])].sort((a, b) => a.at.localeCompare(b.at))) {
          if (r.formId !== trigger.formId || r.at < since || !r.customerId) continue;
          add(customers.find((c) => c.id === r.customerId), r.id);
        }
        break;
      case 'reserva_creada':
      case 'reserva_cancelada': {
        const cancelled = trigger.kind === 'reserva_cancelada';
        for (const r of db.reservationsByBranch[branchId] ?? []) {
          if ((r.status === 'cancelada') !== cancelled) continue;
          if ((cancelled ? r.updatedAt : r.createdAt) < since) continue;
          add(linkedCustomer(customers, { customerId: r.customerId ?? undefined, phone: r.customerPhone }), r.id);
        }
        break;
      }
      case 'cumpleanos': {
        const { date } = localClock(now, branch.timezone);
        for (const c of customers) if (isBirthday(c.birthday, date)) add(c, date.slice(0, 4));
        break;
      }
      case 'sin_volver': {
        const insights = this.orgInsights(organizationId, now);
        for (const c of customers) {
          const last = lastPurchaseOf(c, insights[c.id]);
          const away = last ? now.getTime() - Date.parse(last) : 0;
          if (last && away >= trigger.days * DAY && away < FORGOTTEN_MS) add(c, last);
        }
        break;
      }
    }
    return [...latest.values()];
  }

  private orgInsights(organizationId: string, now: Date): Record<string, CustomerInsight> {
    const branchIds = this.store
      .getRawDatabase()
      .branches.filter((b) => b.organizationId === organizationId)
      .map((b) => b.id);
    return this.insights.insights(organizationId, branchIds, now.getTime());
  }

  // ---------- Recorrido ----------

  private end(e: FlowEnrollment, status: 'terminado' | 'detenido', detail = ''): void {
    Object.assign(e, { status, detail, heldSince: null, endedAt: new Date().toISOString() });
  }

  private async advance(flow: FlowRecord, branch: BranchSummary, now: Date): Promise<void> {
    let known: Record<string, CustomerInsight> | null = null;
    const insight = (id: string) => (known ??= this.orgInsights(flow.organizationId, now))[id];
    const due = this.enrollments(flow.branchId)
      .filter((e) => e.flowId === flow.id && e.status === 'activo' && Date.parse(e.dueAt) <= now.getTime())
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
      .slice(0, STEPS_PER_SWEEP);
    for (const e of due) {
      for (let turn = 0; turn <= LIMITS.steps && e.status === 'activo'; turn += 1) {
        // Entre un mensaje y otro se pudo apagar el flujo, o borrar o dar de baja al cliente
        const customer = this.customers(flow.organizationId).find((c) => c.id === e.customerId);
        if (!customer || customer.unsubscribed || customer.doNotDisturb) {
          this.end(
            e,
            'detenido',
            customer ? 'Pidió no recibir mensajes.' : 'El cliente se eliminó del directorio.',
          );
          break;
        }
        if (e.stepId === null) {
          this.end(e, 'terminado');
          break;
        }
        const step = allFlowSteps(flow.steps).find((s) => s.id === e.stepId);
        if (!step) {
          this.end(e, 'detenido', 'Se quitó del flujo el paso en el que iba.');
          break;
        }
        const result = await this.run(flow, branch, e, step, customer, insight, now);
        if (e.status !== 'activo') break;
        if ('waitUntil' in result) {
          Object.assign(e, { waiting: true, dueAt: new Date(result.waitUntil).toISOString(), detail: '' });
          break;
        }
        if ('hold' in result) {
          const since = (e.heldSince ??= now.toISOString());
          const limit = flow.trigger.kind === 'cumpleanos' ? BIRTHDAY_HOLD_MS : MAX_HOLD_MS;
          e.detail = result.hold;
          if (now.getTime() - Date.parse(since) < limit) {
            e.dueAt = new Date(now.getTime() + HOLD_MS).toISOString();
            break;
          }
          this.move(e, nextFlowStep(flow.steps, step.id), `Se saltó un mensaje: ${result.hold}`);
          continue;
        }
        this.move(e, result.next);
      }
      this.store.persistAndAudit();
    }
  }

  private move(e: FlowEnrollment, next: string | null | undefined, detail = ''): void {
    Object.assign(e, { waiting: false, heldSince: null, detail });
    // El flujo se pudo cambiar mientras se enviaba
    if (next === undefined) this.end(e, 'detenido', 'Se quitó del flujo el paso en el que iba.');
    else e.stepId = next;
  }

  private async run(
    flow: FlowRecord,
    branch: BranchSummary,
    e: FlowEnrollment,
    step: FlowStep,
    customer: CustomerRecord,
    insight: (id: string) => CustomerInsight | undefined,
    now: Date,
  ): Promise<StepResult> {
    const { organizationId, branchId } = flow;
    const follow = () => ({ next: nextFlowStep(flow.steps, step.id) });
    switch (step.kind) {
      case 'esperar':
        return e.waiting
          ? follow()
          : { waitUntil: now.getTime() + step.amount * UNIT_MS[step.unit] };
      case 'condicion': {
        const branchSteps = this.test(flow, e, step, customer, insight(customer.id)) ? step.yes : step.no;
        return branchSteps[0] ? { next: branchSteps[0].id } : follow();
      }
      case 'etiqueta': {
        const tags = customer.tags ?? [];
        if (has(customer, step.tag) !== (step.action === 'agregar')) {
          this.crm.upsertCustomer(
            organizationId,
            {
              id: customer.id,
              name: customer.name,
              tags:
                step.action === 'agregar'
                  ? [...tags, step.tag]
                  : tags.filter((t) => t.toLowerCase() !== step.tag.toLowerCase()),
            },
            { userId: 'flujo', fullName: `Flujo «${flow.name}»` },
          );
        }
        return follow();
      }
      case 'tarea': {
        const { date, time } = localClock(now, branch.timezone);
        const due = fromWallMs(wallMs(date, time) + step.dueHours * HOUR);
        const values = { nombre: customer.name, negocio: this.automations.business(organizationId) };
        this.tasks.createAutomatic(organizationId, branchId, {
          title: this.automations.render(step.title, values).slice(0, 120),
          notes: this.automations.render(step.notes, values),
          urgent: step.urgent,
          dueDate: due.date,
          dueTime: due.time,
          assigneeId: step.assigneeId,
          customerId: customer.id,
          customerName: customer.name,
        });
        return follow();
      }
      case 'whatsapp':
      case 'correo': {
        const limits = this.automations.limits(organizationId, branchId);
        const hour = Number(localClock(now, branch.timezone).time.slice(0, 2));
        if (hour < limits.fromHour || hour >= limits.toHour) {
          return { hold: 'Espera el horario de envío.' };
        }
        const hold =
          step.kind === 'correo'
            ? await this.sendEmail(flow, e, step, customer)
            : await this.automations.sendFlow(
                organizationId,
                branch,
                { ...step, stepId: step.id, enrollmentId: e.id, flowName: flow.name, customer },
                now,
              );
        return hold ? { hold } : follow();
      }
    }
  }

  private test(
    flow: FlowRecord,
    e: FlowEnrollment,
    step: Extract<FlowStep, { kind: 'condicion' }>,
    customer: CustomerRecord,
    insight: CustomerInsight | undefined,
  ): boolean {
    switch (step.test) {
      case 'etiqueta':
        return has(customer, step.tag);
      case 'gasto':
        return (insight?.spentCents ?? 0) >= step.cents;
      case 'compro':
        return (lastPurchaseOf(customer, insight) ?? '') > e.enteredAt;
      case 'respondio': {
        const cfg = this.automations.config(flow.organizationId, flow.branchId);
        return Boolean(
          cfg &&
            this.automations
              .conversation(cfg, customer.phone)
              ?.messages.some((m) => m.direction === 'inbound' && m.createdAt > e.enteredAt),
        );
      }
    }
  }

  /** Igual que el WhatsApp: por qué debe esperar, o null cuando ya se resolvió */
  private async sendEmail(
    flow: FlowRecord,
    e: FlowEnrollment,
    step: Extract<FlowStep, { kind: 'correo' }>,
    customer: CustomerRecord,
  ): Promise<string | null> {
    const { organizationId, branchId } = flow;
    const key = `flujo:${e.id}:${step.id}`;
    const before = this.automations.runs(organizationId).find((r) => r.key === key);
    // Pendiente de una cuenta que no aceptó el envío; cualquier otro resultado es definitivo
    if (before && before.attempts > 0) return null;
    const allowed = canReceivePromos(customer, 'email');
    if (allowed && !this.email.connection(organizationId)) return 'Mailjet no está conectado.';
    const run =
      before ??
      this.automations.newRun(organizationId, branchId, {
        recipe: 'flujo',
        flowName: flow.name,
        key,
        customerId: customer.id,
        name: customer.name,
        phone: customer.phone,
      });
    Object.assign(run, {
      channel: 'correo',
      text: step.content.subject,
      attempts: 1,
      at: new Date().toISOString(),
    });
    if (!allowed) {
      Object.assign(run, { status: 'omitido', detail: 'No acepta promociones por correo o su dirección rebota.' });
      return null;
    }
    run.status = 'enviando';
    // Se guarda antes de enviar: si el servidor se apaga a la mitad, no se manda dos veces
    this.store.persistAndAudit();
    const result = await this.email.send(organizationId, branchId, step.content, [
      {
        customerId: customer.id,
        name: customer.name,
        email: customer.email.toLowerCase(),
        customId: `f|${flow.id}|${customer.id}`,
      },
    ]);
    if (!result.ok) {
      Object.assign(run, { status: 'fallido', attempts: 0, detail: result.detail });
      return result.detail;
    }
    const outcome = result.outcomes[0]!;
    Object.assign(
      run,
      outcome.kind === 'enviado'
        ? { status: 'hecho', detail: '' }
        : {
            status: 'fallido',
            detail:
              outcome.kind === 'rechazado'
                ? outcome.detail
                : 'Mailjet no confirmó el envío. Puede que sí haya llegado.',
          },
    );
    return null;
  }

  private forget(now: number): void {
    const all = this.store.getRawDatabase().flowEnrollmentsByBranch ?? {};
    const old = (e: FlowEnrollment) =>
      e.status !== 'activo' && now - Date.parse(e.endedAt ?? e.enteredAt) > KEPT_MS;
    for (const [branchId, list] of Object.entries(all)) {
      if (!list.some(old)) continue;
      all[branchId] = list.filter((e) => !old(e));
      this.store.persistAndAudit();
    }
  }
}
