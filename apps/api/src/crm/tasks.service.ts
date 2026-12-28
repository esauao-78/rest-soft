import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  isIsoDate,
  isTaskOverdue,
  nextTaskDate,
  TASK_REPEAT_LABELS,
  type SaveTaskInput,
  type SessionContext,
  type TaskRecord,
  type TasksResponse,
} from '@mesa-norte/contracts';
import { randomUUID } from 'node:crypto';
import { OwnerAssistantService } from '../ai/owner-assistant.service';
import { fromWallMs, localClock, wallMs } from '../common/local-clock';
import { TenantStoreService } from '../store/tenant-store.service';

const DAY_MS = 86_400_000;
/** Las terminadas se ven dos meses y se guardan poco más de un año */
const SHOWN_MS = 60 * DAY_MS;
const KEPT_MS = 400 * DAY_MS;
const NOTIFY_FROM = '08:00';
const NOTIFY_TO = '22:00';

type AutomaticTask = Pick<TaskRecord, 'title' | 'notes' | 'urgent' | 'dueDate' | 'dueTime'> &
  Partial<Pick<TaskRecord, 'assigneeId' | 'customerId' | 'customerName' | 'reservationId'>>;

const isManager = (session: SessionContext) =>
  session.role === 'owner' || session.role === 'manager';

@Injectable()
export class TasksService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TasksService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(OwnerAssistantService) private readonly owner: OwnerAssistantService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.sweep(), 60_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  private tasks(branchId: string): TaskRecord[] {
    return ((this.store.getRawDatabase().tasksByBranch ??= {})[branchId] ??= []);
  }

  private clock(organizationId: string, branchId: string, now = new Date()) {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada.');
    return localClock(now, branch.timezone);
  }

  /** Personas con acceso a la sucursal */
  people(organizationId: string, branchId: string): Array<{ id: string; name: string }> {
    return this.store
      .getRawDatabase()
      .memberships.filter(
        (m) =>
          m.organizationId === organizationId &&
          m.status === 'active' &&
          (m.role === 'owner' || m.branchIds.includes(branchId)),
      )
      .map((m) => ({ id: m.userId, name: m.fullName }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  private assignee(organizationId: string, branchId: string, id: string) {
    if (!id) return { assigneeId: '', assigneeName: '' };
    const person = this.people(organizationId, branchId).find((p) => p.id === id);
    if (!person) throw new BadRequestException('Esa persona ya no tiene acceso a la sucursal.');
    return { assigneeId: person.id, assigneeName: person.name };
  }

  private find(session: SessionContext, branchId: string, id: string): TaskRecord {
    const task = this.tasks(branchId).find(
      (t) => t.id === id && t.organizationId === session.organization.id,
    );
    if (!task) throw new NotFoundException('Esta tarea ya no existe.');
    if (!isManager(session) && task.assigneeId && task.assigneeId !== session.user.id) {
      throw new ForbiddenException('Esta tarea es de otra persona.');
    }
    return task;
  }

  private assertManager(session: SessionContext): void {
    if (!isManager(session)) {
      throw new ForbiddenException('Solo el dueño o gerente puede crear y cambiar tareas.');
    }
  }

  list(session: SessionContext, branchId: string): TasksResponse {
    const organizationId = session.organization.id;
    const { date, time } = this.clock(organizationId, branchId);
    const manager = isManager(session);
    return {
      today: date,
      time,
      canManage: manager,
      me: session.user.id,
      tasks: this.tasks(branchId)
        .filter(
          (t) =>
            t.organizationId === organizationId &&
            (manager || !t.assigneeId || t.assigneeId === session.user.id) &&
            (t.status === 'pendiente' ||
              Date.now() - Date.parse(t.completedAt ?? t.createdAt) < SHOWN_MS),
        )
        .sort((a, b) =>
          `${a.dueDate}${a.dueTime || '24'}`.localeCompare(`${b.dueDate}${b.dueTime || '24'}`),
        ),
      people: manager ? this.people(organizationId, branchId) : [],
    };
  }

  save(
    session: SessionContext,
    branchId: string,
    id: string | null,
    input: SaveTaskInput,
  ): { task: TaskRecord } {
    this.assertManager(session);
    const organizationId = session.organization.id;
    const existing = id ? this.find(session, branchId, id) : null;
    if (existing && existing.status !== 'pendiente') {
      throw new BadRequestException('Esta tarea ya terminó. Ábrela de nuevo para cambiarla.');
    }
    const { date: today } = this.clock(organizationId, branchId);
    const title = String(input.title ?? existing?.title ?? '').trim().slice(0, 120);
    if (title.length < 3) throw new BadRequestException('Escribe qué hay que hacer.');
    const dueDate = input.dueDate ?? existing?.dueDate ?? today;
    if (!isIsoDate(dueDate)) throw new BadRequestException('Elige una fecha válida.');
    const dueTime = input.dueTime ?? existing?.dueTime ?? '';
    if (dueTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(dueTime)) {
      throw new BadRequestException('Elige una hora válida.');
    }
    const repeat = input.repeat ?? existing?.repeat ?? 'nunca';
    if (!Object.hasOwn(TASK_REPEAT_LABELS, repeat)) {
      throw new BadRequestException('Elige cada cuándo se repite.');
    }
    const weekdays = [...new Set((input.weekdays ?? existing?.weekdays ?? []).map(Number))]
      .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      .sort();
    const customerId =
      input.customerId === undefined ? (existing?.customerId ?? null) : input.customerId || null;
    const customer = (this.store.getRawDatabase().customersByOrg[organizationId] ?? []).find(
      (c) => c.id === customerId,
    );
    if (input.customerId && !customer) {
      throw new BadRequestException('Este cliente ya no está en el directorio.');
    }
    const task: TaskRecord = {
      ...(existing ?? this.blank(organizationId, branchId, session.user.fullName)),
      title,
      notes: String(input.notes ?? existing?.notes ?? '').trim().slice(0, 1000),
      urgent: input.urgent ?? existing?.urgent ?? false,
      dueDate,
      dueTime,
      ...this.assignee(
        organizationId,
        branchId,
        String(input.assigneeId ?? existing?.assigneeId ?? ''),
      ),
      repeat,
      weekdays: repeat === 'diaria' && weekdays.length < 7 ? weekdays : [],
      anchorDay: Number(dueDate.slice(8)),
      customerId,
      customerName: customer?.name ?? (customerId ? (existing?.customerName ?? '') : ''),
      notifyOwner: input.notifyOwner ?? existing?.notifyOwner ?? false,
    };
    // Si se movió la fecha, un nuevo vencimiento vuelve a avisar
    if (existing && (existing.dueDate !== dueDate || existing.dueTime !== dueTime)) {
      delete task.notifiedAt;
    }
    if (existing) Object.assign(existing, task, { notifiedAt: task.notifiedAt });
    else this.tasks(branchId).unshift(task);
    this.audit(session, task, existing ? 'task.updated' : 'task.created', `Tarea: ${title}`);
    return { task: existing ?? task };
  }

  private blank(organizationId: string, branchId: string, createdBy: string): TaskRecord {
    return {
      id: `task-${randomUUID()}`,
      organizationId,
      branchId,
      title: '',
      notes: '',
      urgent: false,
      status: 'pendiente',
      dueDate: '',
      dueTime: '',
      assigneeId: '',
      assigneeName: '',
      repeat: 'nunca',
      weekdays: [],
      anchorDay: 1,
      seriesId: `serie-${randomUUID()}`,
      customerId: null,
      customerName: '',
      reservationId: null,
      notifyOwner: false,
      origin: 'manual',
      createdBy,
      createdAt: new Date().toISOString(),
      completedAt: null,
      completedBy: '',
    };
  }

  /** Tarea creada por una automatización */
  createAutomatic(organizationId: string, branchId: string, input: AutomaticTask): TaskRecord {
    const assigned = this.people(organizationId, branchId).find((p) => p.id === input.assigneeId);
    const task: TaskRecord = {
      ...this.blank(organizationId, branchId, 'Automatización'),
      ...input,
      assigneeId: assigned?.id ?? '',
      assigneeName: assigned?.name ?? '',
      anchorDay: Number(input.dueDate.slice(8)),
      origin: 'automatica',
    };
    this.tasks(branchId).unshift(task);
    this.store.persistAndAudit();
    return task;
  }

  setStatus(
    session: SessionContext,
    branchId: string,
    id: string,
    status: unknown,
  ): { task: TaskRecord } {
    const task = this.find(session, branchId, id);
    if (status === 'pendiente') {
      this.assertManager(session);
      // La repetición que se creó al terminarla sobra si se vuelve a abrir
      const list = this.tasks(branchId);
      const next = list.findIndex(
        (t) => t.seriesId === task.seriesId && t !== task && t.status === 'pendiente',
      );
      if (next >= 0) list.splice(next, 1);
      Object.assign(task, { status, completedAt: null, completedBy: '' });
    } else if (status === 'hecha') {
      if (task.status !== 'pendiente') return { task };
      this.finish(task, 'hecha', session.user.fullName);
      this.spawnNext(task, this.clock(task.organizationId, branchId).date);
    } else {
      throw new BadRequestException('Estado no válido.');
    }
    this.audit(session, task, `task.${status}`, `Tarea ${status}: ${task.title}`);
    return { task };
  }

  /** Quita la tarea; en una rutina, también deja de repetirse */
  remove(session: SessionContext, branchId: string, id: string): { ok: true } {
    this.assertManager(session);
    const task = this.find(session, branchId, id);
    const list = this.tasks(branchId);
    list.splice(list.indexOf(task), 1);
    this.audit(session, task, 'task.deleted', `Tarea eliminada: ${task.title}`);
    return { ok: true };
  }

  private finish(task: TaskRecord, status: 'hecha' | 'no_hecha', by: string): void {
    Object.assign(task, { status, completedAt: new Date().toISOString(), completedBy: by });
  }

  private spawnNext(task: TaskRecord, after: string): void {
    const dueDate = nextTaskDate(task, after);
    if (!dueDate) return;
    const next: TaskRecord = {
      ...task,
      id: `task-${randomUUID()}`,
      status: 'pendiente',
      dueDate,
      createdAt: new Date().toISOString(),
      completedAt: null,
      completedBy: '',
    };
    delete next.notifiedAt;
    this.tasks(task.branchId).unshift(next);
  }

  private audit(session: SessionContext, task: TaskRecord, action: string, reason: string): void {
    this.store.persistAndAudit({
      organizationId: task.organizationId,
      branchId: task.branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action,
      targetType: 'task',
      targetId: task.id,
      reason,
    });
  }

  /** Pasa las rutinas al día que toca y avisa de las vencidas. Se revisa cada minuto */
  async sweep(now = new Date()): Promise<void> {
    let changed = false;
    const late: TaskRecord[] = [];
    for (const [branchId, list] of Object.entries(this.store.getRawDatabase().tasksByBranch ?? {})) {
      const organizationId = list[0]?.organizationId;
      const branch = organizationId && this.store.findBranchScoped(organizationId, branchId);
      if (!branch) continue;
      const { date, time } = localClock(now, branch.timezone);
      const yesterday = fromWallMs(wallMs(date, '12:00') - DAY_MS).date;
      for (const task of [...list]) {
        if (task.status !== 'pendiente') continue;
        // Llegó el siguiente turno de la rutina y el anterior quedó sin hacer
        if (task.dueDate < date && nextTaskDate(task, yesterday) === date) {
          this.finish(task, 'no_hecha', '');
          this.spawnNext(task, yesterday);
          changed = true;
        } else if (
          task.notifyOwner &&
          !task.notifiedAt &&
          time >= NOTIFY_FROM &&
          time < NOTIFY_TO &&
          isTaskOverdue(task, date, time)
        ) {
          task.notifiedAt = now.toISOString();
          late.push(task);
          changed = true;
        }
      }
      const kept = list.filter(
        (t) => !t.completedAt || now.getTime() - Date.parse(t.completedAt) < KEPT_MS,
      );
      if (kept.length < list.length) {
        list.splice(0, list.length, ...kept);
        changed = true;
      }
    }
    if (changed) this.store.persistAndAudit();
    for (const task of late) {
      await this.owner.notifyTask(task).catch((error: unknown) => {
        this.logger.warn(`Aviso de tarea sin enviar: ${(error as Error)?.name ?? 'error'}`);
      });
    }
  }
}
