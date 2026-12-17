import {
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import type { SessionContext } from '@mesa-norte/contracts';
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
      onboardingCompleted: Boolean(onboarding.completedAt),
    };
  }
}
