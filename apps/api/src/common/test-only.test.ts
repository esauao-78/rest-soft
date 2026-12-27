import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiController } from '../controllers/api.controller';

/** Rutas que inventan folios fiscales o simulan servicios: cerradas en un negocio real */
const CLOSED = [
  'stampIndividualCfdi',
  'issueGlobalCfdi',
  'issuePublicSelfInvoice',
  'stampPayrollReceiptSandbox',
  'stampFiscalPayrollReceipt',
  'createFiscalPaymentComplement',
  'enqueuePrintJob',
  'getOpsOverview',
  'getPilotOverview',
] as const;

const guards = (name: string) =>
  Reflect.getMetadata(
    '__guards__',
    ApiController.prototype[name as keyof ApiController] as object,
  ) as Array<{ canActivate(): boolean }>;

describe('funciones de prueba en producción', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(CLOSED)('%s solo responde en pruebas', (name) => {
    expect(guards(name)[0]!.canActivate()).toBe(true);
    vi.stubEnv('APP_ENV', 'production');
    expect(() => guards(name)[0]!.canActivate()).toThrow();
  });
});
