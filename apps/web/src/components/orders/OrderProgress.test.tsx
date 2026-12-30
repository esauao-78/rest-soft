import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { OrderProgress, trackingEta, type Tracking } from './OrderProgress';

vi.mock('@/components/maps/RouteMap', () => ({
  RouteMap: ({ points }: { points: Array<{ label: string }> }) => (
    <div data-testid="mapa">{points.map((p) => p.label).join(', ')}</div>
  ),
}));

const NOW = Date.parse('2026-12-30T20:00:00.000Z');
const after = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const base: Tracking = {
  folio: 'P-1',
  channel: 'domicilio',
  elaborationStatus: 'enviado',
  paymentStatus: 'pendiente',
  items: [{ name: 'Ramen', quantity: 2 }],
  driver: { name: 'Carlos', status: 'enviado' },
  updatedAt: after(0),
  createdAt: after(-10),
};
const live = {
  stopsAhead: 0,
  destination: { lat: 23.21, lng: -106.42, approximate: true },
  driver: { lat: 23.2, lng: -106.42, measuredAt: after(0) },
  path: { line: [], minutes: 7, km: 2, byStreets: false },
};

describe('Seguimiento del cliente', () => {
  it('dice cuánto falta en cada etapa', () => {
    const cooking = { ...base, stage: 'en_preparacion' as const };
    expect(trackingEta({ ...cooking, readyBy: after(10) }, NOW)).toMatch(/^Listo cerca de las/);
    expect(trackingEta({ ...cooking, readyBy: after(10), estimatedAt: after(40) }, NOW)).toMatch(
      /^Listo cerca .* · Llega cerca/,
    );
    expect(trackingEta({ ...cooking, readyBy: after(-1) }, NOW)).toBe('Ya casi está listo');
    expect(trackingEta(cooking, NOW)).toBeNull();

    const going = { ...base, stage: 'enviado' as const };
    expect(trackingEta({ ...going, live }, NOW)).toBe('Llega en unos 7 min');
    expect(trackingEta({ ...going, live: { ...live, stopsAhead: 1, driver: null } }, NOW)).toBe(
      'El repartidor entrega otro pedido antes del tuyo',
    );
    // Con una ubicación vieja ya no se promete el tiempo
    expect(trackingEta({ ...going, live }, NOW + 5 * 60_000)).toBeNull();
    expect(trackingEta({ ...base, stage: 'entregado', estimatedAt: after(9) }, NOW)).toBeNull();
  });

  it('marca la etapa y enseña al repartidor en el mapa solo cuando va hacia él', () => {
    const { rerender } = render(<OrderProgress tracking={{ ...base, stage: 'enviado', live }} />);
    const steps = within(screen.getByRole('list', { name: 'Avance del pedido' }));
    expect(steps.getAllByRole('listitem')).toHaveLength(5);
    expect(document.querySelector('[aria-current="step"]')?.textContent).toContain('En camino');
    expect(screen.getByTestId('mapa').textContent).toBe('Carlos, Tu domicilio');
    expect(screen.getByText(/es aproximado/)).toBeTruthy();

    rerender(
      <OrderProgress
        tracking={{ ...base, stage: 'enviado', live: { ...live, stopsAhead: 2, driver: null } }}
      />,
    );
    expect(screen.queryByTestId('mapa')).toBeNull();
    rerender(<OrderProgress tracking={{ ...base, channel: 'mostrador', stage: 'listo' }} />);
    expect(screen.queryByText('En camino')).toBeNull();
  });
});
