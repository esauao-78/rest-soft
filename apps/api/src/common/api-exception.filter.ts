import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { scrubPii, type ApiErrorBody } from '@mesa-norte/contracts';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request & { requestId?: string }>();
    const res = ctx.getResponse<Response>();
    const requestId = req.requestId || 'req-unknown';

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Ocurrió un error interno en el servidor.';
    let code = 'INTERNAL_ERROR';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse();
      if (typeof response === 'string') {
        message = response;
      } else if (typeof response === 'object' && response !== null) {
        const obj = response as { message?: string | string[] };
        message = Array.isArray(obj.message)
          ? obj.message.join('. ')
          : obj.message || message;
      }

      if (status === HttpStatus.UNAUTHORIZED) code = 'UNAUTHORIZED';
      else if (status === HttpStatus.FORBIDDEN) code = 'FORBIDDEN';
      else if (status === HttpStatus.NOT_FOUND) code = 'NOT_FOUND';
      else if (status === HttpStatus.BAD_REQUEST) code = 'VALIDATION_ERROR';
      else code = `HTTP_${status}`;

      // El navegador necesita saber si el 401 es por la sesión o por otra causa
      const own = typeof response === 'object' ? (response as { code?: unknown }).code : undefined;
      if (typeof own === 'string' && own.startsWith('SESSION_')) code = own;
    } else if (exception instanceof Error) {
      // Registro estructurado sin datos personales (PII) ni secretos
      console.error(
        JSON.stringify({
          level: 'error',
          requestId,
          path: req.path,
          method: req.method,
          error: scrubPii(exception.message),
        }),
      );
    }

    // El proxy de EasyPanel cambia todo 502 por su propia página, sin CORS: el navegador
    // lo reporta como falta de conexión y el usuario nunca lee el motivo
    if (status === HttpStatus.BAD_GATEWAY) status = HttpStatus.SERVICE_UNAVAILABLE;

    const body: ApiErrorBody = {
      code,
      message: scrubPii(message),
      requestId,
    };

    res.status(status).json(body);
  }
}
