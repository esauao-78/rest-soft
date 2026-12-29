import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadZipAreas, toggleZip, zipAt } from '@/lib/zip-areas';
import { DeliveryZonesMap } from './DeliveryZonesMap';

const zone = (zips: string, name = 'Mazatlán') => ({ id: name, name, zips });
const onToggle = vi.fn();
const areas = () => document.querySelectorAll('path.leaflet-interactive').length;

describe('Mapa de zonas de entrega', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.startsWith('https://nominatim')) {
          return Response.json(
            url.includes('q=Nada')
              ? []
              : [
                  {
                    lat: '23.238923',
                    lon: '-106.426787',
                    display_name: 'López Mateos, Mazatlán, Sinaloa, 82018, México',
                    address: { 'ISO3166-2-lvl4': 'MX-SIN', postcode: '82018' },
                  },
                ],
          );
        }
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
    const { rerender } = render(<DeliveryZonesMap onToggle={onToggle} zones={[zone('82120, 821')]} />);
    await waitFor(() => expect(areas()).toBe(1));
    expect(screen.queryByText(/no está en el mapa/)).toBeNull();
    rerender(<DeliveryZonesMap onToggle={onToggle} zones={[zone('82120, 82190')]} />);
    await waitFor(() => expect(areas()).toBe(2));
    rerender(<DeliveryZonesMap onToggle={onToggle} zones={[zone('')]} />);
    await waitFor(() => expect(areas()).toBe(0));
    rerender(<DeliveryZonesMap onToggle={onToggle} zones={[zone('82190')]} />);
    await waitFor(() => expect(areas()).toBe(1));
  });

  it('avisa si un código no existe', async () => {
    render(<DeliveryZonesMap onToggle={onToggle} zones={[zone('82120 82999')]} />);
    expect(await screen.findByText(/82999 no está en el mapa/)).toBeTruthy();
    expect(areas()).toBe(1);
  });

  it('busca la colonia y agrega el código postal de Correos, no el de OpenStreetMap', async () => {
    onToggle.mockClear();
    const zip = await zipAt(['82'], 23.238923, -106.426787);
    expect(zip).toMatch(/^82\d{3}$/);
    expect(zip).not.toBe('82018');
    const { rerender } = render(<DeliveryZonesMap onToggle={onToggle} zones={[zone('')]} />);
    fireEvent.change(screen.getByLabelText('Buscar colonia'), { target: { value: 'López Mateos' } });
    fireEvent.keyDown(screen.getByLabelText('Buscar colonia'), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar a «Mazatlán»' }));
    expect(onToggle).toHaveBeenCalledWith(0, zip);
    rerender(<DeliveryZonesMap onToggle={onToggle} zones={[zone(zip!)]} />);
    expect(screen.getByRole('button', { name: 'Quitar de «Mazatlán»' })).toBeTruthy();
    await waitFor(() => expect(areas()).toBe(1));
  });

  it('dice qué hacer si no encuentra la colonia', async () => {
    render(<DeliveryZonesMap onToggle={onToggle} zones={[zone('')]} />);
    fireEvent.change(screen.getByLabelText('Buscar colonia'), { target: { value: 'Nada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(await screen.findByText(/Escríbela con su ciudad/)).toBeTruthy();
  });

  it('agrega y quita códigos de la lista escrita', () => {
    expect(toggleZip('82120 82190', '82140')).toBe('82120, 82190, 82140');
    expect(toggleZip('82120, 82190', '82120')).toBe('82190');
    expect(toggleZip('', '82120')).toBe('82120');
  });
});
