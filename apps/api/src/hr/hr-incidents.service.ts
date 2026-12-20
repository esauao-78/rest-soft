import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import type {
  HrAttendancePolicy,
  HrIncidentKind,
  HrIncidentRecord,
  HrIncidentsOverviewResponse,
  HrLeaveRequest,
  HrVacationBalance,
  SessionContext,
} from '@mesa-norte/contracts';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';

export interface CreateIncidentInput {
  employmentId: string;
  kind: HrIncidentKind;
  date: string;
  hoursOrUnits?: number;
  notes?: string;
  attachmentRef?: string | null;
}

export interface CreateLeaveRequestInput {
  employmentId: string;
  startDate: string;
  endDate: string;
  reason?: string;
}

function countInclusiveDays(startDate: string, endDate: string): number {
  const s = Date.parse(`${startDate}T00:00:00.000Z`);
  const e = Date.parse(`${endDate}T00:00:00.000Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 0;
  return Math.floor((e - s) / 86_400_000) + 1;
}

@Injectable()
export class HrIncidentsService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
  ) {}

  private ensureOrgCollections(orgId: string, branchId: string) {
    const db = this.store.getRawDatabase();
    db.hrPoliciesByBranch = db.hrPoliciesByBranch ?? {};
    db.hrIncidentsByOrg = db.hrIncidentsByOrg ?? {};
    db.hrVacationBalancesByOrg = db.hrVacationBalancesByOrg ?? {};
    db.hrLeaveRequestsByOrg = db.hrLeaveRequestsByOrg ?? {};

    if (!db.hrPoliciesByBranch[branchId]) {
      db.hrPoliciesByBranch[branchId] = {
        organizationId: orgId,
        branchId,
        lateToleranceMinutes: 10,
        autoDeductOnAlert: false,
        missedCheckoutOpensReviewOnly: true,
        effectiveFrom: new Date().toISOString().slice(0, 10),
        updatedBy: 'Sistema',
        updatedAt: new Date().toISOString(),
      };
    }

    db.hrIncidentsByOrg[orgId] = db.hrIncidentsByOrg[orgId] ?? [];
    db.hrVacationBalancesByOrg[orgId] = db.hrVacationBalancesByOrg[orgId] ?? [];
    db.hrLeaveRequestsByOrg[orgId] = db.hrLeaveRequestsByOrg[orgId] ?? [];

    return {
      db,
      policy: db.hrPoliciesByBranch[branchId]!,
      incidents: db.hrIncidentsByOrg[orgId]!,
      balances: db.hrVacationBalancesByOrg[orgId]!,
      leaves: db.hrLeaveRequestsByOrg[orgId]!,
    };
  }

  private assertAccess(session: SessionContext, branchId: string): void {
    this.saas.assertModuleEnabled(session.organization.id, branchId, 'rh.incidencias');
    if (session.role !== 'owner' && session.role !== 'manager') {
      throw new ForbiddenException(
        'Solo Dueño o Gerente pueden administrar incidencias y vacaciones.',
      );
    }
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('No tienes acceso a esta sucursal.');
    }
  }

  private ensureVacationBalance(
    orgId: string,
    employmentId: string,
    employeeCode: string,
    employeeName: string,
    balances: HrVacationBalance[],
  ): HrVacationBalance {
    let bal = balances.find((b) => b.employmentId === employmentId);
    if (!bal) {
      bal = {
        employmentId,
        employeeCode,
        employeeName,
        accruedDays: 12, // LFT México mínimo primer año
        usedDays: 0,
        reservedDays: 0,
        availableDays: 12,
        updatedAt: new Date().toISOString(),
      };
      balances.unshift(bal);
    }
    bal.availableDays = Math.max(0, bal.accruedDays - bal.usedDays - bal.reservedDays);
    return bal;
  }

  getOverview(
    session: SessionContext,
    branchId: string,
    requestId = 'req-inc-ov',
  ): HrIncidentsOverviewResponse {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const branch = session.allowedBranches.find((b) => b.id === branchId);
    const { db, policy, incidents, balances, leaves } = this.ensureOrgCollections(
      orgId,
      branchId,
    );

    const employments = (db.hrEmploymentsByOrg?.[orgId] ?? []).filter(
      (e) => e.branchId === branchId || e.assignedBranchIds.includes(branchId),
    );
    const people = db.hrPeopleByOrg?.[orgId] ?? [];

    const branchBalances = employments.map((emp) => {
      const person = people.find((p) => p.id === emp.personId);
      return this.ensureVacationBalance(
        orgId,
        emp.id,
        emp.employeeCode,
        person?.fullName ?? emp.employeeCode,
        balances,
      );
    });

    return {
      requestId,
      branchId,
      branchName: branch?.name ?? branchId,
      policy,
      incidents: incidents.filter((i) => i.branchId === branchId),
      vacationBalances: branchBalances,
      leaveRequests: leaves.filter((l) => l.branchId === branchId),
    };
  }

  /**
   * Detecta salidas olvidadas del día: abre una incidencia `salida_olvidada_revision`
   * y JAMÁS la convierte automáticamente en falta ni aplica descuentos automáticos.
   */
  openMissedCheckoutReview(
    session: SessionContext,
    branchId: string,
    employmentId: string,
    date: string,
  ): { incident: HrIncidentRecord } {
    return this.createIncident(session, branchId, {
      employmentId,
      kind: 'salida_olvidada_revision',
      date,
      hoursOrUnits: 0,
      notes: 'Salida olvidada detectada: abierta para revisión supervisada (NO es falta automática).',
    });
  }

  createIncident(
    session: SessionContext,
    branchId: string,
    input: CreateIncidentInput,
  ): { incident: HrIncidentRecord } {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const { db, incidents } = this.ensureOrgCollections(orgId, branchId);

    const emp = (db.hrEmploymentsByOrg?.[orgId] ?? []).find(
      (e) => e.id === input.employmentId,
    );
    if (!emp) throw new NotFoundException('Expediente no encontrado.');
    const person = (db.hrPeopleByOrg?.[orgId] ?? []).find((p) => p.id === emp.personId);

    const incident: HrIncidentRecord = {
      id: `inc-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId,
      employmentId: emp.id,
      employeeCode: emp.employeeCode,
      employeeName: person?.fullName ?? emp.employeeCode,
      kind: input.kind,
      date: input.date || new Date().toISOString().slice(0, 10),
      hoursOrUnits: Math.max(0, Number(input.hoursOrUnits ?? 0)),
      notes: (input.notes ?? '').trim(),
      attachmentRef: input.attachmentRef ?? null,
      status: 'pendiente',
      requestedByUserId: session.user.id,
      requestedByName: session.user.fullName,
      approvedByUserId: null,
      approvedByName: null,
      decidedAt: null,
      createdAt: new Date().toISOString(),
    };

    incidents.unshift(incident);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.incident.created',
      targetType: 'hr_incident',
      targetId: incident.id,
      reason: `Incidencia ${incident.kind} abierta para ${incident.employeeCode}`,
    });
    return { incident };
  }

  decideIncident(
    session: SessionContext,
    branchId: string,
    incidentId: string,
    decision: 'aprobado' | 'rechazado',
    allowSelfApprovalForOwner = false,
  ): { incident: HrIncidentRecord } {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const { db, incidents } = this.ensureOrgCollections(orgId, branchId);
    const inc = incidents.find((i) => i.id === incidentId && i.branchId === branchId);
    if (!inc) throw new NotFoundException('Incidencia no encontrada.');

    // Impide autoaprobación cuando el solicitante corresponde al propio empleado
    const emp = (db.hrEmploymentsByOrg?.[orgId] ?? []).find(
      (e) => e.id === inc.employmentId,
    );
    const person = emp
      ? (db.hrPeopleByOrg?.[orgId] ?? []).find((p) => p.id === emp.personId)
      : null;
    const isSelfEmployee =
      person?.email?.toLowerCase() === session.user.email.toLowerCase();
    if (isSelfEmployee && !allowSelfApprovalForOwner) {
      throw new ForbiddenException(
        'Autoaprobación bloqueada: un colaborador no puede aprobar su propia incidencia.',
      );
    }

    inc.status = decision;
    inc.approvedByUserId = session.user.id;
    inc.approvedByName = session.user.fullName;
    inc.decidedAt = new Date().toISOString();

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: `hr.incident.${decision}`,
      targetType: 'hr_incident',
      targetId: inc.id,
      reason: `Incidencia ${inc.kind} ${decision} para ${inc.employeeCode}`,
    });
    return { incident: inc };
  }

  requestLeave(
    session: SessionContext,
    branchId: string,
    input: CreateLeaveRequestInput,
  ): { leave: HrLeaveRequest; balance: HrVacationBalance } {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const { db, balances, leaves } = this.ensureOrgCollections(orgId, branchId);

    const emp = (db.hrEmploymentsByOrg?.[orgId] ?? []).find(
      (e) => e.id === input.employmentId && e.status !== 'baja',
    );
    if (!emp) throw new NotFoundException('Expediente activo no encontrado.');
    const person = (db.hrPeopleByOrg?.[orgId] ?? []).find((p) => p.id === emp.personId);

    const daysCount = countInclusiveDays(input.startDate, input.endDate);
    if (daysCount <= 0) {
      throw new BadRequestException('Rango de fechas de vacaciones inválido.');
    }

    // Impedir solicitudes superpuestas (no duplicar consumo de días)
    const overlap = leaves.find((other) => {
      if (other.employmentId !== emp.id) return false;
      if (other.status === 'rechazado' || other.status === 'cancelado') return false;
      return input.startDate <= other.endDate && input.endDate >= other.startDate;
    });
    if (overlap) {
      throw new ConflictException(
        `Ya existe una solicitud de vacaciones superpuesta (${overlap.startDate} a ${overlap.endDate}) para ${emp.employeeCode}.`,
      );
    }

    const bal = this.ensureVacationBalance(
      orgId,
      emp.id,
      emp.employeeCode,
      person?.fullName ?? emp.employeeCode,
      balances,
    );
    if (bal.availableDays < daysCount) {
      throw new ConflictException(
        `Saldo insuficiente: disponibles ${bal.availableDays} día(s), solicitados ${daysCount}.`,
      );
    }

    bal.reservedDays += daysCount;
    bal.availableDays = Math.max(0, bal.accruedDays - bal.usedDays - bal.reservedDays);
    bal.updatedAt = new Date().toISOString();

    const leave: HrLeaveRequest = {
      id: `vac-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId,
      employmentId: emp.id,
      employeeCode: emp.employeeCode,
      employeeName: person?.fullName ?? emp.employeeCode,
      startDate: input.startDate,
      endDate: input.endDate,
      daysCount,
      reason: (input.reason ?? '').trim() || 'Vacaciones',
      status: 'pendiente',
      balanceRestored: false,
      requestedByUserId: session.user.id,
      requestedByName: session.user.fullName,
      approvedByUserId: null,
      approvedByName: null,
      decidedAt: null,
      createdAt: new Date().toISOString(),
    };

    leaves.unshift(leave);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.vacation.requested',
      targetType: 'hr_leave_request',
      targetId: leave.id,
      reason: `Reserva de ${daysCount} día(s) de vacaciones para ${emp.employeeCode}`,
    });

    return { leave, balance: bal };
  }

  decideOrCancelLeave(
    session: SessionContext,
    branchId: string,
    leaveId: string,
    action: 'aprobado' | 'rechazado' | 'cancelado',
  ): { leave: HrLeaveRequest; balance: HrVacationBalance } {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const { balances, leaves } = this.ensureOrgCollections(orgId, branchId);

    const leave = leaves.find((l) => l.id === leaveId && l.branchId === branchId);
    if (!leave) throw new NotFoundException('Solicitud de vacaciones no encontrada.');

    const bal = this.ensureVacationBalance(
      orgId,
      leave.employmentId,
      leave.employeeCode,
      leave.employeeName,
      balances,
    );

    if (action === 'aprobado') {
      if (leave.status === 'pendiente') {
        bal.reservedDays = Math.max(0, bal.reservedDays - leave.daysCount);
        bal.usedDays += leave.daysCount;
      }
      leave.status = 'aprobado';
      leave.approvedByUserId = session.user.id;
      leave.approvedByName = session.user.fullName;
      leave.decidedAt = new Date().toISOString();
    } else {
      // Cancelación o rechazo repone el saldo EXACTAMENTE UNA VEZ (idempotente)
      if (!leave.balanceRestored) {
        if (leave.status === 'pendiente') {
          bal.reservedDays = Math.max(0, bal.reservedDays - leave.daysCount);
        } else if (leave.status === 'aprobado') {
          bal.usedDays = Math.max(0, bal.usedDays - leave.daysCount);
        }
        leave.balanceRestored = true;
      }
      leave.status = action;
      leave.approvedByUserId = session.user.id;
      leave.approvedByName = session.user.fullName;
      leave.decidedAt = new Date().toISOString();
    }

    bal.availableDays = Math.max(0, bal.accruedDays - bal.usedDays - bal.reservedDays);
    bal.updatedAt = new Date().toISOString();

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: `hr.vacation.${action}`,
      targetType: 'hr_leave_request',
      targetId: leave.id,
      reason: `Solicitud de vacaciones ${action} (${leave.daysCount} d) para ${leave.employeeCode}`,
    });

    return { leave, balance: bal };
  }
}
