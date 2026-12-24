import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from '../auth/auth.service';
import { SaasBillingService } from './saas-billing.service';

/** Lo que sigue funcionando con la suscripción vencida: vender, cobrar, pagar y administrar accesos */
const ALWAYS_OPEN = [
  /^(auth|saas|audit|team|onboarding|health|public|platform|webhooks|kiosk|portal-empleado)(\/|$)/,
  /^branches\/[^/]+\/(floor|orders|cash|printing|contingency-policy)(\/|$)/,
  /^branches\/[^/]+\/catalog\/validate-selection$/,
];
const OPEN_TO_READ = /^branches\/[^/]+\/(catalog|config)$/;

@Injectable()
export class SubscriptionGuard implements CanActivate {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    // Igual que Express: sin distinguir mayúsculas ni la diagonal final
    const path = req.path
      .toLowerCase()
      .replace(/^\/api\/v1\//, '')
      .replace(/\/+$/, '');
    if (ALWAYS_OPEN.some((pattern) => pattern.test(path))) return true;
    if (req.method === 'GET' && OPEN_TO_READ.test(path)) return true;

    const organizationId = this.organizationOf(req.header('authorization'));
    if (!organizationId || !this.saas.isBlocked(organizationId)) return true;
    throw new HttpException(
      'Tu suscripción venció. Mesas, pedidos y caja siguen activos; para usar este módulo, paga tu plan en Suscripción y plan.',
      HttpStatus.PAYMENT_REQUIRED,
    );
  }

  /** Sin sesión de restaurante válida decide el propio endpoint */
  private organizationOf(authHeader?: string): string | null {
    try {
      return this.auth.authenticateHeader(authHeader).organization.id;
    } catch {
      return null;
    }
  }
}
