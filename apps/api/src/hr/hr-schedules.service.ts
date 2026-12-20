import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  computeShiftDurationMinutes,
  shiftToIntervalMs,
  type HrSchedulesOverviewResponse,
  type HrShiftAssignment,
  type HrShiftKind,
  type HrShiftSwapRequest,
  type HrWorkSchedule,
  type SessionContext,
} from '@mesa-norte/contracts';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';

export interface CreateScheduleInput {
  weekStartDate: string;
  label?: string;
  minCoveragePerShift?: number;
}

export interface AddShiftAssignmentInput {
  scheduleId: string;
  employmentId: string;
  date: string;
  shiftKind: HrShiftKind;
  startTime: string;
  endTime: string;
  breakMinutes?: number;
  zone?: string;
  notes?: string;
}

export interface CreateShiftSwapInput {
  assignmentId: string;
  toEmploymentId: string;
  reason: string;
}

@Injectable()
export class HrSchedulesService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
  ) {}

  private ensureOrgCollections(orgId: string) {
    const db = this.store.getRawDatabase();
    db.hrSchedulesByOrg = db.hrSchedulesByOrg ?? {};
    db.hrShiftAssignmentsByOrg = db.hrShiftAssignmentsByOrg ?? {};
    db.hrShiftSwapsByOrg = db.hrShiftSwapsByOrg ?? {};

    db.hrSchedulesByOrg[orgId] = db.hrSchedulesByOrg[orgId] ?? [];
    db.hrShiftAssignmentsByOrg[orgId] = db.hrShiftAssignmentsByOrg[orgId] ?? [];
    db.hrShiftSwapsByOrg[orgId] = db.hrShiftSwapsByOrg[orgId] ?? [];

    return {
      db,
      schedules: db.hrSchedulesByOrg[orgId]!,
      assignments: db.hrShiftAssignmentsByOrg[orgId]!,
      swaps: db.hrShiftSwapsByOrg[orgId]!,
    };
  }

  private assertAccess(session: SessionContext, branchId: string): void {
    this.saas.assertModuleEnabled(session.organization.id, branchId, 'rh.horarios');
    if (session.role !== 'owner' && session.role !== 'manager') {
      throw new ForbiddenException(
        'Solo Dueño o Gerente pueden administrar horarios laborales.',
      );
    }
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('No tienes acceso a esta sucursal.');
    }
  }

  getOverview(
    session: SessionContext,
    branchId: string,
    requestId = 'req-sch-ov',
  ): HrSchedulesOverviewResponse {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const branch = session.allowedBranches.find((b) => b.id === branchId);
    const { db, schedules, assignments, swaps } = this.ensureOrgCollections(orgId);

    const branchSchedules = schedules.filter((s) => s.branchId === branchId);
    const branchAssignments = assignments.filter((a) => a.branchId === branchId);
    const branchSwaps = swaps.filter((sw) => sw.branchId === branchId);

    // Propuesta de cobertura basada en demanda agregada POS + reservas (sin publicar automáticamente)
    const ordersCount = (db.ordersByBranch[branchId] ?? []).length;
    const reservationsCount = (db.reservationsByBranch[branchId] ?? []).length;
    const baseDaily = Math.max(15, Math.round((ordersCount + reservationsCount) / 7));
    const weekStart =
      branchSchedules[0]?.weekStartDate ?? new Date().toISOString().slice(0, 10);
    const startDateObj = new Date(`${weekStart}T12:00:00Z`);
    const recommendedStaffPerDay = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(startDateObj.getTime() + i * 86_400_000);
      const isWeekend = d.getUTCDay() === 0 || d.getUTCDay() === 5 || d.getUTCDay() === 6;
      const expectedOrders = isWeekend ? Math.round(baseDaily * 1.4) : baseDaily;
      return {
        date: d.toISOString().slice(0, 10),
        expectedOrders,
        recommendedStaff: Math.max(2, Math.ceil(expectedOrders / 12)),
      };
    });

    return {
      requestId,
      branchId,
      branchName: branch?.name ?? branchId,
      schedules: branchSchedules,
      assignments: branchAssignments,
      swapRequests: branchSwaps,
      aiCoverageProposal: {
        branchId,
        weekStartDate: weekStart,
        sourceNote:
          'Propuesta generada con demanda agregada POS y reservas. Requiere autorización humana para publicar.',
        recommendedStaffPerDay,
      },
    };
  }

  createSchedule(
    session: SessionContext,
    branchId: string,
    input: CreateScheduleInput,
  ): { schedule: HrWorkSchedule } {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const { schedules } = this.ensureOrgCollections(orgId);

    const weekStartDate = (input.weekStartDate ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStartDate)) {
      throw new BadRequestException('Indica la fecha de inicio de semana (YYYY-MM-DD).');
    }

    const existing = schedules.find(
      (s) => s.branchId === branchId && s.weekStartDate === weekStartDate,
    );
    if (existing) {
      throw new ConflictException(`Ya existe un horario para la semana ${weekStartDate}.`);
    }

    const now = new Date().toISOString();
    const schedule: HrWorkSchedule = {
      id: `sch-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId,
      weekStartDate,
      label: (input.label ?? '').trim() || `Semana del ${weekStartDate}`,
      status: 'borrador',
      minCoveragePerShift: Math.max(1, Math.round(Number(input.minCoveragePerShift ?? 2))),
      publishedBy: null,
      publishedAt: null,
      createdBy: session.user.fullName,
      createdAt: now,
      updatedAt: now,
    };

    schedules.unshift(schedule);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.schedule.created',
      targetType: 'hr_work_schedule',
      targetId: schedule.id,
      reason: `Horario borrador creado (${weekStartDate})`,
    });
    return { schedule };
  }

  addAssignment(
    session: SessionContext,
    branchId: string,
    input: AddShiftAssignmentInput,
  ): { assignment: HrShiftAssignment } {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const { db, schedules, assignments } = this.ensureOrgCollections(orgId);

    const schedule = schedules.find(
      (s) => s.id === input.scheduleId && s.branchId === branchId,
    );
    if (!schedule) throw new NotFoundException('Horario semanal no encontrado.');

    const emp = (db.hrEmploymentsByOrg?.[orgId] ?? []).find(
      (e) => e.id === input.employmentId,
    );
    if (!emp || emp.status === 'baja') {
      throw new ForbiddenException('No se puede asignar turno a un colaborador dado de baja.');
    }
    const person = (db.hrPeopleByOrg?.[orgId] ?? []).find((p) => p.id === emp.personId);

    const { durationMinutes, crossesMidnight } = computeShiftDurationMinutes(
      input.startTime,
      input.endTime,
      input.breakMinutes ?? 0,
    );
    if (durationMinutes <= 0) {
      throw new BadRequestException('Horario de turno inválido.');
    }

    // Bloquear asignación incompatible / traslape incluso entre distintas sucursales de la misma empresa
    const candidate = shiftToIntervalMs(input.date, input.startTime, input.endTime);
    const conflict = assignments.find((other) => {
      if (other.employmentId !== emp.id) return false;
      const otherInt = shiftToIntervalMs(other.date, other.startTime, other.endTime);
      return candidate.startMs < otherInt.endMs && candidate.endMs > otherInt.startMs;
    });
    if (conflict) {
      throw new ConflictException(
        `Conflicto de horario incompatible: ${emp.employeeCode} ya tiene turno asignado el ${conflict.date} (${conflict.startTime}–${conflict.endTime}).`,
      );
    }

    const assignment: HrShiftAssignment = {
      id: `asg-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId,
      scheduleId: schedule.id,
      employmentId: emp.id,
      employeeCode: emp.employeeCode,
      employeeName: person?.fullName ?? emp.employeeCode,
      position: emp.position,
      zone: (input.zone ?? '').trim() || emp.department,
      date: input.date,
      shiftKind: input.shiftKind,
      startTime: input.startTime,
      endTime: input.endTime,
      breakMinutes: Math.max(0, Math.round(Number(input.breakMinutes ?? 0))),
      crossesMidnight,
      durationMinutes,
      notes: input.notes?.trim() || undefined,
    };

    assignments.unshift(assignment);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.schedule.assignment_added',
      targetType: 'hr_shift_assignment',
      targetId: assignment.id,
      reason: `Turno ${assignment.startTime}-${assignment.endTime} (${durationMinutes} min) para ${assignment.employeeCode}`,
    });

    return { assignment };
  }

  publishSchedule(
    session: SessionContext,
    branchId: string,
    scheduleId: string,
  ): { schedule: HrWorkSchedule } {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const { schedules } = this.ensureOrgCollections(orgId);
    const schedule = schedules.find((s) => s.id === scheduleId && s.branchId === branchId);
    if (!schedule) throw new NotFoundException('Horario no encontrado.');

    const now = new Date().toISOString();
    schedule.status = 'publicado';
    schedule.publishedBy = session.user.fullName;
    schedule.publishedAt = now;
    schedule.updatedAt = now;

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.schedule.published',
      targetType: 'hr_work_schedule',
      targetId: schedule.id,
      reason: `Horario ${schedule.label} publicado con autorización.`,
    });
    return { schedule };
  }

  requestSwap(
    session: SessionContext,
    branchId: string,
    input: CreateShiftSwapInput,
  ): { swap: HrShiftSwapRequest } {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const { db, assignments, swaps } = this.ensureOrgCollections(orgId);

    const assignment = assignments.find(
      (a) => a.id === input.assignmentId && a.branchId === branchId,
    );
    if (!assignment) throw new NotFoundException('Turno asignado no encontrado.');

    const targetEmp = (db.hrEmploymentsByOrg?.[orgId] ?? []).find(
      (e) => e.id === input.toEmploymentId && e.status !== 'baja',
    );
    if (!targetEmp) throw new NotFoundException('Colaborador reemplazo no encontrado o dado de baja.');
    const targetPerson = (db.hrPeopleByOrg?.[orgId] ?? []).find(
      (p) => p.id === targetEmp.personId,
    );

    // IMPORTANTE: Un intercambio pendiente NO modifica el calendario publicado
    const swap: HrShiftSwapRequest = {
      id: `swp-${Date.now().toString(36)}`,
      organizationId: orgId,
      branchId,
      scheduleId: assignment.scheduleId,
      assignmentId: assignment.id,
      fromEmploymentId: assignment.employmentId,
      fromEmployeeName: assignment.employeeName,
      toEmploymentId: targetEmp.id,
      toEmployeeName: targetPerson?.fullName ?? targetEmp.employeeCode,
      reason: (input.reason ?? '').trim() || 'Solicitud de intercambio de turno',
      status: 'pendiente',
      decidedBy: null,
      decidedAt: null,
      createdAt: new Date().toISOString(),
    };

    swaps.unshift(swap);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.schedule.swap_requested',
      targetType: 'hr_shift_swap',
      targetId: swap.id,
      reason: `Solicitud pendiente de intercambio en turno ${assignment.id} (sin alterar calendario publicado).`,
    });
    return { swap };
  }

  decideSwap(
    session: SessionContext,
    branchId: string,
    swapId: string,
    decision: 'aprobado' | 'rechazado',
  ): { swap: HrShiftSwapRequest; assignment: HrShiftAssignment } {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const { db, assignments, swaps } = this.ensureOrgCollections(orgId);

    const swap = swaps.find((s) => s.id === swapId && s.branchId === branchId);
    if (!swap) throw new NotFoundException('Solicitud de intercambio no encontrada.');
    const assignment = assignments.find((a) => a.id === swap.assignmentId);
    if (!assignment) throw new NotFoundException('Turno asignado no encontrado.');

    if (decision === 'aprobado') {
      const targetEmp = (db.hrEmploymentsByOrg?.[orgId] ?? []).find(
        (e) => e.id === swap.toEmploymentId,
      );
      if (targetEmp) {
        assignment.employmentId = targetEmp.id;
        assignment.employeeCode = targetEmp.employeeCode;
        assignment.employeeName = swap.toEmployeeName;
      }
    }

    swap.status = decision;
    swap.decidedBy = session.user.fullName;
    swap.decidedAt = new Date().toISOString();

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: `hr.schedule.swap_${decision}`,
      targetType: 'hr_shift_swap',
      targetId: swap.id,
      reason: `Intercambio ${decision} por ${session.user.fullName}.`,
    });
    return { swap, assignment };
  }
}
