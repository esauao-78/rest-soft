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
  addMonths,
  calculateMexicanPayrollReceipt,
  createDefaultMxFiscalParameters,
  distributeTipPoolDeterministic,
  type ExpenseRecord,
  type HrLoanAdvanceRecord,
  type HrMxFiscalParameters,
  type HrPayrollCfdiRecord,
  type HrPayrollFrequency,
  type HrPayrollOverviewResponse,
  type HrPayrollPeriod,
  type HrPayrollReceipt,
  type HrPayrollType,
  type HrTipPoolRecord,
  type SessionContext,
} from '@mesa-norte/contracts';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';

export interface CreateTipPoolInput {
  periodLabel: string;
  policyName: string;
  poolTotalCents: number;
  participants: Array<{
    employmentId: string;
    weight: number;
  }>;
}

export interface CreateLoanAdvanceInput {
  employmentId: string;
  kind: 'anticipo' | 'prestamo';
  amountCents: number;
  installmentCents?: number;
  reason: string;
}

export interface CreatePayrollPeriodInput {
  employerId?: string | null;
  payrollType: HrPayrollType;
  frequency: HrPayrollFrequency;
  startDate: string;
  endDate: string;
  bonusesByEmploymentId?: Record<string, number>;
}

@Injectable()
export class HrPayrollService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
  ) {}

  private ensureOrgCollections(orgId: string) {
    const db = this.store.getRawDatabase();
    db.hrFiscalParamsByOrg = db.hrFiscalParamsByOrg ?? {};
    db.hrTipPoolsByOrg = db.hrTipPoolsByOrg ?? {};
    db.hrLoansAdvancesByOrg = db.hrLoansAdvancesByOrg ?? {};
    db.hrPayrollPeriodsByOrg = db.hrPayrollPeriodsByOrg ?? {};
    db.hrPayrollReceiptsByOrg = db.hrPayrollReceiptsByOrg ?? {};
    db.hrPayrollPacByRequestId = db.hrPayrollPacByRequestId ?? {};

    if (!db.hrFiscalParamsByOrg[orgId]) {
      db.hrFiscalParamsByOrg[orgId] = createDefaultMxFiscalParameters(2026);
    }
    db.hrTipPoolsByOrg[orgId] = db.hrTipPoolsByOrg[orgId] ?? [];
    db.hrLoansAdvancesByOrg[orgId] = db.hrLoansAdvancesByOrg[orgId] ?? [];
    db.hrPayrollPeriodsByOrg[orgId] = db.hrPayrollPeriodsByOrg[orgId] ?? [];
    db.hrPayrollReceiptsByOrg[orgId] = db.hrPayrollReceiptsByOrg[orgId] ?? [];

    return {
      db,
      fiscal: db.hrFiscalParamsByOrg[orgId]!,
      tipPools: db.hrTipPoolsByOrg[orgId]!,
      loans: db.hrLoansAdvancesByOrg[orgId]!,
      periods: db.hrPayrollPeriodsByOrg[orgId]!,
      receipts: db.hrPayrollReceiptsByOrg[orgId]!,
      pacByReq: db.hrPayrollPacByRequestId,
    };
  }

  private assertAccess(
    session: SessionContext,
    branchId: string,
    moduleKey: 'rh.prenomina' | 'rh.propinas' | 'rh.nomina_mx',
  ): void {
    this.saas.assertModuleEnabled(session.organization.id, branchId, moduleKey);
    if (
      session.role !== 'owner' &&
      session.role !== 'manager' &&
      session.role !== 'accounting'
    ) {
      throw new ForbiddenException(
        'Solo Dueño, Gerente o Contabilidad pueden operar prenómina, propinas y nómina.',
      );
    }
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('No tienes acceso a esta sucursal.');
    }
  }

  getOverview(
    session: SessionContext,
    branchId: string,
    requestId = 'req-pay-ov',
  ): HrPayrollOverviewResponse {
    this.assertAccess(session, branchId, 'rh.prenomina');
    const orgId = session.organization.id;
    const branch = session.allowedBranches.find((b) => b.id === branchId);
    const { fiscal, tipPools, loans, periods, receipts } =
      this.ensureOrgCollections(orgId);

    return {
      requestId,
      branchId,
      branchName: branch?.name ?? branchId,
      fiscalParameters: fiscal,
      tipPools: tipPools.filter((t) => t.branchId === branchId),
      loansAdvances: loans.filter((l) => l.branchId === branchId),
      periods: periods.filter((p) => p.branchId === branchId),
      receipts: receipts.filter((r) => r.branchId === branchId),
    };
  }

  // ---------- 21A · Propinas deterministas (jamás registra gasto operativo en Finanzas) ----------

  createAndDistributeTipPool(
    session: SessionContext,
    branchId: string,
    input: CreateTipPoolInput,
  ): { tipPool: HrTipPoolRecord } {
    this.assertAccess(session, branchId, 'rh.propinas');
    const orgId = session.organization.id;
    const { db, tipPools } = this.ensureOrgCollections(orgId);

    const employments = db.hrEmploymentsByOrg?.[orgId] ?? [];
    const people = db.hrPeopleByOrg?.[orgId] ?? [];

    const participants = input.participants.map((p) => {
      const emp = employments.find((e) => e.id === p.employmentId);
      const person = emp ? people.find((pr) => pr.id === emp.personId) : null;
      return {
        employmentId: p.employmentId,
        employeeCode: emp?.employeeCode ?? p.employmentId,
        employeeName: person?.fullName ?? emp?.employeeCode ?? 'Colaborador',
        weight: p.weight,
      };
    });

    const shares = distributeTipPoolDeterministic(input.poolTotalCents, participants);
    const assignedTotalCents = shares.reduce((sum, s) => sum + s.assignedCents, 0);

    // Conciliar contra propinas cobradas en POS en esta sucursal
    const posTipsReceivedCents = (db.paymentsByBranch[branchId] ?? [])
      .filter((p) => p.organizationId === orgId)
      .reduce((sum, p) => sum + (p.tipCents ?? 0), 0);

    const tipPool: HrTipPoolRecord = {
      id: `tip-${Date.now().toString(36)}`,
      organizationId: orgId,
      branchId,
      periodLabel: (input.periodLabel ?? '').trim() || new Date().toISOString().slice(0, 10),
      policyName: (input.policyName ?? '').trim() || 'Reparto por porcentaje/puntos',
      posTipsReceivedCents,
      poolTotalCents: Math.round(input.poolTotalCents),
      assignedTotalCents,
      deliveredTotalCents: 0,
      discrepancyCents: Math.round(input.poolTotalCents) - posTipsReceivedCents,
      shares,
      status: 'asignado',
      createdBy: session.user.fullName,
      createdAt: new Date().toISOString(),
    };

    tipPools.unshift(tipPool);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.tips.distributed',
      targetType: 'hr_tip_pool',
      targetId: tipPool.id,
      reason: `Fondo propinas $${(tipPool.poolTotalCents / 100).toFixed(2)} repartido exactamente en ${shares.length} colaborador(es) sin afectar gastos operativos.`,
    });

    return { tipPool };
  }

  markTipPoolDelivered(
    session: SessionContext,
    branchId: string,
    tipPoolId: string,
  ): { tipPool: HrTipPoolRecord } {
    this.assertAccess(session, branchId, 'rh.propinas');
    const orgId = session.organization.id;
    const { tipPools } = this.ensureOrgCollections(orgId);
    const pool = tipPools.find((t) => t.id === tipPoolId && t.branchId === branchId);
    if (!pool) throw new NotFoundException('Fondo de propinas no encontrado.');

    for (const share of pool.shares) {
      share.deliveredCents = share.assignedCents;
    }
    pool.deliveredTotalCents = pool.assignedTotalCents;
    pool.status = 'entregado';

    // IMPORTANTE: Una propina entregada JAMÁS se registra como gasto operativo en Finanzas
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.tips.delivered',
      targetType: 'hr_tip_pool',
      targetId: pool.id,
      reason: `Propinas entregadas ($${(pool.deliveredTotalCents / 100).toFixed(2)}) fuera de gastos operativos.`,
    });
    return { tipPool: pool };
  }

  // ---------- 21A · Anticipos y préstamos con control anti-doble descuento ----------

  createLoanAdvance(
    session: SessionContext,
    branchId: string,
    input: CreateLoanAdvanceInput,
  ): { loan: HrLoanAdvanceRecord } {
    this.assertAccess(session, branchId, 'rh.prenomina');
    const orgId = session.organization.id;
    const { db, loans } = this.ensureOrgCollections(orgId);

    const emp = (db.hrEmploymentsByOrg?.[orgId] ?? []).find(
      (e) => e.id === input.employmentId && e.status !== 'baja',
    );
    if (!emp) throw new NotFoundException('Expediente activo no encontrado.');
    const person = (db.hrPeopleByOrg?.[orgId] ?? []).find((p) => p.id === emp.personId);

    const amountCents = Math.max(100, Math.round(Number(input.amountCents) || 0));
    const installmentCents =
      input.installmentCents && input.installmentCents > 0
        ? Math.min(amountCents, Math.round(input.installmentCents))
        : amountCents;

    const loan: HrLoanAdvanceRecord = {
      id: `ln-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId,
      employmentId: emp.id,
      employeeCode: emp.employeeCode,
      employeeName: person?.fullName ?? emp.employeeCode,
      kind: input.kind,
      originalAmountCents: amountCents,
      installmentCents,
      remainingBalanceCents: amountCents,
      appliedPeriodIds: [],
      authorizedBy: session.user.fullName,
      reason: (input.reason ?? '').trim() || 'Anticipo autorizado',
      createdAt: new Date().toISOString(),
    };

    loans.unshift(loan);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.loan_advance.created',
      targetType: 'hr_loan_advance',
      targetId: loan.id,
      reason: `${loan.kind} autorizado por $${(amountCents / 100).toFixed(2)} para ${emp.employeeCode}`,
    });
    return { loan };
  }

  // ---------- 21A + 21B · Crear / Calcular / Recalcular Periodo de Nómina MX ----------

  createAndCalculatePeriod(
    session: SessionContext,
    branchId: string,
    input: CreatePayrollPeriodInput,
  ): { period: HrPayrollPeriod; receipts: HrPayrollReceipt[] } {
    this.assertAccess(session, branchId, 'rh.prenomina');
    const orgId = session.organization.id;
    const { db, fiscal, periods } = this.ensureOrgCollections(orgId);

    // Bloquear cálculo si faltan parámetros fiscales vigentes para la fecha del periodo
    if (
      !fiscal ||
      input.endDate < fiscal.effectiveFrom ||
      input.endDate > fiscal.effectiveUntil
    ) {
      throw new BadRequestException(
        `No existen parámetros fiscales mexicanos vigentes para ${input.endDate} (vigencia actual: ${fiscal?.effectiveFrom} a ${fiscal?.effectiveUntil}).`,
      );
    }

    const employer = (db.hrEmployersByOrg?.[orgId] ?? []).find(
      (er) => er.id === input.employerId,
    );
    const now = new Date().toISOString();
    const period: HrPayrollPeriod = {
      id: `prp-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId,
      employerId: employer?.id ?? null,
      employerName: employer?.legalName ?? session.organization.name,
      payrollType: input.payrollType,
      frequency: input.frequency,
      startDate: input.startDate,
      endDate: input.endDate,
      status: 'borrador',
      version: 0,
      totalNetPayCents: 0,
      totalWithholdingsCents: 0,
      totalEmployerBurdenCents: 0,
      totalPayrollCostCents: 0,
      reconciledToFinance: false,
      financeExpenseId: null,
      authorizedBy: null,
      authorizedAt: null,
      createdBy: session.user.fullName,
      createdAt: now,
      updatedAt: now,
    };

    periods.unshift(period);
    return this.recalculatePeriod(
      session,
      branchId,
      period.id,
      input.bonusesByEmploymentId,
    );
  }

  recalculatePeriod(
    session: SessionContext,
    branchId: string,
    periodId: string,
    bonusesByEmploymentId?: Record<string, number>,
  ): { period: HrPayrollPeriod; receipts: HrPayrollReceipt[] } {
    this.assertAccess(session, branchId, 'rh.prenomina');
    const orgId = session.organization.id;
    const { db, fiscal, loans, periods, receipts } = this.ensureOrgCollections(orgId);

    const period = periods.find((p) => p.id === periodId && p.branchId === branchId);
    if (!period) throw new NotFoundException('Periodo de nómina no encontrado.');
    if (
      period.status === 'timbrado' ||
      period.status === 'pagado' ||
      period.status === 'conciliado'
    ) {
      throw new ConflictException(
        'No se puede recalcular un periodo ya timbrado, pagado o conciliado.',
      );
    }

    const periodDays =
      period.frequency === 'semanal' ? 7 : period.frequency === 'quincenal' ? 15 : 30;

    const employments = (db.hrEmploymentsByOrg?.[orgId] ?? []).filter(
      (e) =>
        e.status !== 'baja' &&
        (e.branchId === branchId || e.assignedBranchIds.includes(branchId)) &&
        (!period.employerId || e.employerId === period.employerId),
    );
    const people = db.hrPeopleByOrg?.[orgId] ?? [];
    const employer = (db.hrEmployersByOrg?.[orgId] ?? []).find(
      (er) => er.id === period.employerId,
    );
    const approvedIncidents = (db.hrIncidentsByOrg?.[orgId] ?? []).filter(
      (i) =>
        i.branchId === branchId &&
        i.status === 'aprobado' &&
        i.date >= period.startDate &&
        i.date <= period.endDate,
    );

    const periodReceipts: HrPayrollReceipt[] = [];
    let totalNet = 0;
    let totalWithholdings = 0;
    let totalEmployerBurden = 0;
    let totalPayrollCost = 0;

    for (const emp of employments) {
      const person = people.find((p) => p.id === emp.personId);
      const empIncidents = approvedIncidents.filter((i) => i.employmentId === emp.id);
      const unpaidAbsenceDays = empIncidents
        .filter((i) => i.kind === 'falta_confirmada' || i.kind === 'permiso_sin_goce')
        .reduce((sum, i) => sum + Math.max(1, i.hoursOrUnits || 1), 0);
      const overtimeHours = empIncidents
        .filter((i) => i.kind === 'horas_extra')
        .reduce((sum, i) => sum + i.hoursOrUnits, 0);

      const workedDays = Math.max(0, periodDays - unpaidAbsenceDays);
      const sbcDailyCents = Math.round(emp.dailySalaryCents * 1.0493);

      // Aplicar anticipos/préstamos de forma IDEMPOTENTE por periodo:
      // Si el anticipo ya se aplicó en este period.id, se conserva su descuento previo pero NO se vuelve a restar del saldo!
      const existingReceipt = receipts.find(
        (r) => r.periodId === period.id && r.employmentId === emp.id,
      );
      let advancesCents = existingReceipt?.advancesDeductedCents ?? 0;

      for (const ln of loans) {
        if (ln.employmentId !== emp.id || ln.remainingBalanceCents <= 0) continue;
        if (ln.appliedPeriodIds.includes(period.id)) continue; // YA aplicado en este periodo -> NO duplicar!
        const deduction = Math.min(ln.installmentCents, ln.remainingBalanceCents);
        ln.remainingBalanceCents -= deduction;
        ln.appliedPeriodIds.push(period.id);
        advancesCents += deduction;
      }

      const calc = calculateMexicanPayrollReceipt({
        workedDays,
        periodDays,
        dailySalaryCents: emp.dailySalaryCents,
        sbcDailyCents,
        bonusCents: bonusesByEmploymentId?.[emp.id] ?? 0,
        overtimeHours,
        advancesCents,
        isnRatePercent: employer?.isnRatePercent ?? fiscal.defaultIsnStatePercent,
        fiscal,
      });

      const receipt: HrPayrollReceipt = {
        id:
          existingReceipt?.id ??
          `rcp-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
        organizationId: orgId,
        branchId,
        periodId: period.id,
        employmentId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: person?.fullName ?? emp.employeeCode,
        workedDays,
        dailySalaryCents: emp.dailySalaryCents,
        sbcDailyCents,
        ...calc,
        fiscalParamsVersion: fiscal.version,
        activeCfdiUuid: existingReceipt?.activeCfdiUuid ?? null,
        cfdiHistory: existingReceipt?.cfdiHistory ?? [],
      };

      const rIdx = receipts.findIndex((r) => r.id === receipt.id);
      if (rIdx !== -1) receipts[rIdx] = receipt;
      else receipts.unshift(receipt);

      periodReceipts.push(receipt);
      totalNet += receipt.netPayCents;
      totalWithholdings += receipt.isrWithheldCents + receipt.imssEmployeeCents;
      totalEmployerBurden +=
        receipt.employerImssCents +
        receipt.employerInfonavitCents +
        receipt.employerIsnCents;
      totalPayrollCost += receipt.totalEmployerCostCents;
    }

    period.version += 1;
    period.status = 'calculado';
    period.totalNetPayCents = totalNet;
    period.totalWithholdingsCents = totalWithholdings;
    period.totalEmployerBurdenCents = totalEmployerBurden;
    period.totalPayrollCostCents = totalPayrollCost;
    period.updatedAt = new Date().toISOString();

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.payroll.calculated',
      targetType: 'hr_payroll_period',
      targetId: period.id,
      reason: `Nómina ${period.id} v${period.version} calculada (${periodReceipts.length} recibos · Neto $${(totalNet / 100).toFixed(2)}).`,
    });

    return { period, receipts: periodReceipts };
  }

  // ---------- 21C · Autorización, Timbrado CFDI 1.2 Sandbox (con consulta ante timeout), Sustitución y Conciliación ----------

  authorizePeriod(
    session: SessionContext,
    branchId: string,
    periodId: string,
  ): { period: HrPayrollPeriod } {
    this.assertAccess(session, branchId, 'rh.nomina_mx');
    const orgId = session.organization.id;
    const { periods } = this.ensureOrgCollections(orgId);
    const period = periods.find((p) => p.id === periodId && p.branchId === branchId);
    if (!period) throw new NotFoundException('Periodo no encontrado.');

    period.status = 'autorizado';
    period.authorizedBy = session.user.fullName;
    period.authorizedAt = new Date().toISOString();
    period.updatedAt = period.authorizedAt;

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.payroll.authorized',
      targetType: 'hr_payroll_period',
      targetId: period.id,
      reason: `Periodo ${period.id} autorizado para timbrado CFDI 1.2 sandbox.`,
    });
    return { period };
  }

  stampReceiptSandbox(
    session: SessionContext,
    branchId: string,
    receiptId: string,
    options?: { pacRequestId?: string; simulateTimeoutFirst?: boolean },
  ): { cfdi: HrPayrollCfdiRecord; queriedExistingOnTimeout: boolean } {
    this.assertAccess(session, branchId, 'rh.nomina_mx');
    const orgId = session.organization.id;
    const { periods, receipts, pacByReq } = this.ensureOrgCollections(orgId);

    const receipt = receipts.find((r) => r.id === receiptId && r.branchId === branchId);
    if (!receipt) throw new NotFoundException('Recibo de nómina no encontrado.');
    const period = periods.find((p) => p.id === receipt.periodId);
    if (!period || (period.status !== 'autorizado' && period.status !== 'timbrado')) {
      throw new ConflictException(
        'El periodo debe estar autorizado antes de timbrar CFDI de nómina 1.2.',
      );
    }

    const reqId =
      options?.pacRequestId?.trim() || `pac-nom-${receipt.id}-v${receipt.cfdiHistory.length + 1}`;

    // Consulta previa ante timeout: si el PAC ya había emitido ese pacRequestId, recuperar el UUID existente sin duplicar!
    const existingPac = pacByReq[reqId];
    if (existingPac) {
      const existingCfdi = receipt.cfdiHistory.find((c) => c.uuid === existingPac.uuid);
      if (existingCfdi) {
        return { cfdi: existingCfdi, queriedExistingOnTimeout: true };
      }
    }

    const uuid = crypto.randomUUID().toUpperCase();
    const now = new Date().toISOString();
    const xmlPreview = `<cfdi:Comprobante Version="4.0" TipoDeComprobante="N" Total="${(
      receipt.netPayCents / 100
    ).toFixed(2)}"><nomina12:Nomina Version="1.2" TipoNomina="${
      period.payrollType === 'ordinaria' ? 'O' : 'E'
    }" FechaPago="${period.endDate}" /><tfd:TimbreFiscalDigital UUID="${uuid}" Mode="SANDBOX" /></cfdi:Comprobante>`;

    const cfdi: HrPayrollCfdiRecord = {
      id: `cfdi-nom-${Date.now().toString(36)}`,
      receiptId: receipt.id,
      uuid,
      status: 'vigente',
      pacProvider: 'sw_sapien_sandbox',
      pacRequestId: reqId,
      substitutedByUuid: null,
      xmlPreview,
      stampedAt: now,
      canceledAt: null,
    };

    pacByReq[reqId] = { uuid, stampedAt: now };
    receipt.cfdiHistory.unshift(cfdi);
    receipt.activeCfdiUuid = uuid;
    period.status = 'timbrado';
    period.updatedAt = now;

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.payroll.cfdi_stamped_sandbox',
      targetType: 'hr_payroll_receipt',
      targetId: receipt.id,
      reason: `CFDI Nómina 1.2 sandbox emitido (${uuid})`,
    });

    if (options?.simulateTimeoutFirst) {
      throw new ConflictException({
        code: 'PAC_TIMEOUT_CHECK_STATUS',
        message:
          'Timeout simulado en respuesta del PAC. Reintenta con el mismo pacRequestId para consultar el UUID ya emitido sin duplicar.',
      });
    }

    return { cfdi, queriedExistingOnTimeout: false };
  }

  substituteReceiptCfdi(
    session: SessionContext,
    branchId: string,
    receiptId: string,
    reason: string,
  ): { previousUuid: string; newCfdi: HrPayrollCfdiRecord; activeCount: number } {
    this.assertAccess(session, branchId, 'rh.nomina_mx');
    const orgId = session.organization.id;
    const { receipts } = this.ensureOrgCollections(orgId);
    const receipt = receipts.find((r) => r.id === receiptId && r.branchId === branchId);
    if (!receipt || !receipt.activeCfdiUuid) {
      throw new NotFoundException('No hay un CFDI vigente para sustituir en este recibo.');
    }

    const prevUuid = receipt.activeCfdiUuid;
    const prevRecord = receipt.cfdiHistory.find((c) => c.uuid === prevUuid);
    const { cfdi: newCfdi } = this.stampReceiptSandbox(session, branchId, receiptId, {
      pacRequestId: `pac-sub-${receipt.id}-${Date.now().toString(36)}`,
    });

    if (prevRecord) {
      prevRecord.status = 'sustituido';
      prevRecord.substitutedByUuid = newCfdi.uuid;
      prevRecord.canceledAt = new Date().toISOString();
    }

    const activeCount = receipt.cfdiHistory.filter((c) => c.status === 'vigente').length;
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.payroll.cfdi_substituted',
      targetType: 'hr_payroll_receipt',
      targetId: receipt.id,
      reason: `Sustitución CFDI ${prevUuid} -> ${newCfdi.uuid} (${reason})`,
    });

    return { previousUuid: prevUuid, newCfdi, activeCount };
  }

  /**
   * Concilia la póliza agregada de nómina con Finanzas UNA SOLA VEZ (sin duplicar costo ni exponer expedientes).
   * Genera además vista previa de dispersión bancaria y resumen SUA.
   */
  reconcilePeriodToFinance(
    session: SessionContext,
    branchId: string,
    periodId: string,
  ): {
    period: HrPayrollPeriod;
    alreadyReconciled: boolean;
    dispersionCsv: string;
    suaSummaryText: string;
  } {
    this.assertAccess(session, branchId, 'rh.nomina_mx');
    const orgId = session.organization.id;
    const { db, periods, receipts } = this.ensureOrgCollections(orgId);
    const period = periods.find((p) => p.id === periodId && p.branchId === branchId);
    if (!period) throw new NotFoundException('Periodo no encontrado.');

    const periodReceipts = receipts.filter((r) => r.periodId === period.id);
    const dispersionCsv = [
      'Codigo,Empleado,NetoMXN,UUID_CFDI',
      ...periodReceipts.map(
        (r) =>
          `${r.employeeCode},"${r.employeeName}",${(r.netPayCents / 100).toFixed(2)},${
            r.activeCfdiUuid ?? 'PENDIENTE'
          }`,
      ),
    ].join('\n');

    const suaSummaryText = `SUA_RESUMEN|${period.employerName}|${period.startDate}..${period.endDate}|IMSS_INFONAVIT_ISN=${(
      period.totalEmployerBurdenCents / 100
    ).toFixed(2)}|RETENCIONES=${(period.totalWithholdingsCents / 100).toFixed(2)}`;

    if (period.reconciledToFinance) {
      return {
        period,
        alreadyReconciled: true,
        dispersionCsv,
        suaSummaryText,
      };
    }

    const now = new Date().toISOString();
    const expenseId = `exp-nom-${period.id}`;
    const label = `${period.startDate} a ${period.endDate}`;
    const obligationsCents = period.totalWithholdingsCents + period.totalEmployerBurdenCents;
    const advancesCents = period.totalPayrollCostCents - period.totalNetPayCents - obligationsCents;
    const parts = [
      {
        id: expenseId,
        payrollPart: 'neto',
        categoryId: 'expcat-sueldos',
        description: `Nómina ${label} · pago a empleados`,
        amountCents: period.totalNetPayCents,
        dueDate: period.endDate,
      },
      {
        id: `${expenseId}-imp`,
        payrollPart: 'impuestos',
        categoryId: 'expcat-imss',
        description: `Nómina ${label} · ISR, IMSS, Infonavit e impuesto estatal`,
        amountCents: obligationsCents,
        // Se enteran a más tardar el 17 del mes siguiente
        dueDate: `${addMonths(period.endDate.slice(0, 7), 1)}-17`,
      },
      {
        // Ya se entregaron antes: no se vuelven a pagar
        id: `${expenseId}-ant`,
        payrollPart: 'anticipos',
        categoryId: 'expcat-sueldos',
        description: `Nómina ${label} · anticipos descontados`,
        amountCents: advancesCents,
        dueDate: period.endDate,
      },
    ] as const;
    const created = parts
      .filter((part) => part.amountCents > 0)
      .map(
        (part): ExpenseRecord => ({
          ...part,
          organizationId: orgId,
          branchId,
          category: 'nomina',
          expenseDate: period.endDate,
          status: part.payrollPart === 'anticipos' ? 'pagado' : 'pendiente',
          isRecurring: false,
          recurrencePeriod: null,
          isOperating: true,
          privateReceiptRef: `poliza:${period.id}`,
          bankAccountId: null,
          createdBy: session.user.fullName,
          createdAt: now,
        }),
      );
    db.expensesByBranch[branchId] = [...created, ...(db.expensesByBranch[branchId] ?? [])];

    period.reconciledToFinance = true;
    period.financeExpenseId = expenseId;
    period.status = 'conciliado';
    period.updatedAt = now;

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.payroll.reconciled_finance',
      targetType: 'hr_payroll_period',
      targetId: period.id,
      reason: `Póliza agregada registrada una sola vez en Finanzas ($${(
        period.totalPayrollCostCents / 100
      ).toFixed(2)}).`,
    });

    return {
      period,
      alreadyReconciled: false,
      dispersionCsv,
      suaSummaryText,
    };
  }
}
