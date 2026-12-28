import { readFileSync } from 'node:fs';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadZipAreas } from '@/lib/zip-areas';
import { DeliveryZonesMap } from './DeliveryZonesMap';

const zone = (zips: string, name = 'Mazatlán') => ({ id: name, name, zips });
const areas = () => document.querySelectorAll('path.leaflet-interactive').length;

describe('Mapa de zonas de entrega', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        try {
          return new Response(readFileSync(`public${url}`, 'utf8'));
        } catch {
          return new Response('', { status: 404 });
        }
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('ubica los códigos postales en su ciudad', async () => {
    const found = await loadZipAreas(['82120', '82190', '06700', '00000']);
    expect([...found.keys()].sort()).toEqual(['06700', '82120', '82190']);
    const [lat, lng] = found.get('82190')![0]![0]!;
    expect(lat).toBeCloseTo(23.2, 0);
    expect(lng).toBeCloseTo(-106.4, 0);
  });

  it('marca cada código al escribirlo y lo quita al borrarlo', async () => {
    const { rerender } = render(<DeliveryZonesMap zones={[zone('82120, 821')]} />);
    await waitFor(() => expect(areas()).toBe(1));
    expect(screen.queryByText(/no está en el mapa/)).toBeNull();
    rerender(<DeliveryZonesMap zones={[zone('82120, 82190')]} />);
    await waitFor(() => expect(areas()).toBe(2));
    rerender(<DeliveryZonesMap zones={[zone('')]} />);
    expect(screen.queryByRole('region', { name: 'Mapa de las zonas de entrega' })).toBeNull();
    rerender(<DeliveryZonesMap zones={[zone('82190')]} />);
    await waitFor(() => expect(areas()).toBe(1));
  });

  it('avisa si un código no existe', async () => {
    render(<DeliveryZonesMap zones={[zone('82120 82999')]} />);
    expect(await screen.findByText(/82999 no está en el mapa/)).toBeTruthy();
    expect(areas()).toBe(1);
  });
});
