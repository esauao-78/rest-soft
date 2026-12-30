import { ForbiddenException } from '@nestjs/common';
import {
  sessionHasAction,
  type OperationalActionKey,
  type SessionContext,
  type UserViewKey,
} from '@mesa-norte/contracts';

export interface CopilotContext {
  session: SessionContext;
  organizationId: string;
  branchId: string;
  actor: { userId: string; fullName: string };
  /** Hora de la sucursal */
  today: string;
  time: string;
  /** Lanza si no se conoce la dirección pública de la web */
  webOrigin: () => string;
  apiOrigin: string | null;
}

export const isAdmin = ({ session }: CopilotContext): boolean =>
  session.role === 'owner' || session.role === 'manager';

/** Un colaborador con la casilla de copiloto solo consulta y cambia lo que ya puede ver en sus pantallas */
export const sees = (ctx: CopilotContext, ...views: UserViewKey[]): boolean =>
  isAdmin(ctx) || views.some((view) => ctx.session.allowedViews?.includes(view));

export function assertAdmin(ctx: CopilotContext): void {
  if (!isAdmin(ctx)) {
    throw new ForbiddenException('Tu cuenta no puede hacer este cambio. Pídelo a un administrador.');
  }
}

export function assertSees(ctx: CopilotContext, ...views: UserViewKey[]): void {
  if (!sees(ctx, ...views)) {
    throw new ForbiddenException('Tu cuenta no tiene acceso a esa parte. Pídelo a un administrador.');
  }
}

export function assertAction(ctx: CopilotContext, action: OperationalActionKey): void {
  if (!sessionHasAction(ctx.session, action)) {
    throw new ForbiddenException('Tu cuenta no puede cambiar promociones ni cupones.');
  }
}
