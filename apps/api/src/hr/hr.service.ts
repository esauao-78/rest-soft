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
  formatMxn,
  type HrContractType,
  type HrDashboardKpis,
  type HrDocumentKind,
  type HrEmployeeDocument,
  type HrEmployeeView,
  type HrEmployer,
  type HrEmployment,
  type HrOverviewResponse,
  type HrPerson,
  type HrSalaryHistoryEntry,
  type SessionContext,
} from '@mesa-norte/contracts';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';

export interface CreateHrEmployerInput {
  legalName: string;
  rfc: string;
  imssRegistryNumber?: string;
  stateCode?: string;
  isnRatePercent?: number;
}

export interface CreateHrEmployeeInput {
  employeeCode: string;
  fullName: string;
  email?: string;
  phone?: string;
  photoUrl?: string;
  birthDate?: string;
  emergencyContactName?: string;
  emergencyContactRelationship?: string;
  emergencyContactPhone?: string;
  membershipId?: string | null;
  employerId?: string | null;
  department?: string;
  position?: string;
  contractType?: HrContractType;
  hireDate?: string;
  dailySalaryCents: number;
  payFrequency?: 'semanal' | 'quincenal' | 'mensual';
  curp?: string;
  rfc?: string;
  nss?: string;
  bankName?: string;
  bankClabe?: string;
  retentionDays?: number;
}

export interface UpdateHrEmployeeInput {
  fullName?: string;
  email?: string;
  phone?: string;
  photoUrl?: string;
  emergencyContactName?: string;
  emergencyContactRelationship?: string;
  emergencyContactPhone?: string;
  employerId?: string | null;
  department?: string;
  position?: string;
  contractType?: HrContractType;
  assignedBranchIds?: string[];
  curp?: string;
  rfc?: string;
  nss?: string;
  bankName?: string;
  bankClabe?: string;
  retentionDays?: number;
}

export interface AddSalaryChangeInput {
  dailySalaryCents: number;
  sbcDailyCents?: number;
  payFrequency?: 'semanal' | 'quincenal' | 'mensual';
  effectiveDate?: string;
  reason: string;
}

export interface TerminateOrRehireInput {
  action: 'baja' | 'reingreso';
  effectiveDate?: string;
  reason: string;
  newDailySalaryCents?: number;
}

export interface UploadHrDocumentInput {
  kind: HrDocumentKind;
  title: string;
  fileName: string;
  mimeType?: string;
  externalUrl?: string | null;
  fileDataUrl?: string | null;
  fileSizeBytes?: number | null;
  expiresAt?: string | null;
}

const HR_ENCRYPTION_KEY = crypto
  .createHash('sha256')
  .update(process.env.HR_DATA_ENCRYPTION_KEY || 'restia-hr-pii-aes256-key-v2')
  .digest();

const HR_DOC_TOKEN_KEY =
  process.env.HR_DOC_TOKEN_SECRET || 'restia-hr-doc-temp-link-v2';

function maskSensitive(value: string, visibleStart = 3, visibleEnd = 3): string {
  const clean = value.trim();
  if (!clean) return '';
  if (clean.length <= visibleStart + visibleEnd) return '****';
  return `${clean.slice(0, visibleStart)}****${clean.slice(-visibleEnd)}`;
}

@Injectable()
export class HrService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
  ) {}

  private encryptPii(plain: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', HR_ENCRYPTION_KEY, iv);
    const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
  }

  private assertHrAccess(session: SessionContext, branchId: string): void {
    // 1. Validar módulo habilitado en servidor (plan / complemento / excepción)
    this.saas.assertModuleEnabled(session.organization.id, branchId, 'rh.base');

    // 2. Validar rol autorizado (solo dueño o gerente pueden gestionar expedientes RH)
    if (session.role !== 'owner' && session.role !== 'manager') {
      throw new ForbiddenException({
        code: 'HR_ROLE_FORBIDDEN',
        message: 'Solo Dueño o Gerente pueden consultar y administrar expedientes de RH.',
      });
    }

    // 3. Validar alcance de sucursal (un gerente nunca ve expedientes fuera de su sucursal)
    const allowed = session.allowedBranches.some((b) => b.id === branchId);
    if (!allowed) {
      throw new ForbiddenException({
        code: 'BRANCH_SCOPE_DENIED',
        message: 'No tienes acceso a los expedientes de esta sucursal.',
      });
    }
  }

  private ensureOrgCollections(organizationId: string) {
    const db = this.store.getRawDatabase();
    db.hrEmployersByOrg = db.hrEmployersByOrg ?? {};
    db.hrPeopleByOrg = db.hrPeopleByOrg ?? {};
    db.hrEmploymentsByOrg = db.hrEmploymentsByOrg ?? {};
    db.hrSalaryHistoryByOrg = db.hrSalaryHistoryByOrg ?? {};
    db.hrDocumentsByOrg = db.hrDocumentsByOrg ?? {};
    db.hrDocumentAccessLogsByOrg = db.hrDocumentAccessLogsByOrg ?? {};
    db.encryptedHrSecrets = db.encryptedHrSecrets ?? {};

    db.hrEmployersByOrg[organizationId] = db.hrEmployersByOrg[organizationId] ?? [];
    db.hrPeopleByOrg[organizationId] = db.hrPeopleByOrg[organizationId] ?? [];
    db.hrEmploymentsByOrg[organizationId] = db.hrEmploymentsByOrg[organizationId] ?? [];
    db.hrSalaryHistoryByOrg[organizationId] = db.hrSalaryHistoryByOrg[organizationId] ?? [];
    db.hrDocumentsByOrg[organizationId] = db.hrDocumentsByOrg[organizationId] ?? [];
    db.hrDocumentAccessLogsByOrg[organizationId] =
      db.hrDocumentAccessLogsByOrg[organizationId] ?? [];

    return {
      db,
      employers: db.hrEmployersByOrg[organizationId]!,
      people: db.hrPeopleByOrg[organizationId]!,
      employments: db.hrEmploymentsByOrg[organizationId]!,
      salaryHistory: db.hrSalaryHistoryByOrg[organizationId]!,
      documents: db.hrDocumentsByOrg[organizationId]!,
      accessLogs: db.hrDocumentAccessLogsByOrg[organizationId]!,
      secrets: db.encryptedHrSecrets,
    };
  }

  getOverview(session: SessionContext, branchId: string, requestId = 'req-hr'): HrOverviewResponse {
    this.assertHrAccess(session, branchId);
    const orgId = session.organization.id;
    const branch = session.allowedBranches.find((b) => b.id === branchId);
    const branchName = branch?.name ?? branchId;

    const { db, employers, people, employments, salaryHistory, documents, accessLogs } =
      this.ensureOrgCollections(orgId);

    const branchEmployments = employments.filter(
      (e) => e.branchId === branchId || e.assignedBranchIds.includes(branchId),
    );

    const employees: HrEmployeeView[] = branchEmployments
      .map((emp) => {
        const person = people.find((p) => p.id === emp.personId);
        if (!person) return null;
        const employer = employers.find((er) => er.id === emp.employerId) ?? null;
        const empBranch = db.branches.find((b) => b.id === emp.branchId);
        return {
          employment: emp,
          person,
          employerName: employer?.legalName ?? null,
          branchName: empBranch?.name ?? branchName,
          salaryHistory: salaryHistory
            .filter((s) => s.employmentId === emp.id)
            .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate)),
          documents: documents
            .filter((d) => d.employmentId === emp.id)
            .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)),
        };
      })
      .filter((x): x is HrEmployeeView => x !== null);

    // Miembros Clerk existentes en esta sucursal aún no vinculados a un expediente RH
    const linkedMembershipIds = new Set(
      people.map((p) => p.membershipId).filter((id): id is string => Boolean(id)),
    );
    const unlinkedMembers = db.memberships
      .filter(
        (m) =>
          m.organizationId === orgId &&
          m.status === 'active' &&
          m.branchIds.includes(branchId) &&
          !linkedMembershipIds.has(m.membershipId),
      )
      .map((m) => ({
        membershipId: m.membershipId,
        fullName: m.fullName,
        email: m.email,
        role: m.role,
        branchIds: m.branchIds,
      }));

    // Documentos próximos a vencer (<= 30 días) o vencidos
    const nowMs = Date.now();
    const limitMs = nowMs + 30 * 24 * 60 * 60 * 1000;
    const expiringDocuments = documents
      .filter((d) => {
        if (d.branchId !== branchId || !d.expiresAt) return false;
        const t = Date.parse(d.expiresAt);
        return Number.isFinite(t) && t <= limitMs;
      })
      .map((d) => {
        const emp = branchEmployments.find((e) => e.id === d.employmentId);
        const per = emp ? people.find((p) => p.id === emp.personId) : null;
        return {
          ...d,
          employeeName: per?.fullName ?? 'Colaborador',
          employeeCode: emp?.employeeCode ?? '—',
        };
      })
      .sort((a, b) => (a.expiresAt ?? '').localeCompare(b.expiresAt ?? ''));

    // Cálculo de KPIs con fórmulas explícitas y alcance de sucursal
    const activeEmps = employees.filter((e) => e.employment.status !== 'baja');
    const terminatedEmps = employees.filter((e) => e.employment.status === 'baja');
    const incompleteRecordsCount = activeEmps.filter(
      (e) => !e.person.hasCurp || !e.person.hasRfc || !e.person.hasNss || !e.employment.employerId,
    ).length;

    const totalEver = Math.max(1, activeEmps.length + terminatedEmps.length);
    const turnoverRatePercent = Number(((terminatedEmps.length / totalEver) * 100).toFixed(1));
    const estimatedMonthlyLaborCostCents = activeEmps.reduce(
      (sum, e) => sum + e.employment.monthlySalaryCents,
      0,
    );

    // Ventas netas reales POS del periodo actual en esta sucursal / horas estimadas trabajadas
    const payments = (db.paymentsByBranch[branchId] ?? []).filter(
      (p) => p.organizationId === orgId,
    );
    const totalSalesCents = payments.reduce((sum, p) => sum + p.amountAppliedCents, 0);
    // Estimación base de horas (8h/día * 26 días/mes por empleado activo) hasta activar Fase 18 Reloj Checador
    const estimatedWorkedHours = activeEmps.length * 8 * 26;
    const salesPerWorkedHourCents =
      estimatedWorkedHours > 0 ? Math.round(totalSalesCents / estimatedWorkedHours) : 0;

    const periodLabel = new Date().toISOString().slice(0, 7);
    const kpis: HrDashboardKpis = {
      activeStaffCount: activeEmps.length,
      presentTodayCount: 0,
      lateTodayCount: 0,
      incompleteRecordsCount,
      activeVacationsCount: 0,
      turnoverRatePercent,
      estimatedMonthlyLaborCostCents,
      salesPerWorkedHourCents,
      periodLabel,
      branchScopeLabel: branchName,
      metrics: [
        {
          key: 'active_staff',
          label: 'Personal activo',
          valueDisplay: String(activeEmps.length),
          formula: 'Conteo de relaciones laborales con estado activo o reingreso en la sucursal.',
          periodLabel,
          coverageNote: `${employees.length} expediente(s) totales`,
        },
        {
          key: 'present_today',
          label: 'Presentes / Retardos',
          valueDisplay: '0 / 0',
          formula: 'Checadas de entrada activas vs tolerancia del turno laboral.',
          periodLabel: 'Hoy',
          coverageNote: 'Se alimenta en tiempo real al activar Fase 18 (Reloj Checador).',
        },
        {
          key: 'incomplete_records',
          label: 'Expedientes incompletos',
          valueDisplay: String(incompleteRecordsCount),
          formula: 'Activos sin CURP, RFC, NSS o Patrón asignado.',
          periodLabel,
          coverageNote: `${branchName}`,
        },
        {
          key: 'turnover',
          label: 'Rotación histórica',
          valueDisplay: `${turnoverRatePercent}%`,
          formula: 'Bajas / (Activos + Bajas) × 100.',
          periodLabel,
          coverageNote: `${terminatedEmps.length} baja(s) registradas`,
        },
        {
          key: 'labor_cost',
          label: 'Costo laboral base/mes',
          valueDisplay: formatMxn(estimatedMonthlyLaborCostCents),
          formula: 'Suma de salarios mensuales vigentes (sin cargas patronales de Fase 21B).',
          periodLabel,
          coverageNote: 'Solo importe agregado autorizado',
        },
        {
          key: 'sales_per_hour',
          label: 'Ventas / hora trabajada',
          valueDisplay: formatMxn(salesPerWorkedHourCents),
          formula: 'Ventas cobradas POS de la sucursal / horas estimadas del periodo.',
          periodLabel,
          coverageNote:
            estimatedWorkedHours > 0
              ? `Base: ${estimatedWorkedHours} h estimadas`
              : 'Registra personal activo para calcular',
        },
      ],
    };

    return {
      requestId,
      branchId,
      branchName,
      kpis,
      employers,
      employees,
      unlinkedMembers,
      expiringDocuments,
      recentDocumentAccess: accessLogs
        .filter((l) => l.branchId === branchId)
        .slice(0, 20),
    };
  }

  createEmployer(
    session: SessionContext,
    branchId: string,
    input: CreateHrEmployerInput,
  ): { employer: HrEmployer } {
    this.assertHrAccess(session, branchId);
    const orgId = session.organization.id;
    const { employers } = this.ensureOrgCollections(orgId);

    const legalName = (input.legalName ?? '').trim();
    const rfc = (input.rfc ?? '').trim().toUpperCase();
    if (legalName.length < 3 || rfc.length < 12) {
      throw new BadRequestException(
        'Captura la razón social (mínimo 3 caracteres) y un RFC válido (12-13 caracteres).',
      );
    }
    if (employers.some((e) => e.rfc === rfc)) {
      throw new ConflictException(`Ya existe un patrón con RFC ${rfc} en esta empresa.`);
    }

    const now = new Date().toISOString();
    const employer: HrEmployer = {
      id: `emp-pat-${Date.now().toString(36)}`,
      organizationId: orgId,
      legalName,
      rfc,
      imssRegistryNumber: (input.imssRegistryNumber ?? '').trim().toUpperCase(),
      stateCode: (input.stateCode ?? 'SIN').trim().toUpperCase(),
      isnRatePercent: Number.isFinite(Number(input.isnRatePercent))
        ? Number(input.isnRatePercent)
        : 3.0,
      active: true,
      createdAt: now,
      updatedAt: now,
    };

    employers.unshift(employer);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.employer.created',
      targetType: 'hr_employer',
      targetId: employer.id,
      reason: `Alta de patrón laboral ${employer.id} (${employer.stateCode})`,
    });

    return { employer };
  }

  createEmployee(
    session: SessionContext,
    branchId: string,
    input: CreateHrEmployeeInput,
  ): { employee: HrEmployeeView } {
    this.assertHrAccess(session, branchId);
    const orgId = session.organization.id;
    const { db, employers, people, employments, salaryHistory, secrets } =
      this.ensureOrgCollections(orgId);

    const employeeCode = (input.employeeCode ?? '').trim().toUpperCase();
    const fullName = (input.fullName ?? '').trim();
    if (!employeeCode || employeeCode.length < 2) {
      throw new BadRequestException('Captura un código de empleado válido (ej. EMP-001).');
    }
    if (fullName.length < 2) {
      throw new BadRequestException('Captura el nombre completo del colaborador.');
    }

    // Código único por empresa (otra empresa sí puede usar el mismo código)
    if (
      employments.some(
        (e) => e.employeeCode.toUpperCase() === employeeCode,
      )
    ) {
      throw new ConflictException(
        `El código de empleado ${employeeCode} ya existe en tu empresa.`,
      );
    }

    const now = new Date().toISOString();
    const dailySalaryCents = Math.max(0, Math.round(Number(input.dailySalaryCents) || 0));
    const monthlySalaryCents = dailySalaryCents * 30;
    const payFrequency = input.payFrequency ?? 'quincenal';

    // Reutilizar persona si se vincula a una membresía Clerk ya existente en la misma empresa
    let person: HrPerson | undefined;
    if (input.membershipId) {
      const mem = db.memberships.find(
        (m) => m.organizationId === orgId && m.membershipId === input.membershipId,
      );
      if (!mem) {
        throw new BadRequestException('La membresía seleccionada no pertenece a esta empresa.');
      }
      person = people.find((p) => p.membershipId === mem.membershipId);
    }

    if (!person) {
      const personId = `hrp-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
      person = {
        id: personId,
        organizationId: orgId,
        fullName,
        email: input.email?.trim().toLowerCase() || null,
        phone: input.phone?.trim() || null,
        photoUrl: input.photoUrl?.trim() || null,
        birthDate: input.birthDate || null,
        emergencyContact:
          input.emergencyContactName?.trim()
            ? {
                name: input.emergencyContactName.trim(),
                relationship: input.emergencyContactRelationship?.trim() || 'Familiar',
                phone: input.emergencyContactPhone?.trim() || '',
              }
            : null,
        membershipId: input.membershipId ?? null,
        hasCurp: false,
        curpMasked: '',
        hasRfc: false,
        rfcMasked: '',
        hasNss: false,
        nssMasked: '',
        hasBankClabe: false,
        bankName: input.bankName?.trim() || '',
        bankClabeMasked: '',
        retentionDays: Math.max(365, Math.round(Number(input.retentionDays) || 1825)),
        createdAt: now,
        updatedAt: now,
      };
      people.unshift(person);
    }

    // Cifrar datos sensibles en reposo (AES-256-GCM) y nunca guardar PII en logs
    if (input.curp?.trim()) {
      const clean = input.curp.trim().toUpperCase();
      secrets[`hr:curp:${person.id}`] = this.encryptPii(clean);
      person.hasCurp = true;
      person.curpMasked = maskSensitive(clean, 4, 3);
    }
    if (input.rfc?.trim()) {
      const clean = input.rfc.trim().toUpperCase();
      secrets[`hr:rfc:${person.id}`] = this.encryptPii(clean);
      person.hasRfc = true;
      person.rfcMasked = maskSensitive(clean, 4, 3);
    }
    if (input.nss?.trim()) {
      const clean = input.nss.trim();
      secrets[`hr:nss:${person.id}`] = this.encryptPii(clean);
      person.hasNss = true;
      person.nssMasked = maskSensitive(clean, 2, 3);
    }
    if (input.bankClabe?.trim()) {
      const clean = input.bankClabe.trim();
      secrets[`hr:clabe:${person.id}`] = this.encryptPii(clean);
      person.hasBankClabe = true;
      person.bankClabeMasked = maskSensitive(clean, 3, 4);
    }

    const validEmployerId =
      input.employerId && employers.some((e) => e.id === input.employerId)
        ? input.employerId
        : (employers[0]?.id ?? null);

    const employment: HrEmployment = {
      id: `hre-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId,
      employerId: validEmployerId,
      personId: person.id,
      employeeCode,
      department: input.department?.trim() || 'Operación',
      position: input.position?.trim() || 'Colaborador',
      contractType: input.contractType ?? 'indeterminado',
      hireDate: input.hireDate || now.slice(0, 10),
      status: 'activo',
      terminationDate: null,
      terminationReason: null,
      rehireCount: 0,
      dailySalaryCents,
      monthlySalaryCents,
      payFrequency,
      assignedBranchIds: [branchId],
      createdAt: now,
      updatedAt: now,
    };
    employments.unshift(employment);

    const initialSalary: HrSalaryHistoryEntry = {
      id: `hrs-${Date.now().toString(36)}`,
      organizationId: orgId,
      employmentId: employment.id,
      dailySalaryCents,
      monthlySalaryCents,
      sbcDailyCents: Math.round(dailySalaryCents * 1.0493),
      payFrequency,
      effectiveDate: employment.hireDate,
      reason: 'Alta inicial de expediente',
      authorizedBy: session.user.fullName,
      createdAt: now,
    };
    salaryHistory.unshift(initialSalary);

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.employment.created',
      targetType: 'hr_employment',
      targetId: employment.id,
      reason: `Expediente laboral ${employment.employeeCode} creado (sucursal ${branchId})`,
    });

    const empBranch = db.branches.find((b) => b.id === branchId);
    const employer = employers.find((er) => er.id === employment.employerId) ?? null;

    return {
      employee: {
        employment,
        person,
        employerName: employer?.legalName ?? null,
        branchName: empBranch?.name ?? branchId,
        salaryHistory: [initialSalary],
        documents: [],
      },
    };
  }

  addSalaryChange(
    session: SessionContext,
    branchId: string,
    employmentId: string,
    input: AddSalaryChangeInput,
  ): { entry: HrSalaryHistoryEntry; employment: HrEmployment } {
    this.assertHrAccess(session, branchId);
    const orgId = session.organization.id;
    const { employments, salaryHistory } = this.ensureOrgCollections(orgId);

    const emp = employments.find(
      (e) =>
        e.id === employmentId &&
        (e.branchId === branchId || e.assignedBranchIds.includes(branchId)),
    );
    if (!emp) throw new NotFoundException('Expediente no encontrado en esta sucursal.');

    const dailySalaryCents = Math.max(0, Math.round(Number(input.dailySalaryCents) || 0));
    if (dailySalaryCents <= 0) {
      throw new BadRequestException('El salario diario debe ser mayor a $0.00.');
    }

    const now = new Date().toISOString();
    const monthlySalaryCents = dailySalaryCents * 30;
    const payFrequency = input.payFrequency ?? emp.payFrequency;

    const entry: HrSalaryHistoryEntry = {
      id: `hrs-${Date.now().toString(36)}`,
      organizationId: orgId,
      employmentId: emp.id,
      dailySalaryCents,
      monthlySalaryCents,
      sbcDailyCents:
        typeof input.sbcDailyCents === 'number' && input.sbcDailyCents > 0
          ? Math.round(input.sbcDailyCents)
          : Math.round(dailySalaryCents * 1.0493),
      payFrequency,
      effectiveDate: input.effectiveDate || now.slice(0, 10),
      reason: (input.reason ?? '').trim() || 'Actualización salarial',
      authorizedBy: session.user.fullName,
      createdAt: now,
    };

    emp.dailySalaryCents = dailySalaryCents;
    emp.monthlySalaryCents = monthlySalaryCents;
    emp.payFrequency = payFrequency;
    emp.updatedAt = now;
    salaryHistory.unshift(entry);

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.salary.updated',
      targetType: 'hr_employment',
      targetId: emp.id,
      reason: `Cambio salarial registrado para código ${emp.employeeCode}`,
    });

    return { entry, employment: emp };
  }

  terminateOrRehire(
    session: SessionContext,
    branchId: string,
    employmentId: string,
    input: TerminateOrRehireInput,
  ): { employment: HrEmployment } {
    this.assertHrAccess(session, branchId);
    const orgId = session.organization.id;
    const { employments, salaryHistory } = this.ensureOrgCollections(orgId);

    const emp = employments.find(
      (e) =>
        e.id === employmentId &&
        (e.branchId === branchId || e.assignedBranchIds.includes(branchId)),
    );
    if (!emp) throw new NotFoundException('Expediente no encontrado en esta sucursal.');

    const now = new Date().toISOString();
    const dateStr = input.effectiveDate || now.slice(0, 10);
    const reason = (input.reason ?? '').trim();
    if (reason.length < 3) {
      throw new BadRequestException('Captura un motivo documentado para la baja o reingreso.');
    }

    if (input.action === 'baja') {
      emp.status = 'baja';
      emp.terminationDate = dateStr;
      emp.terminationReason = reason;

      // Fase 22: revocar sesiones operativas del portal y activar entrega documental autorizada
      const db = this.store.getRawDatabase();
      if (!db.hrPortalSessionsByOrg) db.hrPortalSessionsByOrg = {};
      if (!db.hrPortalDeliveriesByOrg) db.hrPortalDeliveriesByOrg = {};
      const portalSessions = db.hrPortalSessionsByOrg[orgId] ?? [];
      for (const s of portalSessions) {
        if (s.employmentId === emp.id && s.status === 'active') {
          s.status = 'revoked';
          s.elevatedUntil = null;
          s.revokedAt = now;
          s.revokedReason = `Baja laboral registrada (${reason})`;
        }
      }

      const person = (db.hrPeopleByOrg?.[orgId] ?? []).find((p) => p.id === emp.personId);
      const receipts = (db.hrPayrollReceiptsByOrg?.[orgId] ?? []).filter(
        (r) => r.employmentId === emp.id,
      );
      const docs = (db.hrDocumentsByOrg?.[orgId] ?? []).filter(
        (d) => d.employmentId === emp.id,
      );
      if (!db.hrPortalDeliveriesByOrg[orgId]) db.hrPortalDeliveriesByOrg[orgId] = [];
      db.hrPortalDeliveriesByOrg[orgId].unshift({
        id: `hrdel-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
        organizationId: orgId,
        branchId,
        employmentId: emp.id,
        personId: emp.personId,
        employeeCode: emp.employeeCode,
        employeeName: person?.fullName ?? emp.employeeCode,
        deliveryToken: `del_${crypto.randomBytes(18).toString('hex')}`,
        reason: `Entrega documental por baja laboral: ${reason}`,
        allowedReceiptIds: receipts.map((r) => r.id),
        allowedDocumentIds: docs.map((d) => d.id),
        status: 'activo',
        authorizedBy: session.user.fullName,
        expiresAt: new Date(Date.now() + 15 * 24 * 60 * 60_000).toISOString(),
        downloadedCount: 0,
        lastDownloadedAt: null,
        createdAt: now,
      });
    } else {
      emp.status = 'reingreso';
      emp.terminationDate = null;
      emp.terminationReason = null;
      emp.rehireCount += 1;
      if (typeof input.newDailySalaryCents === 'number' && input.newDailySalaryCents > 0) {
        const daily = Math.round(input.newDailySalaryCents);
        emp.dailySalaryCents = daily;
        emp.monthlySalaryCents = daily * 30;
        salaryHistory.unshift({
          id: `hrs-${Date.now().toString(36)}`,
          organizationId: orgId,
          employmentId: emp.id,
          dailySalaryCents: daily,
          monthlySalaryCents: daily * 30,
          sbcDailyCents: Math.round(daily * 1.0493),
          payFrequency: emp.payFrequency,
          effectiveDate: dateStr,
          reason: `Reingreso #${emp.rehireCount}: ${reason}`,
          authorizedBy: session.user.fullName,
          createdAt: now,
        });
      }
    }
    emp.updatedAt = now;

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: input.action === 'baja' ? 'hr.employment.terminated' : 'hr.employment.rehired',
      targetType: 'hr_employment',
      targetId: emp.id,
      reason: `Movimiento ${input.action} para ${emp.employeeCode}`,
    });

    return { employment: emp };
  }

  uploadDocument(
    session: SessionContext,
    branchId: string,
    employmentId: string,
    input: UploadHrDocumentInput,
  ): { document: HrEmployeeDocument } {
    this.assertHrAccess(session, branchId);
    const orgId = session.organization.id;
    const { employments, documents, accessLogs } = this.ensureOrgCollections(orgId);

    const emp = employments.find(
      (e) =>
        e.id === employmentId &&
        (e.branchId === branchId || e.assignedBranchIds.includes(branchId)),
    );
    if (!emp) throw new NotFoundException('Expediente no encontrado en esta sucursal.');

    const title = (input.title ?? '').trim();
    const externalUrl = (input.externalUrl ?? '').trim();
    const fileDataUrl = (input.fileDataUrl ?? '').trim();
    const rawFileName = (input.fileName ?? '').trim();

    if (externalUrl && !/^https?:\/\/\S+$/i.test(externalUrl)) {
      throw new BadRequestException(
        'El enlace externo debe iniciar con http:// o https://.',
      );
    }
    if (fileDataUrl && fileDataUrl.length > 6 * 1024 * 1024) {
      throw new BadRequestException(
        'El archivo excede el tamaño máximo permitido (4 MB). Usa un enlace externo para archivos más pesados.',
      );
    }

    const fileName = rawFileName || (externalUrl ? 'Enlace externo' : '');
    if (!title || !fileName) {
      throw new BadRequestException(
        'Indica título y sube un archivo desde tu PC o pega un enlace válido.',
      );
    }

    const now = new Date().toISOString();
    const doc: HrEmployeeDocument = {
      id: `hrd-${Date.now().toString(36)}`,
      organizationId: orgId,
      branchId,
      employmentId: emp.id,
      kind: input.kind,
      title,
      fileName,
      mimeType: input.mimeType || (externalUrl && !fileDataUrl ? 'text/uri-list' : 'application/pdf'),
      externalUrl: externalUrl || null,
      fileDataUrl: fileDataUrl || null,
      fileSizeBytes:
        typeof input.fileSizeBytes === 'number' && input.fileSizeBytes > 0
          ? Math.round(input.fileSizeBytes)
          : null,
      expiresAt: input.expiresAt || null,
      uploadedBy: session.user.fullName,
      uploadedAt: now,
    };

    documents.unshift(doc);
    accessLogs.unshift({
      id: `hrl-${Date.now().toString(36)}`,
      organizationId: orgId,
      branchId,
      documentId: doc.id,
      employmentId: emp.id,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'uploaded',
      createdAt: now,
    });

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.document.uploaded',
      targetType: 'hr_document',
      targetId: doc.id,
      reason: `Documento privado (${doc.kind}) cargado para expediente ${emp.employeeCode}`,
    });

    return { document: doc };
  }

  issueTemporaryDocumentLink(
    session: SessionContext,
    branchId: string,
    documentId: string,
  ): { temporaryToken: string; expiresAt: string; document: HrEmployeeDocument } {
    this.assertHrAccess(session, branchId);
    const orgId = session.organization.id;
    const { documents, accessLogs } = this.ensureOrgCollections(orgId);

    const doc = documents.find((d) => d.id === documentId && d.branchId === branchId);
    if (!doc) throw new NotFoundException('Documento privado no encontrado en esta sucursal.');

    const expiresAtMs = Date.now() + 5 * 60 * 1000;
    const expiresAt = new Date(expiresAtMs).toISOString();
    const payload = Buffer.from(
      JSON.stringify({ docId: doc.id, orgId, branchId, exp: expiresAtMs }),
      'utf8',
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', HR_DOC_TOKEN_KEY)
      .update(payload)
      .digest('base64url');

    accessLogs.unshift({
      id: `hrl-${Date.now().toString(36)}`,
      organizationId: orgId,
      branchId,
      documentId: doc.id,
      employmentId: doc.employmentId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'temporary_link_issued',
      createdAt: new Date().toISOString(),
    });

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.document.access_issued',
      targetType: 'hr_document',
      targetId: doc.id,
      reason: `Enlace temporal de 5 min emitido para documento ${doc.id}`,
    });

    return {
      temporaryToken: `${payload}.${sig}`,
      expiresAt,
      document: doc,
    };
  }

  deleteDocument(
    session: SessionContext,
    branchId: string,
    documentId: string,
  ): { deleted: true; documentId: string } {
    this.assertHrAccess(session, branchId);
    const orgId = session.organization.id;
    const { documents } = this.ensureOrgCollections(orgId);

    const idx = documents.findIndex(
      (d) => d.id === documentId && d.branchId === branchId,
    );
    if (idx === -1) {
      throw new NotFoundException('Documento privado no encontrado en esta sucursal.');
    }
    const [removed] = documents.splice(idx, 1);

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.document.deleted',
      targetType: 'hr_document',
      targetId: documentId,
      reason: `Documento privado "${removed?.title ?? documentId}" eliminado del expediente`,
    });

    return { deleted: true, documentId };
  }
}
