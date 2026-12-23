import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  type CleaningBranchSettings,
  type CleaningComplianceReport,
  type CleaningTask,
  type CleaningTaskType,
  type CleaningTemplate,
  type SessionContext,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';

@Injectable()
export class CleaningService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
  ) {}

  private ensureCollections() {
    const db = this.store.getRawDatabase();
    if (!db.cleaningSettingsByBranch) db.cleaningSettingsByBranch = {};
    if (!db.cleaningTemplatesByBranch) db.cleaningTemplatesByBranch = {};
    if (!db.cleaningTasksByBranch) db.cleaningTasksByBranch = {};
    return {
      db,
      settingsMap: db.cleaningSettingsByBranch,
      templatesMap: db.cleaningTemplatesByBranch,
      tasksMap: db.cleaningTasksByBranch,
    };
  }

  private assertBranch(session: SessionContext, branchId: string): void {
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('No tienes acceso a esta sucursal.');
    }
  }

  getOverview(session: SessionContext, branchId: string, dateParam?: string) {
    this.assertBranch(session, branchId);
    const { settingsMap, templatesMap, tasksMap } = this.ensureCollections();
    const orgId = session.organization.id;
    const today = (dateParam ?? '').trim() || new Date().toISOString().slice(0, 10);

    const settings: CleaningBranchSettings = settingsMap[branchId] ?? {
      branchId,
      autoCleanOnTableFree: false,
      tableCleanToleranceMinutes: 10,
      updatedAt: new Date().toISOString(),
    };

    const templates = (templatesMap[branchId] ?? []).filter(
      (t) => t.organizationId === orgId,
    );

    const nowMs = Date.now();
    const allBranchTasks = (tasksMap[branchId] ?? []).filter(
      (t) => t.organizationId === orgId && t.scheduledDate === today,
    );

    // Recalcular atraso en vivo sin bloquear nada
    for (const t of allBranchTasks) {
      const done = t.status === 'aprobada';
      t.delayed = !done && new Date(t.dueAt).getTime() < nowMs;
    }

    // Personal de limpieza solo ve sus tareas asignadas; supervisor/admin ve todas
    const isCleaningStaffOnly =
      session.operationalProfile?.profileKey === 'limpieza' &&
      !session.operationalProfile.allowedActions.includes('limpieza.supervisar');
    const visibleTasks = isCleaningStaffOnly
      ? allBranchTasks.filter(
          (t) =>
            t.assignedUserId === session.user.id ||
            t.substituteUserId === session.user.id,
        )
      : allBranchTasks;

    const report = this.buildReport(allBranchTasks);

    return {
      branchId,
      date: today,
      settings,
      templates,
      tasks: visibleTasks,
      report,
    };
  }

  private buildReport(tasks: CleaningTask[]): CleaningComplianceReport {
    const totalTasks = tasks.length;
    const approved = tasks.filter((t) => t.status === 'aprobada').length;
    const pending = tasks.filter((t) => t.status === 'pendiente').length;
    const inProgress = tasks.filter((t) => t.status === 'en_curso').length;
    const awaitingVerification = tasks.filter((t) => t.status === 'por_verificar').length;
    const rejected = tasks.filter((t) => t.status === 'devuelta').length;
    const delayed = tasks.filter((t) => t.delayed).length;
    const uncovered = tasks.filter((t) => t.uncovered).length;

    const areaMap = new Map<string, { total: number; approved: number; delayed: number }>();
    for (const t of tasks) {
      const cur = areaMap.get(t.areaName) ?? { total: 0, approved: 0, delayed: 0 };
      cur.total += 1;
      if (t.status === 'aprobada') cur.approved += 1;
      if (t.delayed) cur.delayed += 1;
      areaMap.set(t.areaName, cur);
    }

    return {
      totalTasks,
      approved,
      pending,
      inProgress,
      awaitingVerification,
      rejected,
      delayed,
      uncovered,
      compliancePct: totalTasks > 0 ? Math.round((approved / totalTasks) * 100) : 100,
      byArea: Array.from(areaMap.entries()).map(([areaName, stats]) => ({
        areaName,
        ...stats,
      })),
    };
  }

  updateSettings(
    session: SessionContext,
    branchId: string,
    input: { autoCleanOnTableFree?: boolean; tableCleanToleranceMinutes?: number },
  ): CleaningBranchSettings {
    this.assertBranch(session, branchId);
    const { settingsMap } = this.ensureCollections();
    const prev = settingsMap[branchId];
    const next: CleaningBranchSettings = {
      branchId,
      autoCleanOnTableFree:
        typeof input.autoCleanOnTableFree === 'boolean'
          ? input.autoCleanOnTableFree
          : (prev?.autoCleanOnTableFree ?? false),
      tableCleanToleranceMinutes: Math.max(
        1,
        Math.min(120, Math.round(input.tableCleanToleranceMinutes ?? prev?.tableCleanToleranceMinutes ?? 10)),
      ),
      updatedAt: new Date().toISOString(),
    };
    settingsMap[branchId] = next;
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'cleaning.settings_updated',
      targetType: 'branch',
      targetId: branchId,
      reason: `Limpieza automática de mesas: ${next.autoCleanOnTableFree ? 'ACTIVADA' : 'DESACTIVADA'}`,
    });
    return next;
  }

  createTemplate(
    session: SessionContext,
    branchId: string,
    input: {
      name: string;
      areaName: string;
      taskType: CleaningTaskType;
      intervalMinutes?: number | null;
      shiftStartTime?: string;
      shiftEndTime?: string;
      estimatedDurationMinutes?: number;
      toleranceMinutes?: number;
      requiresVerification?: boolean;
      requiresPhotoEvidence?: boolean;
      checklistSteps?: string[];
    },
  ): CleaningTemplate {
    this.assertBranch(session, branchId);
    const name = (input.name ?? '').trim();
    const areaName = (input.areaName ?? '').trim();
    if (!name || !areaName) {
      throw new BadRequestException('Captura nombre y área de la plantilla de limpieza.');
    }
    const { templatesMap } = this.ensureCollections();
    const tpl: CleaningTemplate = {
      id: `cln-tpl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      organizationId: session.organization.id,
      branchId,
      name,
      areaName,
      taskType: input.taskType || 'frecuencia',
      intervalMinutes:
        input.intervalMinutes && input.intervalMinutes > 0
          ? Math.round(input.intervalMinutes)
          : null,
      shiftStartTime: input.shiftStartTime?.trim() || '08:00',
      shiftEndTime: input.shiftEndTime?.trim() || '14:00',
      estimatedDurationMinutes: Math.max(1, Math.round(input.estimatedDurationMinutes ?? 15)),
      toleranceMinutes: Math.max(0, Math.round(input.toleranceMinutes ?? 10)),
      requiresVerification: Boolean(input.requiresVerification),
      requiresPhotoEvidence: Boolean(input.requiresPhotoEvidence),
      checklistSteps: (input.checklistSteps ?? []).map((s) => s.trim()).filter(Boolean),
      qrCodeToken: `CLN-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      active: true,
      createdAt: new Date().toISOString(),
    };
    templatesMap[branchId] = [tpl, ...(templatesMap[branchId] ?? [])];
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'cleaning.template_created',
      targetType: 'cleaning_template',
      targetId: tpl.id,
      reason: `Plantilla de limpieza creada: ${tpl.name} (${tpl.areaName})`,
    });
    return tpl;
  }

  private parseHhMm(hhmm: string): number {
    const [hRaw, mRaw] = hhmm.split(':');
    const h = Number.parseInt(hRaw ?? '8', 10);
    const m = Number.parseInt(mRaw ?? '0', 10);
    return (Number.isFinite(h) ? h : 8) * 60 + (Number.isFinite(m) ? m : 0);
  }

  private formatHhMm(totalMinutes: number): string {
    const h = Math.floor(totalMinutes / 60) % 24;
    const m = totalMinutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  /**
   * Programador y rotación automática idempotente:
   * Ej. Turno 08:00 a 14:00, baños cada 120 min con fin excluyente -> genera 08:00, 10:00 y 12:00 una sola vez.
   */
  generateSchedule(
    session: SessionContext,
    branchId: string,
    input: {
      date: string;
      availableStaff?: Array<{ userId: string; fullName: string }>;
      absentUserIds?: string[];
    },
  ): { created: CleaningTask[]; skippedDuplicates: number; allForDate: CleaningTask[] } {
    this.assertBranch(session, branchId);
    const { db, templatesMap, tasksMap } = this.ensureCollections();
    const orgId = session.organization.id;
    const date = (input.date ?? '').trim() || new Date().toISOString().slice(0, 10);
    const absentSet = new Set(input.absentUserIds ?? []);

    // Pool de empleados disponibles para rotación justa
    const defaultStaff = db.memberships
      .filter(
        (m) =>
          m.organizationId === orgId &&
          m.status === 'active' &&
          (m.branchIds.includes(branchId) || m.role === 'owner' || m.role === 'manager') &&
          !absentSet.has(m.userId),
      )
      .map((m) => ({ userId: m.userId, fullName: m.fullName }));

    const pool = (
      input.availableStaff && input.availableStaff.length > 0
        ? input.availableStaff.filter((s) => !absentSet.has(s.userId))
        : defaultStaff
    );

    const templates = (templatesMap[branchId] ?? []).filter(
      (t) => t.organizationId === orgId && t.active,
    );
    const existing = tasksMap[branchId] ?? [];
    const existingKeys = new Set(existing.map((t) => t.scheduleKey));

    const created: CleaningTask[] = [];
    let skippedDuplicates = 0;
    let cursor = 0;
    const now = new Date().toISOString();

    for (const tpl of templates) {
      const startMin = this.parseHhMm(tpl.shiftStartTime);
      const endMin = this.parseHhMm(tpl.shiftEndTime);
      const slots: number[] = [];

      if (tpl.intervalMinutes && tpl.intervalMinutes > 0 && endMin > startMin) {
        for (let t = startMin; t < endMin; t += tpl.intervalMinutes) {
          slots.push(t);
        }
      } else {
        slots.push(startMin);
      }

      for (const slotMin of slots) {
        const hhmm = this.formatHhMm(slotMin);
        const scheduleKey = `${orgId}::${branchId}::${tpl.id}::${date}::${hhmm}`;
        if (existingKeys.has(scheduleKey)) {
          skippedDuplicates += 1;
          continue;
        }
        existingKeys.add(scheduleKey);

        const primary = pool.length > 0 ? pool[cursor % pool.length]! : null;
        const substitute = pool.length > 1 ? pool[(cursor + 1) % pool.length]! : null;
        cursor += 1;

        const dueMinutes = slotMin + tpl.estimatedDurationMinutes + tpl.toleranceMinutes;
        const dueDate = new Date(`${date}T${this.formatHhMm(dueMinutes)}:00.000Z`);

        const task: CleaningTask = {
          id: `cln-task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          organizationId: orgId,
          branchId,
          templateId: tpl.id,
          templateName: tpl.name,
          areaName: tpl.areaName,
          taskType: tpl.taskType,
          scheduledDate: date,
          scheduledTime: hhmm,
          dueAt: dueDate.toISOString(),
          assignedUserId: primary?.userId ?? null,
          assignedUserName: primary?.fullName ?? null,
          substituteUserId: substitute?.userId ?? null,
          substituteUserName: substitute?.fullName ?? null,
          uncovered: !primary,
          status: 'pendiente',
          delayed: false,
          startedAt: null,
          completedAt: null,
          verifiedBy: null,
          verifiedAt: null,
          rejectionReason: null,
          evidenceNote: null,
          evidencePhotoUrl: null,
          linkedMaintenanceOrderId: null,
          scheduleKey,
          createdAt: now,
          updatedAt: now,
        };
        created.push(task);
      }
    }

    if (created.length > 0) {
      tasksMap[branchId] = [...created, ...existing];
      this.store.persistAndAudit({
        organizationId: orgId,
        branchId,
        actorUserId: session.user.id,
        actorName: session.user.fullName,
        action: 'cleaning.schedule_generated',
        targetType: 'branch',
        targetId: branchId,
        reason: `Programador de limpieza (${date}): ${created.length} tareas generadas, ${skippedDuplicates} omitidas por idempotencia`,
      });
    }

    const allForDate = (tasksMap[branchId] ?? []).filter(
      (t) => t.organizationId === orgId && t.scheduledDate === date,
    );
    return { created, skippedDuplicates, allForDate };
  }

  /**
   * Opcional: al cobrar/liberar una mesa, si autoCleanOnTableFree está activo,
   * crea tarea de limpieza y coloca la mesa en estado visual 'en limpieza' sin bloquear el cobro.
   */
  triggerTableCleaning(
    organizationId: string,
    branchId: string,
    tableId: string,
    tableNumber: number,
    actor: { userId: string; fullName: string },
  ): CleaningTask | null {
    const { db, settingsMap, tasksMap } = this.ensureCollections();
    const settings = settingsMap[branchId];
    if (!settings?.autoCleanOnTableFree) return null;

    const now = new Date();
    const date = now.toISOString().slice(0, 10);
    const hhmm = now.toISOString().slice(11, 16);
    const scheduleKey = `${organizationId}::${branchId}::table-${tableId}::${now.getTime()}`;

    const task: CleaningTask = {
      id: `cln-mesa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 4)}`,
      organizationId,
      branchId,
      templateId: 'auto-mesa',
      templateName: `Limpieza de Mesa #${tableNumber}`,
      areaName: 'Salón',
      taskType: 'mesa_liberada',
      scheduledDate: date,
      scheduledTime: hhmm,
      dueAt: new Date(
        now.getTime() + (settings.tableCleanToleranceMinutes || 10) * 60_000,
      ).toISOString(),
      assignedUserId: null,
      assignedUserName: 'Turno de limpieza',
      substituteUserId: null,
      substituteUserName: null,
      uncovered: false,
      status: 'pendiente',
      delayed: false,
      tableId,
      tableNumber,
      startedAt: null,
      completedAt: null,
      verifiedBy: null,
      verifiedAt: null,
      rejectionReason: null,
      evidenceNote: null,
      evidencePhotoUrl: null,
      linkedMaintenanceOrderId: null,
      scheduleKey,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };

    tasksMap[branchId] = [task, ...(tasksMap[branchId] ?? [])];

    const floor = db.floorsByBranch[branchId];
    const table = floor?.tables.find((t) => t.id === tableId);
    if (table) {
      table.cleaningPending = true;
    }

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'cleaning.table_triggered',
      targetType: 'table',
      targetId: tableId,
      reason: `Mesa #${tableNumber} marcada en limpieza automática`,
    });
    return task;
  }

  transitionTask(
    session: SessionContext,
    branchId: string,
    taskId: string,
    action: 'start' | 'complete' | 'approve' | 'reject',
    input?: { evidenceNote?: string; evidencePhotoUrl?: string; rejectionReason?: string },
  ): CleaningTask {
    this.assertBranch(session, branchId);
    const { db, templatesMap, tasksMap } = this.ensureCollections();
    const list = tasksMap[branchId] ?? [];
    const task = list.find(
      (t) => t.id === taskId && t.organizationId === session.organization.id,
    );
    if (!task) throw new NotFoundException('Tarea de limpieza no encontrada.');

    const now = new Date().toISOString();
    const tpl = (templatesMap[branchId] ?? []).find(
      (x) => x.id === task.templateId,
    );

    if (action === 'start') {
      task.status = 'en_curso';
      task.startedAt = task.startedAt ?? now;
    } else if (action === 'complete') {
      task.completedAt = now;
      task.evidenceNote = input?.evidenceNote?.trim() || task.evidenceNote;
      task.evidencePhotoUrl = input?.evidencePhotoUrl?.trim() || task.evidencePhotoUrl;
      task.status = tpl?.requiresVerification ? 'por_verificar' : 'aprobada';
      if (!tpl?.requiresVerification) {
        task.verifiedBy = session.user.fullName;
        task.verifiedAt = now;
      }
    } else if (action === 'approve') {
      task.status = 'aprobada';
      task.verifiedBy = session.user.fullName;
      task.verifiedAt = now;
      task.rejectionReason = null;
    } else if (action === 'reject') {
      const reason = input?.rejectionReason?.trim();
      if (!reason) {
        throw new BadRequestException('Indica el motivo de la devolución.');
      }
      task.status = 'devuelta';
      task.rejectionReason = reason;
    }

    task.updatedAt = now;

    // Si la tarea era de mesa y ya quedó aprobada, regresar mesa a estado libre
    if (task.status === 'aprobada' && task.tableId) {
      const floor = db.floorsByBranch[branchId];
      const table = floor?.tables.find((t) => t.id === task.tableId);
      if (table && table.cleaningPending) {
        table.cleaningPending = false;
        table.status = 'libre';
      }
    }

    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: `cleaning.task_${action}`,
      targetType: 'cleaning_task',
      targetId: task.id,
      reason: `Tarea «${task.templateName}» (${task.areaName}) → ${task.status}`,
    });
    return task;
  }
}
