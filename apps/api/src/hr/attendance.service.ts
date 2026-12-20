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
  AttendanceAuthMethod,
  AttendanceEventKind,
  AttendanceOverviewResponse,
  AttendanceWorkState,
  EmployeeDailyAttendanceSummary,
  HrAttendanceAdjustment,
  HrAttendanceEvent,
  HrEmployeeCredential,
  HrKioskDevice,
  HrQrChallenge,
  SessionContext,
} from '@mesa-norte/contracts';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';

export interface RegisterKioskDeviceInput {
  name: string;
  offlineAllowed?: boolean;
  offlineValidityHours?: number;
  geoRequired?: boolean;
  geoMaxAccuracyMeters?: number;
}

export interface KioskClockInput {
  employeeCode?: string;
  badgeQrToken?: string;
  pin: string;
  kind: AttendanceEventKind;
  clientEventId?: string;
  /** Solo para pruebas controladas o ajustes internos del servidor */
  overrideTimestampUtc?: string;
  geoLat?: number | null;
  geoLng?: number | null;
  geoAccuracyMeters?: number | null;
  overtimeAuthorized?: boolean;
}

export interface DynamicQrClockInput {
  challengeCode: string;
  employmentId?: string;
  kind: AttendanceEventKind;
  clientEventId?: string;
  geoLat?: number | null;
  geoLng?: number | null;
  geoAccuracyMeters?: number | null;
}

export interface OfflineQueueEventInput {
  employeeCode: string;
  pin: string;
  kind: AttendanceEventKind;
  clientEventId: string;
  offlineCapturedAt: string;
  offlineSequence: number;
  geoLat?: number | null;
  geoLng?: number | null;
  geoAccuracyMeters?: number | null;
}

export interface CreateAttendanceAdjustmentInput {
  originalEventId: string;
  correctedTimestampUtc: string;
  reason: string;
  requestedBy: string;
}

function hashPinScrypt(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `scrypt:${salt}:${derived}`;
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

function computeLockoutMs(failedAttempts: number): number {
  if (failedAttempts < 3) return 0;
  if (failedAttempts === 3) return 30_000;
  if (failedAttempts === 4) return 120_000;
  if (failedAttempts === 5) return 300_000;
  return 900_000;
}

function formatLocalTime(isoUtc: string, timezone = 'America/Mazatlan'): string {
  try {
    return new Intl.DateTimeFormat('es-MX', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(isoUtc));
  } catch {
    return isoUtc;
  }
}

export function computeAttendanceActivity(
  events: HrAttendanceEvent[],
): {
  currentState: AttendanceWorkState;
  workedMinutes: number;
  breakMinutes: number;
  workedFormatted: string;
} {
  const sorted = [...events].sort((a, b) =>
    a.serverTimestampUtc.localeCompare(b.serverTimestampUtc),
  );

  let state: AttendanceWorkState = 'fuera_de_turno';
  let workStartMs: number | null = null;
  let breakStartMs: number | null = null;
  let workedMs = 0;
  let breakMs = 0;

  for (const ev of sorted) {
    const t = Date.parse(ev.serverTimestampUtc);
    if (!Number.isFinite(t)) continue;

    if (ev.kind === 'entrada') {
      workStartMs = t;
      breakStartMs = null;
      state = 'trabajando';
    } else if (ev.kind === 'inicio_descanso') {
      if (workStartMs !== null) {
        workedMs += Math.max(0, t - workStartMs);
        workStartMs = null;
      }
      breakStartMs = t;
      state = 'descanso';
    } else if (ev.kind === 'fin_descanso') {
      if (breakStartMs !== null) {
        breakMs += Math.max(0, t - breakStartMs);
        breakStartMs = null;
      }
      workStartMs = t;
      state = 'trabajando';
    } else if (ev.kind === 'salida') {
      if (workStartMs !== null) {
        workedMs += Math.max(0, t - workStartMs);
        workStartMs = null;
      }
      if (breakStartMs !== null) {
        breakMs += Math.max(0, t - breakStartMs);
        breakStartMs = null;
      }
      state = 'fuera_de_turno';
    }
  }

  const workedMinutes = Math.round(workedMs / 60_000);
  const breakMinutes = Math.round(breakMs / 60_000);
  const hours = Math.floor(workedMinutes / 60);
  const mins = workedMinutes % 60;
  return {
    currentState: state,
    workedMinutes,
    breakMinutes,
    workedFormatted: `${hours} h ${mins} min`,
  };
}

@Injectable()
export class AttendanceService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
  ) {}

  private ensureOrgCollections(organizationId: string) {
    const db = this.store.getRawDatabase();
    db.hrKioskDevicesByOrg = db.hrKioskDevicesByOrg ?? {};
    db.hrCredentialsByOrg = db.hrCredentialsByOrg ?? {};
    db.hrPinHashesByOrg = db.hrPinHashesByOrg ?? {};
    db.hrQrChallengesByOrg = db.hrQrChallengesByOrg ?? {};
    db.hrAttendanceEventsByOrg = db.hrAttendanceEventsByOrg ?? {};
    db.hrAttendanceAdjustmentsByOrg = db.hrAttendanceAdjustmentsByOrg ?? {};

    db.hrKioskDevicesByOrg[organizationId] = db.hrKioskDevicesByOrg[organizationId] ?? [];
    db.hrCredentialsByOrg[organizationId] = db.hrCredentialsByOrg[organizationId] ?? [];
    db.hrPinHashesByOrg[organizationId] = db.hrPinHashesByOrg[organizationId] ?? {};
    db.hrQrChallengesByOrg[organizationId] = db.hrQrChallengesByOrg[organizationId] ?? [];
    db.hrAttendanceEventsByOrg[organizationId] =
      db.hrAttendanceEventsByOrg[organizationId] ?? [];
    db.hrAttendanceAdjustmentsByOrg[organizationId] =
      db.hrAttendanceAdjustmentsByOrg[organizationId] ?? [];

    return {
      db,
      devices: db.hrKioskDevicesByOrg[organizationId]!,
      credentials: db.hrCredentialsByOrg[organizationId]!,
      pinHashes: db.hrPinHashesByOrg[organizationId]!,
      challenges: db.hrQrChallengesByOrg[organizationId]!,
      events: db.hrAttendanceEventsByOrg[organizationId]!,
      adjustments: db.hrAttendanceAdjustmentsByOrg[organizationId]!,
    };
  }

  private assertAdminAccess(session: SessionContext, branchId: string): void {
    this.saas.assertModuleEnabled(session.organization.id, branchId, 'rh.asistencia');
    if (session.role !== 'owner' && session.role !== 'manager') {
      throw new ForbiddenException(
        'Solo Dueño o Gerente pueden administrar dispositivos y ajustes de asistencia.',
      );
    }
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('No tienes acceso a esta sucursal.');
    }
  }

  private findDeviceByToken(deviceToken: string): HrKioskDevice {
    const clean = (deviceToken ?? '').trim();
    if (!clean) {
      throw new UnauthorizedException('Falta el token de dispositivo quiosco autorizado.');
    }
    const db = this.store.getRawDatabase();
    for (const list of Object.values(db.hrKioskDevicesByOrg ?? {})) {
      const found = list.find((d) => d.deviceToken === clean);
      if (found) {
        if (!found.active) {
          throw new ForbiddenException('Este dispositivo quiosco fue revocado.');
        }
        return found;
      }
    }
    throw new UnauthorizedException('Dispositivo quiosco no reconocido o revocado.');
  }

  private assertAllowedTransition(
    currentState: AttendanceWorkState,
    kind: AttendanceEventKind,
  ): void {
    const allowed: Record<AttendanceWorkState, AttendanceEventKind[]> = {
      fuera_de_turno: ['entrada'],
      trabajando: ['inicio_descanso', 'salida'],
      descanso: ['fin_descanso'],
    };
    if (!allowed[currentState].includes(kind)) {
      throw new ConflictException(
        `Secuencia no permitida: estado actual «${currentState}» no admite «${kind}».`,
      );
    }
  }

  getOverview(
    session: SessionContext,
    branchId: string,
    dateParam?: string,
    requestId = 'req-att-ov',
  ): AttendanceOverviewResponse {
    this.assertAdminAccess(session, branchId);
    const orgId = session.organization.id;
    const branch = session.allowedBranches.find((b) => b.id === branchId);
    const date = (dateParam ?? '').trim() || new Date().toISOString().slice(0, 10);

    const { db, devices, credentials, events, adjustments } =
      this.ensureOrgCollections(orgId);
    const employments = (db.hrEmploymentsByOrg?.[orgId] ?? []).filter(
      (e) => e.branchId === branchId || e.assignedBranchIds.includes(branchId),
    );
    const people = db.hrPeopleByOrg?.[orgId] ?? [];

    const branchEvents = events.filter((e) => e.branchId === branchId);
    const dayEvents = branchEvents.filter((e) => e.serverTimestampUtc.startsWith(date));

    const summaries: EmployeeDailyAttendanceSummary[] = employments.map((emp) => {
      const person = people.find((p) => p.id === emp.personId);
      const empDayEvents = dayEvents.filter((e) => e.employmentId === emp.id);
      const calc = computeAttendanceActivity(empDayEvents);
      return {
        employmentId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: person?.fullName ?? emp.employeeCode,
        date,
        currentState: calc.currentState,
        workedMinutes: calc.workedMinutes,
        breakMinutes: calc.breakMinutes,
        workedFormatted: calc.workedFormatted,
        eventCount: empDayEvents.length,
        flaggedEventsCount: empDayEvents.filter((e) => e.flaggedForReview).length,
        events: empDayEvents,
      };
    });

    return {
      requestId,
      branchId,
      branchName: branch?.name ?? branchId,
      date,
      devices: devices.filter((d) => d.branchId === branchId),
      credentials: credentials.filter((c) =>
        employments.some((e) => e.id === c.employmentId),
      ),
      summaries,
      recentEvents: branchEvents.slice(0, 40),
      adjustments: adjustments.filter((a) => a.branchId === branchId).slice(0, 20),
    };
  }

  registerDevice(
    session: SessionContext,
    branchId: string,
    input: RegisterKioskDeviceInput,
  ): { device: HrKioskDevice } {
    this.assertAdminAccess(session, branchId);
    const orgId = session.organization.id;
    const { devices } = this.ensureOrgCollections(orgId);

    const name = (input.name ?? '').trim();
    if (name.length < 2) {
      throw new BadRequestException('Asigna un nombre a la tablet/quiosco (ej. Tablet Entrada).');
    }

    const now = new Date();
    const offlineAllowed = Boolean(input.offlineAllowed);
    const offlineHours = Math.max(1, Math.min(72, Number(input.offlineValidityHours ?? 12)));
    const device: HrKioskDevice = {
      id: `ksk-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId,
      name,
      deviceToken: `ksk_tok_${crypto.randomBytes(16).toString('hex')}`,
      active: true,
      offlineAllowed,
      offlineExpiresAt: offlineAllowed
        ? new Date(now.getTime() + offlineHours * 3_600_000).toISOString()
        : null,
      geoRequired: Boolean(input.geoRequired),
      geoMaxAccuracyMeters: Math.max(20, Math.round(Number(input.geoMaxAccuracyMeters ?? 150))),
      failedAttempts: 0,
      lockedUntil: null,
      createdBy: session.user.fullName,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };

    devices.unshift(device);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.kiosk_device.registered',
      targetType: 'hr_kiosk_device',
      targetId: device.id,
      reason: `Tablet checador autorizada: ${device.name}`,
    });

    return { device };
  }

  setEmployeePin(
    session: SessionContext,
    branchId: string,
    employmentId: string,
    pin: string,
  ): { credential: HrEmployeeCredential } {
    this.assertAdminAccess(session, branchId);
    const cleanPin = (pin ?? '').trim();
    if (!/^\d{4,6}$/.test(cleanPin)) {
      throw new BadRequestException('El PIN del empleado debe ser de 4 a 6 dígitos numéricos.');
    }

    const orgId = session.organization.id;
    const { db, credentials, pinHashes } = this.ensureOrgCollections(orgId);
    const emp = (db.hrEmploymentsByOrg?.[orgId] ?? []).find(
      (e) =>
        e.id === employmentId &&
        (e.branchId === branchId || e.assignedBranchIds.includes(branchId)),
    );
    if (!emp) throw new NotFoundException('Expediente no encontrado en esta sucursal.');

    const nowIso = new Date().toISOString();
    pinHashes[emp.id] = hashPinScrypt(cleanPin);

    let cred = credentials.find((c) => c.employmentId === emp.id);
    if (!cred) {
      cred = {
        id: `hrc-${Date.now().toString(36)}`,
        organizationId: orgId,
        employmentId: emp.id,
        employeeCode: emp.employeeCode,
        hasPin: true,
        badgeQrToken: `bdg_${crypto.randomBytes(12).toString('hex')}`,
        badgeRevoked: false,
        failedAttempts: 0,
        lockedUntil: null,
        updatedAt: nowIso,
      };
      credentials.unshift(cred);
    } else {
      cred.hasPin = true;
      cred.failedAttempts = 0;
      cred.lockedUntil = null;
      cred.updatedAt = nowIso;
    }

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.employee_pin.updated',
      targetType: 'hr_employment',
      targetId: emp.id,
      reason: `PIN scrypt configurado/restablecido para código ${emp.employeeCode}`,
    });

    return { credential: cred };
  }

  getKioskStatus(deviceToken: string) {
    const device = this.findDeviceByToken(deviceToken);
    this.saas.assertModuleEnabled(device.organizationId, device.branchId, 'rh.asistencia');
    const db = this.store.getRawDatabase();
    const org = db.organizations.find((o) => o.id === device.organizationId);
    const branch = db.branches.find((b) => b.id === device.branchId);
    return {
      deviceId: device.id,
      deviceName: device.name,
      organizationName: org?.name ?? 'Restia',
      branchId: device.branchId,
      branchName: branch?.name ?? 'Sucursal',
      timezone: branch?.timezone ?? 'America/Mazatlan',
      offlineAllowed: device.offlineAllowed,
      geoRequired: device.geoRequired,
      serverTimestampUtc: new Date().toISOString(),
    };
  }

  issueDynamicQrChallenge(
    deviceToken: string,
    ttlSeconds = 30,
  ): { challenge: HrQrChallenge } {
    const device = this.findDeviceByToken(deviceToken);
    this.saas.assertModuleEnabled(device.organizationId, device.branchId, 'rh.asistencia');
    const { challenges } = this.ensureOrgCollections(device.organizationId);

    const nowMs = Date.now();
    const safeTtl = Math.max(1, Math.min(30, Math.round(ttlSeconds)));
    const challenge: HrQrChallenge = {
      id: `qrc-${nowMs.toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: device.organizationId,
      branchId: device.branchId,
      deviceId: device.id,
      challengeCode: `RST-QR-${crypto.randomBytes(12).toString('hex').toUpperCase()}`,
      issuedAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + safeTtl * 1000).toISOString(),
      usedByEmploymentIds: [],
    };

    // Mantener retos recientes acotados
    challenges.unshift(challenge);
    if (challenges.length > 50) {
      challenges.splice(50);
    }
    this.store.persistAndAudit();
    return { challenge };
  }

  clockByKioskPin(
    deviceToken: string,
    input: KioskClockInput,
  ): {
    event: HrAttendanceEvent;
    duplicateIgnored: boolean;
    summary: EmployeeDailyAttendanceSummary;
  } {
    const device = this.findDeviceByToken(deviceToken);
    this.saas.assertModuleEnabled(device.organizationId, device.branchId, 'rh.asistencia');

    const nowMs = Date.now();
    if (device.lockedUntil && Date.parse(device.lockedUntil) > nowMs) {
      throw new ForbiddenException(
        'Dispositivo temporalmente bloqueado por múltiples intentos fallidos. Espera unos segundos.',
      );
    }

    const pin = (input.pin ?? '').trim();
    if (!pin) {
      throw new BadRequestException(
        'El código de empleado nunca basta por sí solo: ingresa tu PIN individual.',
      );
    }

    const orgId = device.organizationId;
    const { db, credentials, pinHashes, events } = this.ensureOrgCollections(orgId);

    // Buscar credencial por badgeQrToken o por employeeCode
    let cred: HrEmployeeCredential | undefined;
    let authMethod: AttendanceAuthMethod = 'pin_kiosk';
    if (input.badgeQrToken?.trim()) {
      cred = credentials.find((c) => c.badgeQrToken === input.badgeQrToken?.trim());
      if (cred?.badgeRevoked) {
        throw new ForbiddenException('Credencial QR revocada. Solicita reposición a gerencia.');
      }
      authMethod = 'badge_qr_pin';
    } else if (input.employeeCode?.trim()) {
      const code = input.employeeCode.trim().toUpperCase();
      cred = credentials.find((c) => c.employeeCode.toUpperCase() === code);
    }

    if (!cred || !pinHashes[cred.employmentId]) {
      device.failedAttempts += 1;
      const devLock = computeLockoutMs(device.failedAttempts);
      if (devLock > 0) device.lockedUntil = new Date(nowMs + devLock).toISOString();
      this.store.persistAndAudit();
      throw new UnauthorizedException('Código de empleado o PIN incorrecto.');
    }

    if (cred.lockedUntil && Date.parse(cred.lockedUntil) > nowMs) {
      throw new ForbiddenException(
        'Cuenta bloqueada temporalmente por intentos fallidos de PIN. Solicita apoyo supervisado o espera.',
      );
    }

    if (!verifyPinScrypt(pin, pinHashes[cred.employmentId]!)) {
      cred.failedAttempts += 1;
      device.failedAttempts += 1;
      const credLock = computeLockoutMs(cred.failedAttempts);
      const devLock = computeLockoutMs(device.failedAttempts);
      if (credLock > 0) cred.lockedUntil = new Date(nowMs + credLock).toISOString();
      if (devLock > 0) device.lockedUntil = new Date(nowMs + devLock).toISOString();
      this.store.persistAndAudit();
      throw new UnauthorizedException('Código de empleado o PIN incorrecto.');
    }

    // Restablecer contadores tras autenticación válida
    cred.failedAttempts = 0;
    cred.lockedUntil = null;
    device.failedAttempts = 0;
    device.lockedUntil = null;

    const emp = (db.hrEmploymentsByOrg?.[orgId] ?? []).find(
      (e) => e.id === cred!.employmentId,
    );
    if (!emp || emp.status === 'baja') {
      throw new ForbiddenException(
        'El colaborador se encuentra dado de baja y no puede registrar asistencia.',
      );
    }

    // Geolocalización opcional si el dispositivo la exige
    if (device.geoRequired) {
      if (
        typeof input.geoAccuracyMeters !== 'number' ||
        input.geoAccuracyMeters > device.geoMaxAccuracyMeters
      ) {
        throw new BadRequestException(
          `La precisión de ubicación supera el límite (${device.geoMaxAccuracyMeters} m). Usa autorización supervisada.`,
        );
      }
    }

    return this.recordAttendanceEventInternal({
      organizationId: orgId,
      branchId: device.branchId,
      employmentId: emp.id,
      deviceId: device.id,
      kind: input.kind,
      authMethod,
      clientEventId:
        input.clientEventId?.trim() ||
        `ksk-${emp.id}-${input.kind}-${Date.now().toString(36)}`,
      timestampUtc: input.overrideTimestampUtc || new Date().toISOString(),
      offlineCapturedAt: null,
      offlineSequence: null,
      flaggedForReview: false,
      flagReason: null,
      geoLat: input.geoLat ?? null,
      geoLng: input.geoLng ?? null,
      geoAccuracyMeters: input.geoAccuracyMeters ?? null,
      overtimeAuthorized: Boolean(input.overtimeAuthorized),
      existingEvents: events,
    });
  }

  clockByDynamicQr(
    session: SessionContext,
    input: DynamicQrClockInput,
  ): {
    event: HrAttendanceEvent;
    duplicateIgnored: boolean;
    summary: EmployeeDailyAttendanceSummary;
  } {
    const orgId = session.organization.id;
    const { db, challenges, events } = this.ensureOrgCollections(orgId);

    const code = (input.challengeCode ?? '').trim();
    const challenge = challenges.find((c) => c.challengeCode === code);
    if (!challenge) {
      throw new NotFoundException('Código QR dinámico inválido o de otra empresa.');
    }

    this.saas.assertModuleEnabled(orgId, challenge.branchId, 'rh.asistencia');

    if (Date.now() > Date.parse(challenge.expiresAt)) {
      throw new ForbiddenException(
        'Código QR caducado (vigencia máxima 30 s). Escanea el nuevo QR en la tablet.',
      );
    }

    const employments = db.hrEmploymentsByOrg?.[orgId] ?? [];
    const people = db.hrPeopleByOrg?.[orgId] ?? [];

    let emp = input.employmentId
      ? employments.find((e) => e.id === input.employmentId)
      : undefined;
    if (!emp) {
      const linkedPerson = people.find(
        (p) =>
          p.email?.toLowerCase() === session.user.email.toLowerCase(),
      );
      if (linkedPerson) {
        emp = employments.find((e) => e.personId === linkedPerson.id);
      }
    }
    if (!emp || emp.status === 'baja') {
      throw new ForbiddenException('Colaborador no activo para registrar asistencia.');
    }

    if (challenge.usedByEmploymentIds.includes(emp.id)) {
      throw new ConflictException(
        'Ya utilizaste este QR dinámico. Espera el siguiente reto de 30 segundos.',
      );
    }

    const res = this.recordAttendanceEventInternal({
      organizationId: orgId,
      branchId: challenge.branchId,
      employmentId: emp.id,
      deviceId: challenge.deviceId,
      kind: input.kind,
      authMethod: 'dynamic_qr',
      clientEventId:
        input.clientEventId?.trim() || `qr-${challenge.id}-${emp.id}`,
      timestampUtc: new Date().toISOString(),
      offlineCapturedAt: null,
      offlineSequence: null,
      flaggedForReview: false,
      flagReason: null,
      geoLat: input.geoLat ?? null,
      geoLng: input.geoLng ?? null,
      geoAccuracyMeters: input.geoAccuracyMeters ?? null,
      overtimeAuthorized: false,
      existingEvents: events,
    });

    if (!res.duplicateIgnored) {
      challenge.usedByEmploymentIds.push(emp.id);
      this.store.persistAndAudit();
    }

    return res;
  }

  syncOfflineQueue(
    deviceToken: string,
    queue: OfflineQueueEventInput[],
  ): {
    synced: number;
    deduplicated: number;
    flagged: number;
    rejected: Array<{ clientEventId: string; reason: string }>;
  } {
    const device = this.findDeviceByToken(deviceToken);
    this.saas.assertModuleEnabled(device.organizationId, device.branchId, 'rh.asistencia');

    if (!device.offlineAllowed) {
      throw new ForbiddenException('Este dispositivo no está autorizado para cola offline.');
    }
    if (device.offlineExpiresAt && Date.now() > Date.parse(device.offlineExpiresAt)) {
      throw new ForbiddenException('La vigencia offline de este dispositivo expiró.');
    }

    const orgId = device.organizationId;
    const { db, credentials, pinHashes, events } = this.ensureOrgCollections(orgId);
    const ordered = [...(queue ?? [])].sort(
      (a, b) => (a.offlineSequence ?? 0) - (b.offlineSequence ?? 0),
    );

    let synced = 0;
    let deduplicated = 0;
    let flagged = 0;
    const rejected: Array<{ clientEventId: string; reason: string }> = [];

    for (const item of ordered) {
      try {
        const existing = events.find((e) => e.clientEventId === item.clientEventId);
        if (existing) {
          deduplicated += 1;
          continue;
        }

        const cred = credentials.find(
          (c) => c.employeeCode.toUpperCase() === item.employeeCode.trim().toUpperCase(),
        );
        if (
          !cred ||
          !pinHashes[cred.employmentId] ||
          !verifyPinScrypt(item.pin, pinHashes[cred.employmentId]!)
        ) {
          rejected.push({
            clientEventId: item.clientEventId,
            reason: 'Identidad/PIN inválido: requiere incidencia manual pendiente.',
          });
          continue;
        }

        const emp = (db.hrEmploymentsByOrg?.[orgId] ?? []).find(
          (e) => e.id === cred.employmentId,
        );
        if (!emp || emp.status === 'baja') {
          rejected.push({
            clientEventId: item.clientEventId,
            reason: 'Colaborador dado de baja.',
          });
          continue;
        }

        const capturedMs = Date.parse(item.offlineCapturedAt);
        const nowMs = Date.now();
        let flaggedForReview = false;
        let flagReason: string | null = null;
        if (!Number.isFinite(capturedMs)) {
          flaggedForReview = true;
          flagReason = 'Hora de equipo offline inválida.';
        } else if (capturedMs > nowMs + 5 * 60_000) {
          flaggedForReview = true;
          flagReason = 'Posible alteración de reloj local (hora futura > 5 min).';
        } else if (nowMs - capturedMs > 48 * 3_600_000) {
          flaggedForReview = true;
          flagReason = 'Evento offline con más de 48 h de atraso.';
        }

        const effectiveTs = Number.isFinite(capturedMs)
          ? new Date(capturedMs).toISOString()
          : new Date().toISOString();

        const res = this.recordAttendanceEventInternal({
          organizationId: orgId,
          branchId: device.branchId,
          employmentId: emp.id,
          deviceId: device.id,
          kind: item.kind,
          authMethod: 'offline_queue',
          clientEventId: item.clientEventId,
          timestampUtc: effectiveTs,
          offlineCapturedAt: item.offlineCapturedAt,
          offlineSequence: item.offlineSequence,
          flaggedForReview,
          flagReason,
          geoLat: item.geoLat ?? null,
          geoLng: item.geoLng ?? null,
          geoAccuracyMeters: item.geoAccuracyMeters ?? null,
          overtimeAuthorized: false,
          existingEvents: events,
          allowOutOfSequenceFlag: true,
        });

        if (res.duplicateIgnored) {
          deduplicated += 1;
        } else {
          synced += 1;
          if (res.event.flaggedForReview) flagged += 1;
        }
      } catch (err) {
        rejected.push({
          clientEventId: item.clientEventId,
          reason: err instanceof Error ? err.message : 'Error al sincronizar evento.',
        });
      }
    }

    return { synced, deduplicated, flagged, rejected };
  }

  createAdjustment(
    session: SessionContext,
    branchId: string,
    input: CreateAttendanceAdjustmentInput,
  ): { adjustment: HrAttendanceAdjustment } {
    this.assertAdminAccess(session, branchId);
    const orgId = session.organization.id;
    const { events, adjustments } = this.ensureOrgCollections(orgId);

    const original = events.find(
      (e) => e.id === input.originalEventId && e.branchId === branchId,
    );
    if (!original) throw new NotFoundException('Evento original de asistencia no encontrado.');
    if (!(input.reason ?? '').trim() || input.reason.trim().length < 3) {
      throw new BadRequestException('Captura un motivo documentado para el ajuste.');
    }

    const adjustment: HrAttendanceAdjustment = {
      id: `hra-${Date.now().toString(36)}`,
      organizationId: orgId,
      branchId,
      originalEventId: original.id,
      employmentId: original.employmentId,
      correctedTimestampUtc: input.correctedTimestampUtc,
      reason: input.reason.trim(),
      requestedBy: (input.requestedBy ?? '').trim() || session.user.fullName,
      approvedBy: session.user.fullName,
      createdAt: new Date().toISOString(),
    };

    adjustments.unshift(adjustment);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'hr.attendance.adjusted',
      targetType: 'hr_attendance_event',
      targetId: original.id,
      reason: `Ajuste documentado sobre evento ${original.id} (original inmutable).`,
    });

    return { adjustment };
  }

  private recordAttendanceEventInternal(params: {
    organizationId: string;
    branchId: string;
    employmentId: string;
    deviceId: string | null;
    kind: AttendanceEventKind;
    authMethod: AttendanceAuthMethod;
    clientEventId: string;
    timestampUtc: string;
    offlineCapturedAt: string | null;
    offlineSequence: number | null;
    flaggedForReview: boolean;
    flagReason: string | null;
    geoLat: number | null;
    geoLng: number | null;
    geoAccuracyMeters: number | null;
    overtimeAuthorized: boolean;
    existingEvents: HrAttendanceEvent[];
    allowOutOfSequenceFlag?: boolean;
  }): {
    event: HrAttendanceEvent;
    duplicateIgnored: boolean;
    summary: EmployeeDailyAttendanceSummary;
  } {
    const db = this.store.getRawDatabase();
    const emp = (db.hrEmploymentsByOrg?.[params.organizationId] ?? []).find(
      (e) => e.id === params.employmentId,
    );
    const person = emp
      ? (db.hrPeopleByOrg?.[params.organizationId] ?? []).find((p) => p.id === emp.personId)
      : null;
    const branch = db.branches.find((b) => b.id === params.branchId);
    const date = params.timestampUtc.slice(0, 10);

    // 1. Idempotencia estricta por clientEventId
    const dup = params.existingEvents.find(
      (e) => e.clientEventId === params.clientEventId,
    );
    if (dup) {
      const empDayEvents = params.existingEvents.filter(
        (e) => e.employmentId === dup.employmentId && e.serverTimestampUtc.startsWith(date),
      );
      const calc = computeAttendanceActivity(empDayEvents);
      return {
        event: dup,
        duplicateIgnored: true,
        summary: {
          employmentId: dup.employmentId,
          employeeCode: dup.employeeCode,
          employeeName: dup.employeeName,
          date,
          ...calc,
          eventCount: empDayEvents.length,
          flaggedEventsCount: empDayEvents.filter((e) => e.flaggedForReview).length,
          events: empDayEvents,
        },
      };
    }

    // 2. Validar secuencia de estados del día
    const empDayEvents = params.existingEvents.filter(
      (e) => e.employmentId === params.employmentId && e.serverTimestampUtc.startsWith(date),
    );
    const prevCalc = computeAttendanceActivity(empDayEvents);
    let flaggedForReview = params.flaggedForReview;
    let flagReason = params.flagReason;
    try {
      this.assertAllowedTransition(prevCalc.currentState, params.kind);
    } catch (err) {
      if (params.allowOutOfSequenceFlag) {
        flaggedForReview = true;
        flagReason =
          flagReason ||
          (err instanceof Error ? err.message : 'Conflicto de secuencia offline.');
      } else {
        throw err;
      }
    }

    const ev: HrAttendanceEvent = {
      id: `hae-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: params.organizationId,
      branchId: params.branchId,
      employmentId: params.employmentId,
      employeeCode: emp?.employeeCode ?? '—',
      employeeName: person?.fullName ?? emp?.employeeCode ?? 'Colaborador',
      deviceId: params.deviceId,
      kind: params.kind,
      authMethod: params.authMethod,
      clientEventId: params.clientEventId,
      serverTimestampUtc: params.timestampUtc,
      branchLocalTime: formatLocalTime(params.timestampUtc, branch?.timezone),
      offlineCapturedAt: params.offlineCapturedAt,
      offlineSequence: params.offlineSequence,
      flaggedForReview,
      flagReason,
      geoLat: params.geoLat,
      geoLng: params.geoLng,
      geoAccuracyMeters: params.geoAccuracyMeters,
      overtimeAuthorized: params.overtimeAuthorized,
      createdAt: new Date().toISOString(),
    };

    params.existingEvents.unshift(ev);
    this.store.persistAndAudit({
      organizationId: params.organizationId,
      branchId: params.branchId,
      actorUserId: params.employmentId,
      actorName: ev.employeeCode,
      action: `hr.attendance.${params.kind}`,
      targetType: 'hr_attendance_event',
      targetId: ev.id,
      reason: `Marcación ${params.kind} vía ${params.authMethod} (${ev.employeeCode})`,
    });

    const updatedDayEvents = [...empDayEvents, ev];
    const nextCalc = computeAttendanceActivity(updatedDayEvents);
    return {
      event: ev,
      duplicateIgnored: false,
      summary: {
        employmentId: ev.employmentId,
        employeeCode: ev.employeeCode,
        employeeName: ev.employeeName,
        date,
        ...nextCalc,
        eventCount: updatedDayEvents.length,
        flaggedEventsCount: updatedDayEvents.filter((e) => e.flaggedForReview).length,
        events: updatedDayEvents,
      },
    };
  }
}
