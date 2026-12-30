import { describe, expect, it } from 'vitest';
import { resolveOperationalProfile } from '@mesa-norte/contracts';
import { landingRoute } from './landing-route';

describe('landingRoute', () => {
  it('lleva a cocina y barra a su monitor exclusivo', () => {
    for (const [profileKey, route] of [
      ['chef', '/cocina-kds'],
      ['cocinero', '/cocina-kds'],
      ['barra', '/barra-kds'],
    ] as const) {
      expect(
        landingRoute({
          role: 'kitchen',
          allowedViews: ['cocina'],
          operationalProfile: resolveOperationalProfile('kitchen', { profileKey }),
        }),
      ).toBe(route);
    }
  });

  it('respeta la pantalla normal si el puesto no es exclusivo', () => {
    expect(
      landingRoute({
        role: 'kitchen',
        allowedViews: ['cocina'],
        operationalProfile: resolveOperationalProfile('kitchen', { strictWorkspaceMode: false }),
      }),
    ).toBe('/operacion/cocina');
  });

  it('no manda al monitor a quien no tiene la pantalla de cocina', () => {
    expect(
      landingRoute({
        role: 'kitchen',
        allowedViews: ['inventario'],
        operationalProfile: resolveOperationalProfile('kitchen'),
      }),
    ).toBe('/administracion/inventario');
  });

  it('conserva la llegada de los demás puestos', () => {
    const at = (role: 'owner' | 'waiter' | 'accounting' | 'delivery') =>
      landingRoute({
        role,
        allowedViews: undefined,
        operationalProfile: resolveOperationalProfile(role),
      });
    expect(at('owner')).toBe('/operacion/mesas');
    expect(at('waiter')).toBe('/operacion/mesas');
    expect(at('delivery')).toBe('/repartidor');
    expect(at('accounting')).toBe('/administracion/finanzas');
  });
});
