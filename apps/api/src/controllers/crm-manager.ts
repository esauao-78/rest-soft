import { ForbiddenException } from '@nestjs/common';
import type { AuthService } from '../auth/auth.service';
import type { SaasBillingService } from '../saas/saas-billing.service';

/** Dueño o gerente de la sucursal, con el módulo de clientes en su plan */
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
  if (session.role !== 'owner' && session.role !== 'manager') {
    throw new ForbiddenException('Solo el dueño o gerente puede usar esta sección.');
  }
  saas.assertModuleEntitled(session.organization.id, branchId, 'crm');
  return {
    organizationId: session.organization.id,
    actor: { userId: session.user.id, fullName: session.user.fullName },
  };
}
