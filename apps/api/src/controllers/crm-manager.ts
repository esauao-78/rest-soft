import { ForbiddenException } from '@nestjs/common';
import type { SessionContext } from '@mesa-norte/contracts';
import type { AuthService } from '../auth/auth.service';
import type { SaasBillingService } from '../saas/saas-billing.service';

export const canUseMarketing = (session: SessionContext): boolean =>
  session.role === 'owner' ||
  session.role === 'manager' ||
  Boolean(session.allowedViews?.includes('marketing'));

/** Quien puede usar Marketing en la sucursal, con el módulo de clientes en su plan */
export function crmManager(
  auth: AuthService,
  saas: SaasBillingService,
  authHeader: string | undefined,
  branchId: string,
) {
  const session = auth.authenticateHeader(authHeader);
  if (!session.allowedBranches.some((b) => b.id === branchId)) {
    throw new ForbiddenException('No tienes acceso a esta sucursal o pertenece a otra empresa.');
  }
  if (!canUseMarketing(session)) {
    throw new ForbiddenException('Tu cuenta no tiene acceso a Marketing. Pídelo a tu encargado.');
  }
  saas.assertModuleEntitled(session.organization.id, branchId, 'crm');
  return {
    organizationId: session.organization.id,
    actor: { userId: session.user.id, fullName: session.user.fullName },
  };
}
