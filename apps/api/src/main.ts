import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import * as crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { AuthService } from './auth/auth.service';
import { ApiExceptionFilter } from './common/api-exception.filter';
import { getStatePersistence, initStatePersistence } from './store/state-persistence';
import { LIVENESS_PATH, StatePersistenceInterceptor } from './store/state-persistence.interceptor';

export async function createConfiguredApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
    logger: ['error', 'warn'],
  });

  app.disable('x-powered-by');
  app.useBodyParser('json', { limit: '5mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '5mb' });
  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: true,
    credentials: true,
    exposedHeaders: ['x-session-token'],
  });

  const auth = app.get(AuthService);
  app.use((req: Request & { requestId?: string }, res: Response, next: NextFunction) => {
    const incoming = req.header('x-request-id');
    const requestId = incoming || `req_${crypto.randomBytes(6).toString('hex')}`;
    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    // Sin base de datos no se atiende: mejor un error claro que una venta sin guardar
    if (!req.path.endsWith(LIVENESS_PATH)) {
      try {
        getStatePersistence()?.assertAvailable();
      } catch (err) {
        res
          .status(503)
          .json({ code: 'HTTP_503', message: (err as Error).message, requestId });
        return;
      }
    }
    // Usar la app mantiene viva la sesión: el navegador guarda el token renovado
    const renewed = auth.renewToken(req.header('authorization'));
    if (renewed) res.setHeader('x-session-token', renewed);
    next();
  });

  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalInterceptors(new StatePersistenceInterceptor());
  return app;
}

async function bootstrap() {
  await initStatePersistence();
  const app = await createConfiguredApp();
  const persistence = getStatePersistence();
  // Los servicios completan datos al arrancar; quedan guardados antes de atender
  persistence?.markDirty();
  await persistence?.settle();
  const port = Number(process.env.API_PORT || 4000);
  await app.listen(port);
  console.log(`Restia API escuchando en http://localhost:${port}/api/v1`);
}

if (require.main === module) {
  bootstrap().catch((err: Error) => {
    console.error(`[arranque] ${err.message}`);
    process.exit(1);
  });
}
