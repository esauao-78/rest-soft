import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import type {
  HrLeaveRequest,
  HrPortalAnnouncement,
  HrPortalCorrectionRequest,
  HrPortalCourseAssignment,
  HrPortalObjective,
  HrPortalSession,
  HrPortalStepUpChallenge,
  HrShiftSwapRequest,
  PortalAdminOverviewResponse,
  PortalDashboardResponse,
  PortalDeviceKind,
  PortalSensitiveProfile,
  SessionContext,
} from '@mesa-norte/contracts';
import { SaasBillingService } from '../saas/saas-billing.service';
import { encryptValue } from '../common/data-cipher';
import { testShortcutsAllowed } from '../common/runtime-env';
import { TenantStoreService } from '../store/tenant-store.service';

export interface PortalLoginInput {
  organizationSlugOrId: string;
  branchId?: string;
  employeeCode: string;
  pin: string;
  deviceId: string;
  deviceName?: string;
  deviceKind?: PortalDeviceKind;
}

export interface PortalSensitiveUpdateInput {
  bankName?: string;
  bankClabe?: string;
  rfc?: string;
  phone?: string;
  email?: string;
}

export interface PortalCreateLeaveInput {
  kind?: 'vacaciones' | 'permiso_con_goce' | 'permiso_sin_goce';
  startDate: string;
  endDate: string;
  reason: string;
}

export interface PortalCreateCorrectionInput {
  attendanceEventId?: string | null;
  workDate: string;
  requestedTime: string;
  kind: 'entrada' | 'salida' | 'inicio_descanso' | 'fin_descanso';
  reason: string;
}

export interface PortalCreateSwapInput {
  shiftAssignmentId: string;
  targetEmploymentId: string;
  reason: string;
}

function maskSensitive(value: string, visibleStart = 3, visibleEnd = 4): string {
  const clean = value.trim();
  if (!clean) return '';
  if (clean.length <= visibleStart + visibleEnd) return '****';
  return `${clean.slice(0, visibleStart)}****${clean.slice(-visibleEnd)}`;
}

function verifyPinScrypt(pin: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const derived = crypto.scryptSync(pin, salt, 32);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

/** Alcanza para que el gerente dicte el código en persona */
const STEP_UP_MS = 15 * 60_000;

function hashOtp(code: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');
}

function computeLockoutMs(failedAttempts: number): number {
  if (failedAttempts < 3) return 0;
  if (failedAttempts === 3) return 30_000;
  if (failedAttempts === 4) return 120_000;
  if (failedAttempts === 5) return 300_000;
  return 900_000;
}

function diffDaysInclusive(startDate: string, endDate: string): number {
  const s = new Date(`${startDate}T00:00:00Z`).getTime();
  const e = new Date(`${endDate}T00:00:00Z`).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 0;
  return Math.floor((e - s) / 86_400_000) + 1;
}

@Injectable()
export class HrPortalService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saasBilling: SaasBillingService,
  ) {}

  private ensureCollections(orgId: string) {
    const db = this.store.getRawDatabase();
    if (!db.hrPortalSessionsByOrg) db.hrPortalSessionsByOrg = {};
    if (!db.hrPortalStepUpByOrg) db.hrPortalStepUpByOrg = {};
    if (!db.hrPortalAnnouncementsByOrg) db.hrPortalAnnouncementsByOrg = {};
    if (!db.hrPortalObjectivesByOrg) db.hrPortalObjectivesByOrg = {};
    if (!db.hrPortalCoursesByOrg) db.hrPortalCoursesByOrg = {};
    if (!db.hrPortalCorrectionsByOrg) db.hrPortalCorrectionsByOrg = {};
    if (!db.hrPortalDeliveriesByOrg) db.hrPortalDeliveriesByOrg = {};
    if (!db.encryptedHrSecrets) db.encryptedHrSecrets = {};

    if (!db.hrPortalSessionsByOrg[orgId]) db.hrPortalSessionsByOrg[orgId] = [];
    if (!db.hrPortalStepUpByOrg[orgId]) db.hrPortalStepUpByOrg[orgId] = [];
    if (!db.hrPortalAnnouncementsByOrg[orgId]) db.hrPortalAnnouncementsByOrg[orgId] = [];
    if (!db.hrPortalObjectivesByOrg[orgId]) db.hrPortalObjectivesByOrg[orgId] = [];
    if (!db.hrPortalCoursesByOrg[orgId]) db.hrPortalCoursesByOrg[orgId] = [];
    if (!db.hrPortalCorrectionsByOrg[orgId]) db.hrPortalCorrectionsByOrg[orgId] = [];
    if (!db.hrPortalDeliveriesByOrg[orgId]) db.hrPortalDeliveriesByOrg[orgId] = [];

    return {
      db,
      sessions: db.hrPortalSessionsByOrg[orgId]!,
      stepUps: db.hrPortalStepUpByOrg[orgId]!,
      announcements: db.hrPortalAnnouncementsByOrg[orgId]!,
      objectives: db.hrPortalObjectivesByOrg[orgId]!,
      courses: db.hrPortalCoursesByOrg[orgId]!,
      corrections: db.hrPortalCorrectionsByOrg[orgId]!,
      deliveries: db.hrPortalDeliveriesByOrg[orgId]!,
      secrets: db.encryptedHrSecrets,
    };
  }

  private assertAdminAccess(session: SessionContext, branchId: string): void {
    this.saasBilling.assertModuleEnabled(session.organization.id, branchId, 'rh.portal');
    if (session.role !== 'owner' && session.role !== 'manager') {
      throw new ForbiddenException(
        'Solo Dueño o Gerente pueden administrar el Portal del Empleado.',
      );
    }
    const allowed = session.allowedBranches.some((b) => b.id === branchId);
    if (!allowed) {
      throw new ForbiddenException('No tienes acceso a esta sucursal.');
    }
  }

  private resolvePortalSession(portalToken: string | undefined) {
    const clean = (portalToken ?? '').trim();
    if (!clean) {
      throw new UnauthorizedException('Token de sesión del portal requerido.');
    }
    const db = this.store.getRawDatabase();
    const allByOrg = db.hrPortalSessionsByOrg ?? {};
    for (const [orgId, list] of Object.entries(allByOrg)) {
      const found = list.find((s) => s.token === clean);
      if (found) {
        if (found.status !== 'active') {
          throw new UnauthorizedException(
            found.revokedReason || 'La sesión del portal fue cerrada o revocada.',
          );
        }
        this.saasBilling.assertModuleEnabled(orgId, found.branchId, 'rh.portal');
        const emp = (db.hrEmploymentsByOrg?.[orgId] ?? []).find(
          (e) => e.id === found.employmentId,
        );
        if (!emp || emp.status === 'baja') {
          found.status = 'revoked';
          found.elevatedUntil = null;
          found.revokedAt = new Date().toISOString();
          found.revokedReason = 'Acceso operativo revocado por baja laboral.';
          this.store.persistAndAudit({
            organizationId: orgId,
            branchId: found.branchId,
            actorUserId: found.employmentId,
            actorName: found.employeeCode,
            action: 'hr.portal.session_revoked_termination',
            targetType: 'hr_portal_session',
            targetId: found.id,
            reason: 'Sesión revocada automáticamente porque el expediente está en baja.',
          });
          throw new ForbiddenException(
            'Tu acceso operativo fue revocado por baja laboral. Utiliza el enlace de entrega documental autorizado por RH.',
          );
        }
        found.lastActivityAt = new Date().toISOString();
        return { orgId, session: found, employment: emp };
      }
    }
    throw new UnauthorizedException('Sesión de portal inválida o expirada.');
  }

  private assertStepUpActive(session: HrPortalSession): string {
    if (session.deviceKind === 'shared_tablet') {
      throw new ForbiddenException(
        'El PIN en una tablet compartida no habilita datos bancarios, fiscales ni descarga de recibos. Inicia sesión en tu dispositivo personal y completa la verificación reforzada.',
      );
    }
    const now = Date.now();
    if (!session.elevatedUntil || new Date(session.elevatedUntil).getTime() <= now) {
      throw new ForbiddenException(
        'Se requiere verificación reforzada independiente (código OTP) para acceder a datos bancarios, fiscales o descargar recibos.',
      );
    }
    return session.elevatedUntil;
  }

  // ── 1. Login operativo ligado al restaurante y dispositivo ─────────────────

  login(input: PortalLoginInput) {
    const orgKey = (input.organizationSlugOrId ?? '').trim().toLowerCase();
    const empCode = (input.employeeCode ?? '').trim().toUpperCase();
    const pin = (input.pin ?? '').trim();
    const deviceId = (input.deviceId ?? '').trim();

    if (!orgKey || !empCode || !pin || !deviceId) {
      throw new BadRequestException(
        'Captura restaurante, código de empleado, PIN y dispositivo para ingresar.',
      );
    }

    const db = this.store.getRawDatabase();
    const org = db.organizations.find(
      (o) => o.id.toLowerCase() === orgKey || o.slug.toLowerCase() === orgKey,
    );
    if (!org) {
      throw new NotFoundException('Restaurante no encontrado. Verifica el código del negocio.');
    }

    this.saasBilling.assertModuleEnabled(org.id, input.branchId?.trim() || null, 'rh.portal');

    const employments = db.hrEmploymentsByOrg?.[org.id] ?? [];
    const emp = employments.find((e) => e.employeeCode.toUpperCase() === empCode);
    if (!emp) {
      throw new UnauthorizedException('Código de empleado o PIN incorrecto.');
    }

    const targetBranchId = input.branchId?.trim() || emp.branchId;
    if (
      emp.branchId !== targetBranchId &&
      !emp.assignedBranchIds.includes(targetBranchId)
    ) {
      throw new ForbiddenException('El empleado no pertenece a la sucursal seleccionada.');
    }

    if (emp.status === 'baja') {
      const deliveries = db.hrPortalDeliveriesByOrg?.[org.id] ?? [];
      const activeDelivery = deliveries.find(
        (d) =>
          d.employmentId === emp.id &&
          d.status === 'activo' &&
          new Date(d.expiresAt).getTime() > Date.now(),
      );
      throw new ForbiddenException(
        activeDelivery
          ? 'Acceso operativo revocado por baja laboral. Tienes un procedimiento de entrega documental autorizado vigente con RH.'
          : 'Acceso operativo revocado por baja laboral. Solicita tu entrega documental a Recursos Humanos.',
      );
    }

    const credentials = db.hrCredentialsByOrg?.[org.id] ?? [];
    const cred = credentials.find((c) => c.employmentId === emp.id);
    const pinHash = db.hrPinHashesByOrg?.[org.id]?.[emp.id];
    if (!cred || !pinHash) {
      throw new UnauthorizedException(
        'El empleado aún no tiene PIN configurado en RH (Reloj Checador / Credenciales).',
      );
    }

    const nowMs = Date.now();
    if (cred.lockedUntil && new Date(cred.lockedUntil).getTime() > nowMs) {
      throw new ForbiddenException(
        'Acceso bloqueado temporalmente por intentos fallidos de PIN. Espera unos minutos.',
      );
    }

    if (!verifyPinScrypt(pin, pinHash)) {
      cred.failedAttempts += 1;
      const lockMs = computeLockoutMs(cred.failedAttempts);
      cred.lockedUntil = lockMs > 0 ? new Date(nowMs + lockMs).toISOString() : null;
      this.store.persistAndAudit({
        organizationId: org.id,
        branchId: targetBranchId,
        actorUserId: emp.id,
        actorName: emp.employeeCode,
        action: 'hr.portal.login_failed',
        targetType: 'hr_employment',
        targetId: emp.id,
        reason: `PIN incorrecto en portal (intento #${cred.failedAttempts})`,
      });
      throw new UnauthorizedException('Código de empleado o PIN incorrecto.');
    }

    cred.failedAttempts = 0;
    cred.lockedUntil = null;

    const { sessions } = this.ensureCollections(org.id);
    const deviceKind: PortalDeviceKind = input.deviceKind ?? 'personal_mobile';
    const deviceName =
      (input.deviceName ?? '').trim() ||
      (deviceKind === 'shared_tablet' ? 'Tablet compartida' : 'Dispositivo personal');

    const now = new Date().toISOString();
    const portalSession: HrPortalSession = {
      id: `hrps-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      token: `emp_${crypto.randomBytes(24).toString('hex')}`,
      organizationId: org.id,
      branchId: targetBranchId,
      employmentId: emp.id,
      personId: emp.personId,
      employeeCode: emp.employeeCode,
      deviceId,
      deviceName,
      deviceKind,
      status: 'active',
      elevatedUntil: null,
      createdAt: now,
      lastActivityAt: now,
      revokedAt: null,
      revokedReason: null,
    };
    sessions.unshift(portalSession);

    this.store.persistAndAudit({
      organizationId: org.id,
      branchId: targetBranchId,
      actorUserId: emp.id,
      actorName: emp.employeeCode,
      action: 'hr.portal.login',
      targetType: 'hr_portal_session',
      targetId: portalSession.id,
      reason: `Inicio de sesión en portal (${deviceKind} · ${deviceName})`,
    });

    return {
      portalToken: portalSession.token,
      sessionId: portalSession.id,
      deviceKind: portalSession.deviceKind,
      isSharedTablet: portalSession.deviceKind === 'shared_tablet',
    };
  }

  logout(portalToken: string | undefined) {
    const clean = (portalToken ?? '').trim();
    if (!clean) return { revoked: true };
    const db = this.store.getRawDatabase();
    for (const [orgId, list] of Object.entries(db.hrPortalSessionsByOrg ?? {})) {
      const found = list.find((s) => s.token === clean);
      if (found) {
        found.status = 'revoked';
        found.elevatedUntil = null;
        found.revokedAt = new Date().toISOString();
        found.revokedReason = 'Cierre de sesión por el empleado';
        this.store.persistAndAudit({
          organizationId: orgId,
          branchId: found.branchId,
          actorUserId: found.employmentId,
          actorName: found.employeeCode,
          action: 'hr.portal.logout',
          targetType: 'hr_portal_session',
          targetId: found.id,
          reason: 'Cierre de sesión limpio desde Portal del Empleado',
        });
        return { revoked: true };
      }
    }
    return { revoked: true };
  }

  // ── 2. Verificación reforzada independiente (Step-Up) ────────────────────

  requestStepUp(portalToken: string | undefined, channel: 'email' | 'sms' = 'email') {
    const { orgId, session, employment } = this.resolvePortalSession(portalToken);
    if (session.deviceKind === 'shared_tablet') {
      throw new ForbiddenException(
        'El PIN de una tablet compartida no habilita verificación reforzada ni acceso a recibos/datos bancarios.',
      );
    }

    const { db, stepUps } = this.ensureCollections(orgId);
    const person = (db.hrPeopleByOrg?.[orgId] ?? []).find(
      (p) => p.id === employment.personId,
    );
    const destination =
      channel === 'sms'
        ? person?.phone || person?.email || 'registrado en RH'
        : person?.email || person?.phone || 'registrado en RH';
    const maskedDestination = maskSensitive(destination, 2, 4);

    const code = String(crypto.randomInt(100_000, 999_999));
    const id = `hrsu-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + STEP_UP_MS).toISOString();

    const challenge: HrPortalStepUpChallenge = {
      id,
      sessionId: session.id,
      organizationId: orgId,
      employmentId: employment.id,
      channel,
      maskedDestination,
      codeHash: hashOtp(code, id),
      sandboxCodePreview: testShortcutsAllowed() ? code : undefined,
      attempts: 0,
      maxAttempts: 3,
      expiresAt,
      verifiedAt: null,
      createdAt: now,
    };
    stepUps.unshift(challenge);

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: session.branchId,
      actorUserId: employment.id,
      actorName: employment.employeeCode,
      action: 'hr.portal.stepup_requested',
      targetType: 'hr_portal_stepup',
      targetId: challenge.id,
      reason: `Reto de verificación reforzada emitido por ${channel} (${maskedDestination})`,
    });

    return {
      challengeId: challenge.id,
      channel: challenge.channel,
      maskedDestination: challenge.maskedDestination,
      expiresAt: challenge.expiresAt,
      sandboxCodePreview: challenge.sandboxCodePreview,
    };
  }

  /** El gerente da el código en persona: comprueba quién es sin depender de correo ni SMS */
  issueStepUpCode(session: SessionContext, branchId: string, challengeId: string) {
    this.assertAdminAccess(session, branchId);
    const orgId = session.organization.id;
    const pending = this.pendingStepUps(orgId, branchId).find((p) => p.id === challengeId);
    const challenge = this.ensureCollections(orgId).stepUps.find((c) => c.id === challengeId);
    if (!pending || !challenge) {
      throw new NotFoundException('La solicitud venció. Pide a la persona que la repita.');
    }
    const code = String(crypto.randomInt(100_000, 999_999));
    challenge.codeHash = hashOtp(code, challenge.id);
    challenge.attempts = 0;
    challenge.expiresAt = new Date(Date.now() + STEP_UP_MS).toISOString();
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.portal.stepup_code_issued',
      targetType: 'hr_portal_stepup',
      targetId: challenge.id,
      reason: `Código de verificación entregado a ${pending.employeeName}`,
    });
    return { code, employeeName: pending.employeeName, expiresAt: challenge.expiresAt };
  }

  private pendingStepUps(orgId: string, branchId: string) {
    const { db, sessions, stepUps } = this.ensureCollections(orgId);
    return stepUps.flatMap((c) => {
      const portal = sessions.find((s) => s.id === c.sessionId && s.status === 'active');
      if (!portal || portal.branchId !== branchId) return [];
      if (c.verifiedAt || Date.parse(c.expiresAt) <= Date.now()) return [];
      const person = (db.hrPeopleByOrg?.[orgId] ?? []).find((p) => p.id === portal.personId);
      return [
        {
          id: c.id,
          employeeName: person?.fullName ?? portal.employeeCode,
          requestedAt: c.createdAt,
        },
      ];
    });
  }

  verifyStepUp(portalToken: string | undefined, challengeId: string, code: string) {
    const { orgId, session, employment } = this.resolvePortalSession(portalToken);
    if (session.deviceKind === 'shared_tablet') {
      throw new ForbiddenException(
        'El PIN de una tablet compartida no habilita verificación reforzada.',
      );
    }

    const { stepUps } = this.ensureCollections(orgId);
    const challenge = stepUps.find(
      (c) => c.id === challengeId && c.sessionId === session.id,
    );
    if (!challenge) {
      throw new NotFoundException('Reto de verificación no encontrado.');
    }
    if (challenge.verifiedAt) {
      throw new BadRequestException('Este código ya fue utilizado.');
    }
    if (new Date(challenge.expiresAt).getTime() <= Date.now()) {
      throw new ForbiddenException('El código de verificación expiró. Solicita uno nuevo.');
    }
    if (challenge.attempts >= challenge.maxAttempts) {
      throw new ForbiddenException('Se excedieron los intentos permitidos. Solicita un nuevo código.');
    }

    challenge.attempts += 1;
    const expected = hashOtp((code ?? '').trim(), challenge.id);
    if (expected !== challenge.codeHash) {
      this.store.persistAndAudit({
        organizationId: orgId,
        branchId: session.branchId,
        actorUserId: employment.id,
        actorName: employment.employeeCode,
        action: 'hr.portal.stepup_failed',
        targetType: 'hr_portal_stepup',
        targetId: challenge.id,
        reason: `Código OTP inválido (intento ${challenge.attempts}/${challenge.maxAttempts})`,
      });
      throw new UnauthorizedException('Código de verificación incorrecto.');
    }

    const now = new Date().toISOString();
    const elevatedUntil = new Date(Date.now() + 10 * 60_000).toISOString();
    challenge.verifiedAt = now;
    session.elevatedUntil = elevatedUntil;

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: session.branchId,
      actorUserId: employment.id,
      actorName: employment.employeeCode,
      action: 'hr.portal.stepup_verified',
      targetType: 'hr_portal_session',
      targetId: session.id,
      reason: 'Verificación reforzada aprobada por 10 minutos',
    });

    return { verified: true, elevatedUntil };
  }

  // ── 3. Dashboard operativo del empleado ──────────────────────────────────

  getDashboard(portalToken: string | undefined): PortalDashboardResponse {
    const { orgId, session, employment } = this.resolvePortalSession(portalToken);
    const { db, announcements, objectives, courses, corrections } =
      this.ensureCollections(orgId);

    const org = db.organizations.find((o) => o.id === orgId);
    const branch = db.branches.find((b) => b.id === session.branchId);
    const person = (db.hrPeopleByOrg?.[orgId] ?? []).find(
      (p) => p.id === employment.personId,
    );

    const schedulesById = new Map(
      (db.hrSchedulesByOrg?.[orgId] ?? []).map((sc) => [sc.id, sc]),
    );
    const schedules = (db.hrShiftAssignmentsByOrg?.[orgId] ?? [])
      .filter((a) => a.employmentId === employment.id)
      .slice(0, 30)
      .map((a) => ({
        id: a.id,
        workDate: a.date,
        startTime: a.startTime,
        endTime: a.endTime,
        durationMinutes: a.durationMinutes,
        crossesMidnight: a.crossesMidnight,
        roleName: a.position || a.zone || employment.position,
        status: schedulesById.get(a.scheduleId)?.status ?? 'publicado',
      }));

    const shiftSwaps = (db.hrShiftSwapsByOrg?.[orgId] ?? [])
      .filter(
        (s) =>
          s.fromEmploymentId === employment.id || s.toEmploymentId === employment.id,
      )
      .slice(0, 20)
      .map((s) => ({
        id: s.id,
        shiftAssignmentId: s.assignmentId,
        targetEmploymentId: s.toEmploymentId,
        reason: s.reason,
        status: s.status,
        createdAt: s.createdAt,
      }));

    const attendanceEvents = (db.hrAttendanceEventsByOrg?.[orgId] ?? [])
      .filter((e) => e.employmentId === employment.id)
      .slice(0, 30)
      .map((e) => ({
        id: e.id,
        kind: e.kind,
        capturedAtLocal: e.branchLocalTime,
        capturedAtUtc: e.serverTimestampUtc,
        method: e.authMethod,
        reviewStatus: e.flaggedForReview ? 'en_revision' : 'normal',
      }));

    const incidents = (db.hrIncidentsByOrg?.[orgId] ?? [])
      .filter((i) => i.employmentId === employment.id)
      .slice(0, 20)
      .map((i) => ({
        id: i.id,
        kind: i.kind,
        workDate: i.date,
        minutes: Math.round(i.hoursOrUnits * 60),
        status: i.status,
        reason: i.notes,
      }));

    const year = new Date().getUTCFullYear();
    const vac = (db.hrVacationBalancesByOrg?.[orgId] ?? []).find(
      (v) => v.employmentId === employment.id,
    );

    const leaveRequests = (db.hrLeaveRequestsByOrg?.[orgId] ?? [])
      .filter((r) => r.employmentId === employment.id)
      .slice(0, 20)
      .map((r) => ({
        id: r.id,
        kind: 'vacaciones',
        startDate: r.startDate,
        endDate: r.endDate,
        daysCount: r.daysCount,
        status: r.status,
        reason: r.reason,
      }));

    const tips: PortalDashboardResponse['tips'] = [];
    for (const pool of db.hrTipPoolsByOrg?.[orgId] ?? []) {
      const myAlloc = pool.shares.find((al) => al.employmentId === employment.id);
      if (myAlloc) {
        tips.push({
          poolId: pool.id,
          periodLabel: pool.periodLabel,
          amountCents: myAlloc.assignedCents,
          status: pool.status,
          createdAt: pool.createdAt,
        });
      }
    }

    const myObjectives = objectives.filter(
      (o) => o.employmentId === employment.id,
    );
    const myAnnouncements = announcements
      .filter((a) => !a.branchId || a.branchId === session.branchId)
      .map((a) => ({
        ...a,
        isRead: a.readByEmploymentIds.includes(employment.id),
      }));
    const myCourses = courses.filter((c) => c.employmentId === employment.id);
    const myCorrections = corrections.filter(
      (c) => c.employmentId === employment.id,
    );

    const documents = (db.hrDocumentsByOrg?.[orgId] ?? [])
      .filter((d) => d.employmentId === employment.id)
      .map((d) => ({
        id: d.id,
        kind: d.kind,
        title: d.title,
        fileName: d.fileName,
        uploadedAt: d.uploadedAt,
        expiresAt: d.expiresAt,
      }));

    const periodsById = new Map(
      (db.hrPayrollPeriodsByOrg?.[orgId] ?? []).map((p) => [p.id, p]),
    );
    const receipts = (db.hrPayrollReceiptsByOrg?.[orgId] ?? [])
      .filter((r) => r.employmentId === employment.id)
      .map((r) => {
        const period = periodsById.get(r.periodId);
        return {
          id: r.id,
          periodId: r.periodId,
          periodLabel: period
            ? `${period.frequency} (${period.startDate} a ${period.endDate})`
            : r.periodId,
          payDate: period?.endDate ?? new Date().toISOString().slice(0, 10),
          netPayCents: r.netPayCents,
          grossPayCents: r.grossEarningsCents,
          deductionsCents: r.totalDeductionsCents,
          status: period?.status ?? 'calculado',
          cfdiUuid: r.activeCfdiUuid,
        };
      });

    const stepUpActive =
      session.deviceKind !== 'shared_tablet' &&
      Boolean(
        session.elevatedUntil &&
          new Date(session.elevatedUntil).getTime() > Date.now(),
      );

    return {
      session: {
        id: session.id,
        organizationId: orgId,
        organizationName: org?.name ?? orgId,
        branchId: session.branchId,
        branchName: branch?.name ?? session.branchId,
        employmentId: employment.id,
        employeeCode: employment.employeeCode,
        fullName: person?.fullName ?? employment.employeeCode,
        position: employment.position,
        department: employment.department,
        deviceId: session.deviceId,
        deviceName: session.deviceName,
        deviceKind: session.deviceKind,
        isSharedTablet: session.deviceKind === 'shared_tablet',
        stepUpActive,
        elevatedUntil: stepUpActive ? session.elevatedUntil : null,
      },
      schedules,
      shiftSwaps,
      attendanceEvents,
      incidents,
      vacationBalance: vac
        ? {
            year,
            entitledDays: vac.accruedDays,
            takenDays: vac.usedDays,
            pendingDays: vac.reservedDays,
            availableDays: vac.availableDays,
          }
        : null,
      leaveRequests,
      corrections: myCorrections,
      tips,
      objectives: myObjectives,
      announcements: myAnnouncements,
      courses: myCourses,
      documents,
      receipts,
    };
  }

  // ── 4. Funciones sensibles (exigen Step-Up y nunca en tablet compartida) ─

  getSensitiveProfile(portalToken: string | undefined): PortalSensitiveProfile {
    const { orgId, session, employment } = this.resolvePortalSession(portalToken);
    const elevatedUntil = this.assertStepUpActive(session);
    const db = this.store.getRawDatabase();
    const person = (db.hrPeopleByOrg?.[orgId] ?? []).find(
      (p) => p.id === employment.personId,
    );
    if (!person) throw new NotFoundException('Perfil personal no encontrado.');

    return {
      fullName: person.fullName,
      email: person.email ?? '',
      phone: person.phone ?? '',
      rfcMasked: person.rfcMasked ?? '',
      curpMasked: person.curpMasked ?? '',
      nssMasked: person.nssMasked ?? '',
      bankName: person.bankName ?? '',
      bankClabeMasked: person.bankClabeMasked ?? '',
      hasBankClabe: person.hasBankClabe,
      hasRfc: person.hasRfc,
      elevatedUntil,
    };
  }

  updateSensitiveProfile(
    portalToken: string | undefined,
    input: PortalSensitiveUpdateInput,
  ): PortalSensitiveProfile {
    const { orgId, session, employment } = this.resolvePortalSession(portalToken);
    const elevatedUntil = this.assertStepUpActive(session);
    const { db, secrets } = this.ensureCollections(orgId);
    const person = (db.hrPeopleByOrg?.[orgId] ?? []).find(
      (p) => p.id === employment.personId,
    );
    if (!person) throw new NotFoundException('Perfil personal no encontrado.');

    if (input.bankName !== undefined) {
      person.bankName = input.bankName.trim();
    }
    if (input.bankClabe !== undefined && input.bankClabe.trim()) {
      const cleanClabe = input.bankClabe.replace(/\s+/g, '');
      if (!/^\d{18}$/.test(cleanClabe)) {
        throw new BadRequestException('La CLABE interbancaria debe tener 18 dígitos.');
      }
      secrets[`hr:clabe:${person.id}`] = encryptValue('hr', cleanClabe);
      person.hasBankClabe = true;
      person.bankClabeMasked = maskSensitive(cleanClabe, 3, 4);
    }
    if (input.rfc !== undefined && input.rfc.trim()) {
      const cleanRfc = input.rfc.trim().toUpperCase();
      if (cleanRfc.length < 12 || cleanRfc.length > 13) {
        throw new BadRequestException('RFC inválido (12 o 13 caracteres).');
      }
      secrets[`hr:rfc:${person.id}`] = encryptValue('hr', cleanRfc);
      person.hasRfc = true;
      person.rfcMasked = maskSensitive(cleanRfc, 4, 3);
    }
    if (input.phone !== undefined) person.phone = input.phone.trim();
    if (input.email !== undefined) person.email = input.email.trim();
    person.updatedAt = new Date().toISOString();

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: session.branchId,
      actorUserId: employment.id,
      actorName: employment.employeeCode,
      action: 'hr.portal.sensitive_profile_updated',
      targetType: 'hr_person',
      targetId: person.id,
      reason: 'Actualización de datos bancarios/fiscales con verificación reforzada',
    });

    return {
      fullName: person.fullName,
      email: person.email ?? '',
      phone: person.phone ?? '',
      rfcMasked: person.rfcMasked ?? '',
      curpMasked: person.curpMasked ?? '',
      nssMasked: person.nssMasked ?? '',
      bankName: person.bankName ?? '',
      bankClabeMasked: person.bankClabeMasked ?? '',
      hasBankClabe: person.hasBankClabe,
      hasRfc: person.hasRfc,
      elevatedUntil,
    };
  }

  downloadOwnReceipt(portalToken: string | undefined, receiptId: string) {
    const { orgId, session, employment } = this.resolvePortalSession(portalToken);
    this.assertStepUpActive(session);

    const db = this.store.getRawDatabase();
    const receipt = (db.hrPayrollReceiptsByOrg?.[orgId] ?? []).find(
      (r) => r.id === receiptId,
    );
    if (!receipt) {
      throw new NotFoundException('Recibo de nómina no encontrado.');
    }

    // Regla crítica Fase 22: un empleado jamás puede descargar el recibo de otro
    if (receipt.employmentId !== employment.id) {
      this.store.persistAndAudit({
        organizationId: orgId,
        branchId: session.branchId,
        actorUserId: employment.id,
        actorName: employment.employeeCode,
        action: 'hr.portal.unauthorized_receipt_attempt',
        targetType: 'hr_payroll_receipt',
        targetId: receipt.id,
        reason: `Intento bloqueado de descargar recibo ajeno (${receipt.employeeCode})`,
      });
      throw new ForbiddenException(
        'No tienes permiso para descargar el recibo de otro colaborador.',
      );
    }

    const period = (db.hrPayrollPeriodsByOrg?.[orgId] ?? []).find(
      (p) => p.id === receipt.periodId,
    );
    const activeCfdi = receipt.cfdiHistory.find((c) => c.status === 'vigente');
    const periodLabel = period
      ? `${period.frequency} (${period.startDate} a ${period.endDate})`
      : receipt.periodId;

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: session.branchId,
      actorUserId: employment.id,
      actorName: employment.employeeCode,
      action: 'hr.portal.receipt_downloaded',
      targetType: 'hr_payroll_receipt',
      targetId: receipt.id,
      reason: `Descarga autorizada de recibo propio (${periodLabel})`,
    });

    return {
      receipt,
      periodLabel,
      xmlPreview: activeCfdi?.xmlPreview ?? null,
      downloadedAt: new Date().toISOString(),
    };
  }

  downloadOwnDocument(portalToken: string | undefined, documentId: string) {
    const { orgId, session, employment } = this.resolvePortalSession(portalToken);
    this.assertStepUpActive(session);

    const db = this.store.getRawDatabase();
    const doc = (db.hrDocumentsByOrg?.[orgId] ?? []).find(
      (d) => d.id === documentId,
    );
    if (!doc) throw new NotFoundException('Documento no encontrado.');
    if (doc.employmentId !== employment.id) {
      throw new ForbiddenException(
        'No tienes permiso para descargar documentos de otro colaborador.',
      );
    }

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: session.branchId,
      actorUserId: employment.id,
      actorName: employment.employeeCode,
      action: 'hr.portal.document_downloaded',
      targetType: 'hr_document',
      targetId: doc.id,
      reason: `Descarga de documento propio (${doc.title})`,
    });

    return {
      document: doc,
      downloadUrl: `/api/v1/portal-empleado/documents/${doc.id}/content`,
      downloadedAt: new Date().toISOString(),
    };
  }

  // ── 5. Entrega documental autorizada tras baja laboral ───────────────────

  getOffboardingDelivery(deliveryToken: string) {
    const clean = (deliveryToken ?? '').trim();
    if (!clean) throw new BadRequestException('Token de entrega documental requerido.');
    const db = this.store.getRawDatabase();

    for (const [orgId, list] of Object.entries(db.hrPortalDeliveriesByOrg ?? {})) {
      const delivery = list.find((d) => d.deliveryToken === clean);
      if (delivery) {
        if (delivery.status === 'revocado') {
          throw new ForbiddenException('Este enlace de entrega documental fue revocado.');
        }
        if (new Date(delivery.expiresAt).getTime() <= Date.now()) {
          delivery.status = 'expirado';
          throw new ForbiddenException('Este enlace de entrega documental expiró.');
        }
        const periodsById = new Map(
          (db.hrPayrollPeriodsByOrg?.[orgId] ?? []).map((p) => [p.id, p]),
        );
        const receipts = (db.hrPayrollReceiptsByOrg?.[orgId] ?? [])
          .filter(
            (r) =>
              r.employmentId === delivery.employmentId &&
              delivery.allowedReceiptIds.includes(r.id),
          )
          .map((r) => ({
            id: r.id,
            periodId: r.periodId,
            netPayCents: r.netPayCents,
            cfdiUuid: r.activeCfdiUuid,
            status: periodsById.get(r.periodId)?.status ?? 'calculado',
          }));
        const documents = (db.hrDocumentsByOrg?.[orgId] ?? [])
          .filter(
            (d) =>
              d.employmentId === delivery.employmentId &&
              delivery.allowedDocumentIds.includes(d.id),
          )
          .map((d) => ({
            id: d.id,
            kind: d.kind,
            title: d.title,
            fileName: d.fileName,
          }));

        return {
          delivery: {
            id: delivery.id,
            employeeCode: delivery.employeeCode,
            employeeName: delivery.employeeName,
            reason: delivery.reason,
            status: delivery.status,
            expiresAt: delivery.expiresAt,
            authorizedBy: delivery.authorizedBy,
          },
          receipts,
          documents,
        };
      }
    }
    throw new NotFoundException('Procedimiento de entrega documental no encontrado.');
  }

  downloadOffboardingReceipt(deliveryToken: string, receiptId: string) {
    const clean = (deliveryToken ?? '').trim();
    const db = this.store.getRawDatabase();
    for (const [orgId, list] of Object.entries(db.hrPortalDeliveriesByOrg ?? {})) {
      const delivery = list.find((d) => d.deliveryToken === clean);
      if (delivery) {
        if (
          delivery.status === 'revocado' ||
          new Date(delivery.expiresAt).getTime() <= Date.now()
        ) {
          throw new ForbiddenException('Enlace de entrega documental no vigente.');
        }
        const receipt = (db.hrPayrollReceiptsByOrg?.[orgId] ?? []).find(
          (r) => r.id === receiptId,
        );
        if (
          !receipt ||
          receipt.employmentId !== delivery.employmentId ||
          !delivery.allowedReceiptIds.includes(receipt.id)
        ) {
          throw new ForbiddenException(
            'Recibo no autorizado en esta entrega documental.',
          );
        }
        delivery.downloadedCount += 1;
        delivery.lastDownloadedAt = new Date().toISOString();
        delivery.status = 'entregado';
        this.store.persistAndAudit({
          organizationId: orgId,
          branchId: delivery.branchId,
          actorUserId: delivery.employmentId,
          actorName: delivery.employeeCode,
          action: 'hr.portal.offboarding_receipt_downloaded',
          targetType: 'hr_portal_document_delivery',
          targetId: delivery.id,
          reason: `Descarga documental post-baja del recibo ${receipt.id}`,
        });
        return {
          receipt,
          downloadedAt: delivery.lastDownloadedAt,
        };
      }
    }
    throw new NotFoundException('Entrega documental no encontrada.');
  }

  // ── 6. Autoservicio operativo (vacaciones, correcciones, turnos, cursos) ─

  createPortalLeaveRequest(
    portalToken: string | undefined,
    input: PortalCreateLeaveInput,
  ) {
    const { orgId, session, employment } = this.resolvePortalSession(portalToken);
    const db = this.store.getRawDatabase();
    if (!db.hrLeaveRequestsByOrg) db.hrLeaveRequestsByOrg = {};
    if (!db.hrLeaveRequestsByOrg[orgId]) db.hrLeaveRequestsByOrg[orgId] = [];
    const requests = db.hrLeaveRequestsByOrg[orgId]!;

    const daysCount = diffDaysInclusive(input.startDate, input.endDate);
    if (daysCount <= 0) {
      throw new BadRequestException('Rango de fechas inválido.');
    }

    const overlap = requests.find(
      (r) =>
        r.employmentId === employment.id &&
        (r.status === 'pendiente' || r.status === 'aprobado') &&
        !(input.endDate < r.startDate || input.startDate > r.endDate),
    );
    if (overlap) {
      throw new ConflictException(
        'Ya tienes una solicitud de vacaciones o permiso que se traslapa con esas fechas.',
      );
    }

    const person = (db.hrPeopleByOrg?.[orgId] ?? []).find(
      (p) => p.id === employment.personId,
    );
    const now = new Date().toISOString();
    const kindLabel = input.kind ? `[${input.kind}] ` : '';
    const request: HrLeaveRequest = {
      id: `hrlv-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId: session.branchId,
      employmentId: employment.id,
      employeeCode: employment.employeeCode,
      employeeName: person?.fullName ?? employment.employeeCode,
      startDate: input.startDate,
      endDate: input.endDate,
      daysCount,
      reason: `${kindLabel}${(input.reason ?? '').trim() || 'Solicitud desde Portal del Empleado'}`,
      status: 'pendiente',
      balanceRestored: false,
      requestedByUserId: employment.id,
      requestedByName: person?.fullName ?? employment.employeeCode,
      approvedByUserId: null,
      approvedByName: null,
      decidedAt: null,
      createdAt: now,
    };
    requests.unshift(request);

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: session.branchId,
      actorUserId: employment.id,
      actorName: employment.employeeCode,
      action: 'hr.portal.leave_requested',
      targetType: 'hr_leave_request',
      targetId: request.id,
      reason: `Solicitud (${request.startDate} a ${request.endDate})`,
    });

    return { request };
  }

  createCorrectionRequest(
    portalToken: string | undefined,
    input: PortalCreateCorrectionInput,
  ) {
    const { orgId, session, employment } = this.resolvePortalSession(portalToken);
    const { db, corrections } = this.ensureCollections(orgId);
    const person = (db.hrPeopleByOrg?.[orgId] ?? []).find(
      (p) => p.id === employment.personId,
    );
    const reason = (input.reason ?? '').trim();
    if (reason.length < 3) {
      throw new BadRequestException('Explica brevemente el motivo de la corrección.');
    }

    const correction: HrPortalCorrectionRequest = {
      id: `hrcr-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId: session.branchId,
      employmentId: employment.id,
      employeeCode: employment.employeeCode,
      employeeName: person?.fullName ?? employment.employeeCode,
      attendanceEventId: input.attendanceEventId ?? null,
      workDate: input.workDate,
      requestedTime: input.requestedTime,
      kind: input.kind,
      reason,
      status: 'pendiente',
      reviewedBy: null,
      reviewedAt: null,
      reviewNote: null,
      createdAt: new Date().toISOString(),
    };
    corrections.unshift(correction);

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: session.branchId,
      actorUserId: employment.id,
      actorName: employment.employeeCode,
      action: 'hr.portal.correction_requested',
      targetType: 'hr_portal_correction',
      targetId: correction.id,
      reason: `Corrección de ${correction.kind} para ${correction.workDate} ${correction.requestedTime}`,
    });

    return { correction };
  }

  createPortalShiftSwap(
    portalToken: string | undefined,
    input: PortalCreateSwapInput,
  ) {
    const { orgId, session, employment } = this.resolvePortalSession(portalToken);
    const db = this.store.getRawDatabase();
    const assignment = (db.hrShiftAssignmentsByOrg?.[orgId] ?? []).find(
      (a) => a.id === input.shiftAssignmentId && a.employmentId === employment.id,
    );
    if (!assignment) {
      throw new NotFoundException('Turno asignado no encontrado para este colaborador.');
    }
    const targetEmp = (db.hrEmploymentsByOrg?.[orgId] ?? []).find(
      (e) => e.id === input.targetEmploymentId,
    );
    const people = db.hrPeopleByOrg?.[orgId] ?? [];
    const fromPerson = people.find((p) => p.id === employment.personId);
    const toPerson = targetEmp
      ? people.find((p) => p.id === targetEmp.personId)
      : undefined;

    if (!db.hrShiftSwapsByOrg) db.hrShiftSwapsByOrg = {};
    if (!db.hrShiftSwapsByOrg[orgId]) db.hrShiftSwapsByOrg[orgId] = [];

    const swap: HrShiftSwapRequest = {
      id: `hrsw-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId: session.branchId,
      scheduleId: assignment.scheduleId,
      assignmentId: assignment.id,
      fromEmploymentId: employment.id,
      fromEmployeeName: fromPerson?.fullName ?? employment.employeeCode,
      toEmploymentId: input.targetEmploymentId,
      toEmployeeName: toPerson?.fullName ?? targetEmp?.employeeCode ?? input.targetEmploymentId,
      reason: (input.reason ?? '').trim() || 'Solicitud de intercambio desde portal',
      status: 'pendiente',
      decidedBy: null,
      decidedAt: null,
      createdAt: new Date().toISOString(),
    };
    db.hrShiftSwapsByOrg[orgId]!.unshift(swap);

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: session.branchId,
      actorUserId: employment.id,
      actorName: employment.employeeCode,
      action: 'hr.portal.shift_swap_requested',
      targetType: 'hr_shift_swap',
      targetId: swap.id,
      reason: 'Solicitud de intercambio de turno (sin alterar horario publicado hasta aprobación)',
    });

    return { swap };
  }

  markAnnouncementRead(portalToken: string | undefined, announcementId: string) {
    const { orgId, employment } = this.resolvePortalSession(portalToken);
    const { announcements } = this.ensureCollections(orgId);
    const ann = announcements.find((a) => a.id === announcementId);
    if (!ann) throw new NotFoundException('Comunicado no encontrado.');
    if (!ann.readByEmploymentIds.includes(employment.id)) {
      ann.readByEmploymentIds.push(employment.id);
      this.store.persistAndAudit({
        organizationId: orgId,
        branchId: employment.branchId,
        actorUserId: employment.id,
        actorName: employment.employeeCode,
        action: 'hr.portal.announcement_read',
        targetType: 'hr_portal_announcement',
        targetId: ann.id,
        reason: `Comunicado leído: ${ann.title}`,
      });
    }
    return { announcement: ann };
  }

  completeCourse(portalToken: string | undefined, courseId: string) {
    const { orgId, session, employment } = this.resolvePortalSession(portalToken);
    const { courses } = this.ensureCollections(orgId);
    const course = courses.find(
      (c) => c.id === courseId && c.employmentId === employment.id,
    );
    if (!course) throw new NotFoundException('Curso asignado no encontrado.');
    course.status = 'completado';
    course.completedAt = new Date().toISOString();
    course.certificateNote = `Completado en Portal del Empleado (${employment.employeeCode})`;
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: session.branchId,
      actorUserId: employment.id,
      actorName: employment.employeeCode,
      action: 'hr.portal.course_completed',
      targetType: 'hr_portal_course',
      targetId: course.id,
      reason: `Curso completado: ${course.title}`,
    });
    return { course };
  }

  // ── 7. Administración del Portal desde /rh ───────────────────────────────

  getAdminOverview(
    session: SessionContext,
    branchId: string,
  ): PortalAdminOverviewResponse {
    this.assertAdminAccess(session, branchId);
    const orgId = session.organization.id;
    const {
      sessions,
      announcements,
      objectives,
      courses,
      corrections,
      deliveries,
    } = this.ensureCollections(orgId);

    return {
      organizationSlug: session.organization.slug,
      branchId,
      activeSessionsCount: sessions.filter(
        (s) => s.status === 'active' && s.branchId === branchId,
      ).length,
      announcements: announcements.filter(
        (a) => !a.branchId || a.branchId === branchId,
      ),
      objectives: objectives.filter((o) => o.branchId === branchId),
      courses: courses.filter((c) => c.branchId === branchId),
      corrections: corrections.filter((c) => c.branchId === branchId),
      documentDeliveries: deliveries.filter((d) => d.branchId === branchId),
      pendingStepUps: this.pendingStepUps(orgId, branchId),
    };
  }

  createAnnouncement(
    session: SessionContext,
    branchId: string,
    input: {
      title: string;
      body: string;
      priority?: 'normal' | 'importante';
      allBranches?: boolean;
    },
  ) {
    this.assertAdminAccess(session, branchId);
    const orgId = session.organization.id;
    const { announcements } = this.ensureCollections(orgId);
    const title = (input.title ?? '').trim();
    const body = (input.body ?? '').trim();
    if (!title || !body) {
      throw new BadRequestException('Captura título y mensaje del comunicado.');
    }
    const announcement: HrPortalAnnouncement = {
      id: `hrann-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId: input.allBranches ? null : branchId,
      title,
      body,
      priority: input.priority ?? 'normal',
      publishedBy: session.user.fullName,
      publishedAt: new Date().toISOString(),
      readByEmploymentIds: [],
    };
    announcements.unshift(announcement);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.portal.announcement_created',
      targetType: 'hr_portal_announcement',
      targetId: announcement.id,
      reason: `Comunicado publicado: ${title}`,
    });
    return { announcement };
  }

  createObjective(
    session: SessionContext,
    branchId: string,
    input: {
      employmentId: string;
      title: string;
      targetLabel: string;
      progressPercent?: number;
      dueDate: string;
    },
  ) {
    this.assertAdminAccess(session, branchId);
    const orgId = session.organization.id;
    const { objectives } = this.ensureCollections(orgId);
    const pct = Math.max(0, Math.min(100, Math.round(Number(input.progressPercent ?? 0))));
    const objective: HrPortalObjective = {
      id: `hrobj-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId,
      employmentId: input.employmentId,
      title: input.title.trim(),
      targetLabel: input.targetLabel.trim(),
      progressPercent: pct,
      dueDate: input.dueDate,
      status: pct >= 100 ? 'cumplido' : 'en_curso',
      createdBy: session.user.fullName,
      updatedAt: new Date().toISOString(),
    };
    objectives.unshift(objective);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.portal.objective_created',
      targetType: 'hr_portal_objective',
      targetId: objective.id,
      reason: `Objetivo asignado: ${objective.title}`,
    });
    return { objective };
  }

  assignCourse(
    session: SessionContext,
    branchId: string,
    input: {
      employmentId: string;
      title: string;
      category?: string;
      durationMinutes?: number;
    },
  ) {
    this.assertAdminAccess(session, branchId);
    const orgId = session.organization.id;
    const { courses } = this.ensureCollections(orgId);
    const course: HrPortalCourseAssignment = {
      id: `hrcrs-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId,
      employmentId: input.employmentId,
      title: input.title.trim(),
      category: input.category?.trim() || 'Operación e Higiene',
      durationMinutes: Math.max(5, Math.round(Number(input.durationMinutes ?? 30))),
      status: 'pendiente',
      completedAt: null,
      certificateNote: null,
      assignedBy: session.user.fullName,
      createdAt: new Date().toISOString(),
    };
    courses.unshift(course);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.portal.course_assigned',
      targetType: 'hr_portal_course',
      targetId: course.id,
      reason: `Curso asignado: ${course.title}`,
    });
    return { course };
  }

  reviewCorrection(
    session: SessionContext,
    branchId: string,
    correctionId: string,
    decision: 'aprobada' | 'rechazada',
    note?: string,
  ) {
    this.assertAdminAccess(session, branchId);
    const orgId = session.organization.id;
    const { corrections } = this.ensureCollections(orgId);
    const corr = corrections.find(
      (c) => c.id === correctionId && c.branchId === branchId,
    );
    if (!corr) throw new NotFoundException('Solicitud de corrección no encontrada.');
    corr.status = decision;
    corr.reviewedBy = session.user.fullName;
    corr.reviewedAt = new Date().toISOString();
    corr.reviewNote = note?.trim() || null;
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: `hr.portal.correction_${decision}`,
      targetType: 'hr_portal_correction',
      targetId: corr.id,
      reason: note?.trim() || `Corrección ${decision}`,
    });
    return { correction: corr };
  }
}
