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
  type OperationalActionKey,
  type SessionContext,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';

interface TokenPayload {
  membershipId: string;
  userId: string;
  organizationId: string;
  iat: number;
}

@Injectable()
export class AuthService {
  private readonly secret: string;
  readonly provider: 'local_test_adapter' | 'clerk';

  constructor(@Inject(TenantStoreService) private readonly store: TenantStoreService) {
    this.provider =
      process.env.AUTH_PROVIDER === 'clerk' && Boolean(process.env.CLERK_SECRET_KEY)
        ? 'clerk'
        : 'local_test_adapter';
    this.secret =
      process.env.AUTH_TOKEN_SECRET || 'mesa-norte-local-test-secret-phase02';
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
      throw new UnauthorizedException('Token de sesión inválido.');
    }
    const [encoded, sig] = parts;
    if (!encoded || !sig) {
      throw new UnauthorizedException('Token de sesión incompleto.');
    }
    const expectedSig = crypto
      .createHmac('sha256', this.secret)
      .update(encoded)
      .digest('base64url');

    if (sig !== expectedSig) {
      throw new UnauthorizedException('Firma de sesión no válida.');
    }

    try {
      return JSON.parse(
        Buffer.from(encoded, 'base64url').toString('utf8'),
      ) as TokenPayload;
    } catch {
      throw new UnauthorizedException('Contenido de sesión corrupto.');
    }
  }

  loginByEmail(email: string): { token: string; session: SessionContext } {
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
    const token = this.signPayload({
      membershipId: membership.membershipId,
      userId: membership.userId,
      organizationId: membership.organizationId,
      iat: Date.now(),
    });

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
    try {
      const verified = await verifyClerkJwt(clerkJwt, { secretKey });
      sub = verified.sub;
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

    const session = this.buildLiveSession(membership.membershipId);
    const token = this.signPayload({
      membershipId: membership.membershipId,
      userId: membership.userId,
      organizationId: membership.organizationId,
      iat: Date.now(),
    });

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
    return this.buildLiveSession(payload.membershipId);
  }

  private buildLiveSession(membershipId: string): SessionContext {
    const membership = this.store.findMembershipById(membershipId);
    if (!membership) {
      throw new UnauthorizedException('La membresía de esta sesión ya no existe.');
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
      allowedViews: resolveMemberAllowedViews(membership.role, membership.allowedViews),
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
      const token = this.signPayload({
        membershipId: membership.membershipId,
        userId: membership.userId,
        organizationId: membership.organizationId,
        iat: Date.now(),
      });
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

  assertOperationalAction(
    session: SessionContext,
    action: OperationalActionKey,
  ): void {
    if (session.role === 'owner') return;
    const allowed = session.operationalProfile?.allowedActions ?? [];
    if (!allowed.includes(action)) {
      throw new ForbiddenException(
        `Tu perfil operativo (${session.operationalProfile?.profileKey ?? session.role}) no tiene permiso para esta acción.`,
      );
    }
  }
}
