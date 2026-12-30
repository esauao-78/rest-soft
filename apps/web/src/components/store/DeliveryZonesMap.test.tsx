import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCityZips, loadZipAreas, toggleZip, zipAt } from '@/lib/zip-areas';
import { DeliveryZonesMap } from './DeliveryZonesMap';
import { ZonePlaceFields } from './ZonePlaceFields';

const zone = (zips: string, name = 'Mazatlán') => ({ id: name, name, zips });
const onToggle = vi.fn();
const place = (props: Partial<Parameters<typeof ZonePlaceFields>[0]> = {}) => (
  <ZonePlaceFields
    state=""
    city=""
    zips=""
    onPlace={() => undefined}
    onAddZip={() => undefined}
    wholeCity={false}
    onWholeCity={() => undefined}
    {...props}
  />
);
const find = (text: string) => {
  const box = screen.getByLabelText('Agregar colonia, barrio o código postal');
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: 'Enter' });
};
const areas = () => document.querySelectorAll('path.leaflet-interactive').length;

describe('Mapa de zonas de entrega', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/geo/mgem/25/012')) {
          // Un recuadro alrededor de la ciudad de Mazatlán
          const box = [[-106.5, 23.17], [-106.35, 23.17], [-106.35, 23.33], [-106.5, 23.33], [-106.5, 23.17]];
          return Response.json({ features: [{ geometry: { type: 'Polygon', coordinates: [box] } }] });
        }
        if (url.startsWith('https://gaia.inegi')) {
          return url.endsWith('/25')
            ? Response.json({
                datos: [
                  { nomgeo: 'Mazatlán', cve_mun: '012' },
                  { nomgeo: 'Ahome', cve_mun: '001' },
                ],
              })
            : new Response('', { status: 500 });
        }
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

  it('busca la colonia en su ciudad y agrega el código de Correos, no el de OpenStreetMap', async () => {
    const zip = await zipAt(['82'], 23.238923, -106.426787);
    expect(zip).toMatch(/^82\d{3}$/);
    expect(zip).not.toBe('82018');
    const onAddZip = vi.fn();
    render(place({ state: 'Sinaloa', city: 'Mazatlán', onAddZip }));
    find('López Mateos');
    fireEvent.click(await screen.findByRole('button', { name: /Agregar$/ }));
    expect(onAddZip).toHaveBeenCalledWith(zip);
    const asked = vi.mocked(fetch).mock.calls.map(([url]) => decodeURIComponent(String(url)));
    expect(asked.some((url) => url.includes('López+Mateos,+Mazatlán,+Sinaloa'))).toBe(true);
  });

  it('elige el estado y muestra sus ciudades', async () => {
    const onPlace = vi.fn();
    const { rerender } = render(place({ onPlace }));
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'Sinaloa' } });
    expect(onPlace).toHaveBeenCalledWith({ state: 'Sinaloa', city: '' });
    rerender(place({ onPlace, state: 'Sinaloa' }));
    await screen.findByRole('option', { name: 'Mazatlán' });
    fireEvent.change(screen.getByLabelText('Ciudad o municipio'), { target: { value: 'Mazatlán' } });
    expect(onPlace).toHaveBeenLastCalledWith({ state: 'Sinaloa', city: 'Mazatlán' });
  });

  it('reúne los códigos de todo el municipio y deja fuera los de otros', async () => {
    const { zips } = await loadCityZips({ state: 'Sinaloa', city: 'mazatlan' });
    expect(zips).toEqual(expect.arrayContaining(['82120', '82190']));
    expect(zips.every((zip) => zip.startsWith('82'))).toBe(true);
    await expect(loadCityZips({ state: 'Sinaloa', city: 'Otra' })).rejects.toThrow('Elige la ciudad');
  });

  it('marca la entrega en todo el municipio sin pedir códigos', async () => {
    const onWholeCity = vi.fn();
    const { rerender } = render(place({ state: 'Sinaloa', city: 'Mazatlán', onWholeCity }));
    await screen.findByRole('option', { name: 'Mazatlán' });
    fireEvent.click(screen.getByRole('checkbox', { name: /todo el municipio de Mazatlán/ }));
    await waitFor(() => expect(onWholeCity).toHaveBeenCalled());
    expect(onWholeCity.mock.lastCall?.[0].zips).toContain('82120');
    rerender(place({ state: 'Sinaloa', city: 'Mazatlán', wholeCity: true }));
    expect(screen.queryByLabelText('Agregar colonia, barrio o código postal')).toBeNull();
  });

  it('deja escribir la ciudad si la lista no carga', async () => {
    render(place({ state: 'Jalisco' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Ciudad o municipio').tagName).toBe('INPUT'),
    );
  });

  it('revisa el código postal antes de agregarlo', async () => {
    const onAddZip = vi.fn();
    render(place({ state: 'Sinaloa', city: 'Mazatlán', zips: '82120', onAddZip }));
    find('44100');
    expect(await screen.findByText(/no es de Sinaloa/)).toBeTruthy();
    find('82120');
    expect(await screen.findByText(/ya está en esta zona/)).toBeTruthy();
    find('82999');
    expect(await screen.findByText(/No encontramos el código postal 82999/)).toBeTruthy();
    expect(onAddZip).not.toHaveBeenCalled();
    find('82190');
    await waitFor(() => expect(onAddZip).toHaveBeenCalledWith('82190'));
  });

  it('dice qué hacer si no encuentra la colonia', async () => {
    render(place({ state: 'Sinaloa', city: 'Mazatlán' }));
    find('Nada');
    expect(await screen.findByText(/Prueba con otro nombre/)).toBeTruthy();
  });

  it('agrega y quita códigos de la lista escrita', () => {
    expect(toggleZip('82120 82190', '82140')).toBe('82120, 82190, 82140');
    expect(toggleZip('82120, 82190', '82120')).toBe('82190');
    expect(toggleZip('', '82120')).toBe('82120');
  });
});
