import {
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import { createClerkClient, verifyToken as verifyClerkJwt } from '@clerk/backend';
import {
  resolveMemberAllowedViews,
  resolveOperationalProfile,
  sessionHasAction,
  type OperationalActionKey,
  type SessionContext,
} from '@mesa-norte/contracts';
import { testShortcutsAllowed } from '../common/runtime-env';
import { TenantStoreService } from '../store/tenant-store.service';

const LOCAL_TOKEN_SECRET = 'mesa-norte-local-test-secret-phase02';
/** Valores publicados en el repositorio: nunca sirven para firmar sesiones reales. */
const PUBLIC_TOKEN_SECRETS = [LOCAL_TOKEN_SECRET, 'dev_local_only_not_for_prod'];

function resolveTokenSecret(): string {
  const configured = process.env.AUTH_TOKEN_SECRET?.trim() ?? '';
  if (testShortcutsAllowed()) return configured || LOCAL_TOKEN_SECRET;
  if (configured && !PUBLIC_TOKEN_SECRETS.includes(configured)) return configured;
  console.error(
    'AUTH_TOKEN_SECRET falta o usa un valor público. Se usará una clave aleatoria temporal: las sesiones se cerrarán en cada reinicio.',
  );
  return crypto.randomBytes(32).toString('hex');
}

interface TokenPayload {
  membershipId: string;
  userId: string;
  organizationId: string;
  /** Última renovación (ms) */
  iat: number;
  /** Inicio de sesión original (ms); se conserva al renovar. Los tokens antiguos no lo traen. */
  auth?: number;
}

const HOUR_MS = 60 * 60 * 1000;
/** Cubre los días de descanso sin obligar a entrar cada mañana en las tabletas */
export const SESSION_IDLE_MS = 72 * HOUR_MS;
export const SESSION_MAX_MS = 30 * 24 * HOUR_MS;
const SESSION_RENEW_AFTER_MS = HOUR_MS;

/** El navegador usa este código para distinguir una sesión inválida de otros 401 (ej. PIN) */
function sessionExpired(message: string): UnauthorizedException {
  return new UnauthorizedException({ code: 'SESSION_EXPIRED', message });
}

@Injectable()
export class AuthService {
  private readonly secret: string;
  readonly provider: 'local_test_adapter' | 'clerk';
  /** Intentos fallidos de PIN de gerencia por empleado que lo solicita */
  private readonly approvalFailures = new Map<string, { count: number; lockedUntil: number }>();

  constructor(@Inject(TenantStoreService) private readonly store: TenantStoreService) {
    this.provider =
      process.env.AUTH_PROVIDER === 'clerk' && Boolean(process.env.CLERK_SECRET_KEY)
        ? 'clerk'
        : 'local_test_adapter';
    this.secret = resolveTokenSecret();
  }

  private signPayload(payload: TokenPayload): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.secret)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  private verifyToken(token: string): TokenPayload {
    const parts = token.split('.');
    if (parts.length !== 2) {
      throw sessionExpired('Token de sesión inválido.');
    }
    const [encoded, sig] = parts;
    if (!encoded || !sig) {
      throw sessionExpired('Token de sesión incompleto.');
    }
    const expectedSig = crypto
      .createHmac('sha256', this.secret)
      .update(encoded)
      .digest('base64url');

    const given = Buffer.from(sig);
    const expected = Buffer.from(expectedSig);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
      throw sessionExpired('Tu sesión ya no es válida. Inicia sesión de nuevo.');
    }

    try {
      return JSON.parse(
        Buffer.from(encoded, 'base64url').toString('utf8'),
      ) as TokenPayload;
    } catch {
      throw sessionExpired('Contenido de sesión corrupto.');
    }
  }

  private startSession(membership: {
    membershipId: string;
    userId: string;
    organizationId: string;
  }): string {
    const now = Date.now();
    return this.signPayload({
      membershipId: membership.membershipId,
      userId: membership.userId,
      organizationId: membership.organizationId,
      iat: now,
      auth: now,
    });
  }

  private assertSessionAlive(payload: TokenPayload): void {
    const now = Date.now();
    const startedAt = payload.auth ?? payload.iat;
    if (
      !Number.isFinite(payload.iat) ||
      !Number.isFinite(startedAt) ||
      now - payload.iat > SESSION_IDLE_MS ||
      now - startedAt > SESSION_MAX_MS
    ) {
      throw sessionExpired('Tu sesión caducó. Inicia sesión de nuevo.');
    }
    const membership = this.store.findMembershipById(payload.membershipId);
    // Un acceso revocado se informa como tal (403) en buildLiveSession
    if (
      membership?.status === 'active' &&
      membership.sessionsValidAfter &&
      startedAt < Date.parse(membership.sessionsValidAfter)
    ) {
      throw sessionExpired('Un encargado cerró esta sesión. Inicia sesión de nuevo.');
    }
  }

  /** Token nuevo si la sesión sigue viva y lleva más de una hora sin renovarse; si no, null. */
  renewToken(authHeader?: string): string | null {
    if (!authHeader?.startsWith('Bearer ')) return null;
    try {
      const payload = this.verifyToken(authHeader.slice('Bearer '.length).trim());
      if (Date.now() - payload.iat < SESSION_RENEW_AFTER_MS) return null;
      this.assertSessionAlive(payload);
      this.buildLiveSession(payload.membershipId);
      return this.signPayload({
        ...payload,
        iat: Date.now(),
        auth: payload.auth ?? payload.iat,
      });
    } catch {
      return null;
    }
  }

  assertPasswordlessLoginAllowed(): void {
    if (!testShortcutsAllowed()) {
      throw new ForbiddenException(
        'El acceso solo con correo está desactivado. Inicia sesión con tu cuenta y contraseña.',
      );
    }
  }

  loginByEmail(email: string): { token: string; session: SessionContext } {
    this.assertPasswordlessLoginAllowed();
    const membership = this.store.findMembershipByEmail(email);
    if (!membership) {
      throw new UnauthorizedException('No existe una cuenta de prueba con ese correo.');
    }
    if (membership.status !== 'active') {
      throw new ForbiddenException(
        'Tu acceso a esta empresa fue revocado por un administrador.',
      );
    }

    const session = this.buildLiveSession(membership.membershipId);
    const token = this.startSession(membership);

    return { token, session };
  }

  async exchangeClerkToken(
    authHeader?: string,
  ): Promise<{ token: string; session: SessionContext }> {
    const secretKey = process.env.CLERK_SECRET_KEY;
    if (!secretKey) {
      throw new UnauthorizedException(
        'CLERK_SECRET_KEY no está configurada en el servidor API.',
      );
    }
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Falta el token de sesión de Clerk.');
    }

    const clerkJwt = authHeader.slice('Bearer '.length).trim();
    let sub: string;
    let clerkSessionId: string | undefined;
    try {
      const verified = await verifyClerkJwt(clerkJwt, { secretKey });
      sub = verified.sub;
      clerkSessionId = verified.sid;
    } catch {
      throw new UnauthorizedException('Token de Clerk inválido o expirado.');
    }

    const clerk = createClerkClient({ secretKey });
    const clerkUser = await clerk.users.getUser(sub);
    const primaryEmail =
      clerkUser.emailAddresses.find((e) => e.id === clerkUser.primaryEmailAddressId)
        ?.emailAddress ?? clerkUser.emailAddresses[0]?.emailAddress;

    if (!primaryEmail) {
      throw new UnauthorizedException(
        'La cuenta de Clerk no tiene un correo electrónico verificado.',
      );
    }

    const fullName =
      [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(' ').trim() ||
      clerkUser.username ||
      primaryEmail.split('@')[0] ||
      'Usuario';

    const membership = this.store.ensureClerkMembership(primaryEmail, fullName);
    if (!membership) {
      throw new UnauthorizedException('No se pudo vincular el usuario a una organización.');
    }
    if (membership.status !== 'active') {
      throw new ForbiddenException(
        'Tu acceso a esta empresa fue revocado por un administrador.',
      );
    }

    // Un dispositivo cerrado a distancia conserva su sesión de Clerk: no debe volver a entrar con ella
    const validAfter = this.store.findMembershipById(membership.membershipId)?.sessionsValidAfter;
    if (validAfter) {
      const startedAt = clerkSessionId
        ? (await clerk.sessions.getSession(clerkSessionId)).createdAt
        : 0;
      if (startedAt < Date.parse(validAfter)) {
        throw new UnauthorizedException({
          code: 'SESSION_CLOSED',
          message: 'Un encargado cerró esta sesión. Inicia sesión de nuevo.',
        });
      }
    }

    const session = this.buildLiveSession(membership.membershipId);
    const token = this.startSession(membership);

    return { token, session };
  }

  authenticateHeader(authHeader?: string): SessionContext {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException(
        'Se requiere una sesión autenticada para acceder a este recurso.',
      );
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const payload = this.verifyToken(token);
    this.assertSessionAlive(payload);
    return this.buildLiveSession(payload.membershipId);
  }

  /** Sesión del dueño para lo que pide desde su WhatsApp comprobado; null si no tiene acceso */
  ownerSession(organizationId: string, branchId: string): SessionContext | null {
    const owner = this.store
      .getRawDatabase()
      .memberships.find(
        (m) => m.organizationId === organizationId && m.role === 'owner' && m.status === 'active',
      );
    if (!owner) return null;
    const session = this.buildLiveSession(owner.membershipId);
    return session.allowedBranches.some((b) => b.id === branchId) ? session : null;
  }

  private buildLiveSession(membershipId: string): SessionContext {
    const membership = this.store.findMembershipById(membershipId);
    if (!membership) {
      throw sessionExpired('La membresía de esta sesión ya no existe.');
    }
    if (membership.status !== 'active') {
      throw new ForbiddenException(
        'Tu acceso a esta empresa fue revocado. Solicita reactivación a tu gerente.',
      );
    }

    const org = this.store.findOrganizationById(membership.organizationId);
    if (!org) {
      throw new UnauthorizedException('Organización no encontrada.');
    }

    const allowedBranches = this.store.getBranchesForMembership(
      org.id,
      membership.role,
      membership.branchIds,
    );
    const onboarding = this.store.getOnboarding(org.id);
    const operationalProfile = resolveOperationalProfile(
      membership.role,
      membership.operationalProfile,
    );

    const todayIso = new Date().toISOString().slice(0, 10);
    if (operationalProfile.validFrom && todayIso < operationalProfile.validFrom) {
      throw new ForbiddenException(
        'Tu perfil operativo aún no entra en vigencia. Consulta a tu encargado.',
      );
    }
    if (operationalProfile.validUntil && todayIso > operationalProfile.validUntil) {
      throw new ForbiddenException(
        'La vigencia de tu acceso operativo expiró. Solicita renovación a tu encargado.',
      );
    }

    return {
      authProvider: this.provider,
      user: {
        id: membership.userId,
        email: membership.email,
        fullName: membership.fullName,
      },
      organization: org,
      role: membership.role,
      allowedBranches,
      allowedViews: resolveMemberAllowedViews(
        membership.role,
        membership.allowedViews,
        operationalProfile,
      ),
      operationalProfile,
      deviceCode: membership.deviceCode ?? null,
      onboardingCompleted: Boolean(onboarding.completedAt),
    };
  }

  switchEmployeeByPin(
    currentSession: SessionContext,
    input: { identifier: string; pin: string; deviceLabel?: string },
  ): { token: string; session: SessionContext } {
    try {
      const { membershipId } = this.store.verifyOperationalPinSwitch(
        currentSession.organization.id,
        input.identifier,
        input.pin,
        {
          userId: currentSession.user.id,
          fullName: currentSession.user.fullName,
        },
        input.deviceLabel,
      );
      const session = this.buildLiveSession(membershipId);
      const membership = this.store.findMembershipById(membershipId);
      if (!membership) {
        throw new UnauthorizedException('Membresía no encontrada tras cambio por PIN.');
      }
      const token = this.startSession(membership);
      return { token, session };
    } catch (err) {
      if (err instanceof ForbiddenException || err instanceof UnauthorizedException) {
        throw err;
      }
      throw new UnauthorizedException(
        err instanceof Error ? err.message : 'No se pudo cambiar de empleado.',
      );
    }
  }

  hasOperationalAction(session: SessionContext, action: OperationalActionKey): boolean {
    return sessionHasAction(session, action);
  }

  /**
   * Autoriza una acción protegida y devuelve el nombre de quien la autorizó.
   * Pasa quien ya tiene el permiso; los demás necesitan el PIN de un Dueño/Gerente
   * activo, con acceso a la sucursal y con ese mismo permiso.
   */
  authorizeProtectedAction(
    session: SessionContext,
    branchId: string,
    action: OperationalActionKey | 'caja.reembolsar',
    pin?: string,
  ): string {
    const canAuthorize = (candidate: SessionContext) =>
      action === 'caja.reembolsar'
        ? candidate.role === 'owner' || candidate.role === 'manager'
        : this.hasOperationalAction(candidate, action);

    if (canAuthorize(session)) return session.user.fullName;

    const cleanPin = typeof pin === 'string' ? pin.trim() : '';
    if (!cleanPin) {
      throw new ForbiddenException('Esta operación requiere el PIN de un Gerente o Dueño.');
    }

    const failureKey = `${session.organization.id}:${session.user.id}`;
    const failures = this.approvalFailures.get(failureKey) ?? { count: 0, lockedUntil: 0 };
    if (failures.lockedUntil > Date.now()) {
      throw new ForbiddenException(
        'PIN bloqueado por intentos fallidos. Espera 5 minutos o pide a un Gerente que lo haga desde su cuenta.',
      );
    }

    for (const member of this.store.listOrganizationMembers(session.organization.id)) {
      if (member.role !== 'owner' && member.role !== 'manager') continue;
      if (!this.store.matchesApprovalPin(member.membershipId, cleanPin)) continue;
      let approver: SessionContext;
      try {
        approver = this.buildLiveSession(member.membershipId);
      } catch {
        continue; // Acceso revocado o fuera de vigencia
      }
      if (!approver.allowedBranches.some((b) => b.id === branchId)) continue;
      if (!canAuthorize(approver)) continue;
      this.approvalFailures.delete(failureKey);
      return approver.user.fullName;
    }

    const count = failures.count + 1;
    const locked = count >= 5;
    this.approvalFailures.set(failureKey, {
      count: locked ? 0 : count,
      lockedUntil: locked ? Date.now() + 5 * 60 * 1000 : 0,
    });
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'auth.approval_pin_failed',
      targetType: 'membership',
      targetId: session.user.id,
      reason: `PIN de gerencia incorrecto para «${action}»${locked ? ' · bloqueado 5 minutos' : ''}`,
    });
    throw new ForbiddenException(
      'PIN de gerencia incorrecto o sin configurar. El Dueño o Gerente lo asigna en Configuración → Equipo.',
    );
  }

  assertOperationalAction(
    session: SessionContext,
    action: OperationalActionKey,
  ): void {
    if (!this.hasOperationalAction(session, action)) {
      throw new ForbiddenException(
        `Tu perfil operativo (${session.operationalProfile?.profileKey ?? session.role}) no tiene permiso para esta acción.`,
      );
    }
  }
}
