import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { concatMap, type Observable } from 'rxjs';
import { getStatePersistence } from './state-persistence';

/** Solo indica que el proceso vive; no depende de la base de datos */
export const LIVENESS_PATH = '/health/live';

/** Ninguna respuesta exitosa sale antes de que sus cambios estén en Postgres */
@Injectable()
export class StatePersistenceInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const persistence = getStatePersistence();
    const { path } = context.switchToHttp().getRequest<{ path: string }>();
    if (!persistence || path.endsWith(LIVENESS_PATH)) return next.handle();
    const generation = persistence.generation;
    return next.handle().pipe(
      concatMap(async (value: unknown) => {
        await persistence.confirm(generation);
        return value;
      }),
    );
  }
}
