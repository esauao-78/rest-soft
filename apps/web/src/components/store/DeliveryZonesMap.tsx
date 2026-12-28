'use client';

import { useEffect, useRef, useState } from 'react';
import type { FeatureGroup, Map as LeafletMap } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Notice } from '@/components/suite/kit';
import { loadZipAreas, splitZips } from '@/lib/zip-areas';

interface MapZone {
  id: string;
  name: string;
  zips: string;
}

/** El nombre de la zona siempre acompaña al color */
const COLORS = ['#BD400D', '#1D4ED8', '#0F766E', '#7E22CE', '#A16207', '#BE185D'];
const colorOf = (index: number) => COLORS[index % COLORS.length]!;
const validZips = (zips: string) => splitZips(zips).filter((zip) => /^\d{5}$/.test(zip));

/** Área de cada código postal donde entrega el restaurante, conforme se escriben */
export function DeliveryZonesMap({ zones }: { zones: MapZone[] }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<FeatureGroup | null>(null);
  const shown = useRef('');
  const [missing, setMissing] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);

  const drawn = JSON.stringify(
    zones.map((zone) => ({ name: zone.name.trim() || 'Zona nueva', zips: validZips(zone.zips) })),
  );
  const hasZips = zones.some((zone) => validZips(zone.zips).length > 0);

  useEffect(() => {
    if (!hasZips) return;
    let active = true;
    (async () => {
      const list = JSON.parse(drawn) as Array<{ name: string; zips: string[] }>;
      const zips = list.flatMap((zone) => zone.zips);
      const [L, areas] = await Promise.all([
        import('leaflet').then((m) => m.default ?? m),
        loadZipAreas(zips),
      ]);
      if (!active || !box.current) return;
      if (!map.current) {
        // La rueda del ratón sigue moviendo la página
        map.current = L.map(box.current, { scrollWheelZoom: false }).setView([23.6, -102.5], 5);
        map.current.attributionControl.setPrefix(false);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution:
            '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · Códigos postales: Correos de México',
        }).addTo(map.current);
      }
      layer.current?.remove();
      const group = L.featureGroup();
      list.forEach((zone, index) => {
        for (const zip of new Set(zone.zips)) {
          const area = areas.get(zip);
          if (!area) continue;
          // Como nodo de texto: Leaflet interpreta las cadenas como HTML
          const label = document.createElement('span');
          label.textContent = `${zone.name} · ${zip}`;
          L.polygon(
            area.map((ring) => [ring]),
            { color: colorOf(index), weight: 2, fillOpacity: 0.25 },
          )
            .bindTooltip(label, { sticky: true })
            .addTo(group);
        }
      });
      group.addTo(map.current);
      layer.current = group;
      // Cambiar un nombre no debe mover el mapa
      const key = [...areas.keys()].sort().join();
      if (key && key !== shown.current) {
        map.current.fitBounds(group.getBounds(), { padding: [16, 16], maxZoom: 15 });
      }
      shown.current = key;
      setFailed(false);
      setMissing([...new Set(zips)].filter((zip) => !areas.has(zip)));
    })().catch(() => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [drawn, hasZips]);

  // Al quitar todos los códigos se desmonta el contenedor, y con él el mapa
  useEffect(() => {
    if (!hasZips) return;
    return () => {
      map.current?.remove();
      map.current = null;
      layer.current = null;
      shown.current = '';
    };
  }, [hasZips]);

  return (
    <section aria-labelledby="mapa-zonas" className="space-y-3">
      <div>
        <h3 id="mapa-zonas" className="text-sm font-bold">
          Mapa de entregas
        </h3>
        <p className="text-sm text-[#48606A]">
          {hasZips
            ? 'El área de cada código postal se marca al escribirlo.'
            : 'Escribe un código postal de 5 números y aquí verás su área.'}
        </p>
      </div>
      {hasZips && (
        <>
          <div
            ref={box}
            role="region"
            aria-label="Mapa de las zonas de entrega"
            className="relative isolate z-0 h-80 w-full overflow-hidden rounded-xl border border-[#DFE5E8] bg-[#F6F7F9]"
          />
          <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
            {zones.map((zone, index) => {
              const total = new Set(validZips(zone.zips)).size;
              return (
                <li key={zone.id || index} className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-3 w-3 shrink-0 rounded-sm"
                    style={{ backgroundColor: colorOf(index) }}
                  />
                  <span className="break-words">
                    {zone.name.trim() || 'Zona nueva'} ·{' '}
                    {total === 1 ? '1 código postal' : `${total} códigos postales`}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {hasZips && failed && (
        <Notice kind="warn">
          No se pudo cargar el mapa. Tus zonas se guardan igual; recarga la página para verlo.
        </Notice>
      )}
      {hasZips && !failed && missing.length > 0 && (
        <Notice kind="warn">
          {missing.length === 1
            ? `El código postal ${missing[0]} no está en el mapa.`
            : `Estos códigos postales no están en el mapa: ${missing.join(', ')}.`}{' '}
          Revisa que esté bien escrito; si es correcto, puedes guardarlo.
        </Notice>
      )}
    </section>
  );
}
