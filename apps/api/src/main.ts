import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import * as crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { ApiExceptionFilter } from './common/api-exception.filter';

export async function createConfiguredApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn'],
  });

  app.useBodyParser('json', { limit: '5mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '5mb' });
  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: true,
    credentials: true,
  });

  app.use((req: Request & { requestId?: string }, res: Response, next: NextFunction) => {
    const incoming = req.header('x-request-id');
    const requestId = incoming || `req_${crypto.randomBytes(6).toString('hex')}`;
    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);
    next();
  });

  app.useGlobalFilters(new ApiExceptionFilter());
  return app;
}

async function bootstrap() {
  const app = await createConfiguredApp();
  const port = Number(process.env.API_PORT || 4000);
  await app.listen(port);
  console.log(`Mesa Norte API escuchando en http://localhost:${port}/api/v1`);
}

if (require.main === module) {
  void bootstrap();
}
