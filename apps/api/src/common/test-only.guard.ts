import { ConflictException, UseGuards, type CanActivate } from '@nestjs/common';
import { testShortcutsAllowed } from './runtime-env';

class TestOnlyGuard implements CanActivate {
  constructor(
    private readonly code: string,
    private readonly message: string,
  ) {}

  canActivate(): boolean {
    if (testShortcutsAllowed()) return true;
    throw new ConflictException({ code: this.code, message: this.message });
  }
}

/** Sin PAC contratado el folio fiscal sería inventado: nunca se emite en un negocio real */
export const RequiresPac = () =>
  UseGuards(
    new TestOnlyGuard(
      'CFDI_NOT_CONNECTED',
      'La facturación electrónica todavía no está conectada a un proveedor autorizado por el SAT (PAC). No se emitió ningún documento.',
    ),
  );

/** Simuladores que solo sirven para probar el sistema */
export const TestOnly = () =>
  UseGuards(
    new TestOnlyGuard('TEST_ONLY', 'Esta función solo existe en el entorno de pruebas.'),
  );
