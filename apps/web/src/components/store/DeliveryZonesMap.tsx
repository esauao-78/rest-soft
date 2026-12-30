'use client';

import { useEffect, useRef, useState } from 'react';
import type {
  FeatureGroup,
  LeafletMouseEvent,
  Map as LeafletMap,
  Polygon,
  Polyline,
} from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { BUTTON, Notice } from '@/components/suite/kit';
import {
  findCity,
  loadOutlines,
  loadZipAreas,
  splitZips,
  zipAt,
} from '@/lib/zip-areas';

interface MapZone {
  id: string;
  name: string;
  zips: string;
  wholeCity?: boolean;
}

/** El nombre de la zona siempre acompaña al color */
const COLORS = ['#BD400D', '#1D4ED8', '#0F766E', '#7E22CE', '#A16207', '#BE185D'];
const colorOf = (index: number) => COLORS[index % COLORS.length]!;
const validZips = (zips: string) => splitZips(zips).filter((zip) => /^\d{5}$/.test(zip));

type Leaflet = typeof import('leaflet');

/** Área de cada código postal donde entrega el restaurante; también se eligen tocando el mapa */
export function DeliveryZonesMap({
  zones,
  place,
  onToggle,
}: {
  zones: MapZone[];
  /** Ciudad que se acaba de elegir: el mapa se acerca a ella */
  place?: { state: string; city: string } | null;
  /** Agrega el código a la zona, o lo quita si ya lo tiene */
  onToggle: (zoneIndex: number, zip: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const shown = useRef('');
  /** Al elegir desde el mapa, la vista se queda donde está */
  const keepView = useRef(false);
  const [leaflet, setLeaflet] = useState<Leaflet | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [cityPrefix, setCityPrefix] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ zip: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const drawn = JSON.stringify(
    zones.map((zone) => ({
      name: zone.name.trim() || 'Zona nueva', zips: validZips(zone.zips),
      wholeCity: zone.wholeCity,
    })),
  );
  const prefixes = [
    ...new Set([
      ...zones.flatMap((zone) => validZips(zone.zips)).map((zip) => zip.slice(0, 2)),
      ...(cityPrefix ? [cityPrefix] : []),
    ]),
  ]
    .sort()
    .join();

  useEffect(() => {
    let active = true;
    import('leaflet')
      .then((module) => {
        if (!active || !box.current) return;
        const L = (module.default ?? module) as Leaflet;
        // La rueda del ratón sigue moviendo la página
        const created = L.map(box.current, { scrollWheelZoom: false }).setView([23.6, -102.5], 5);
        created.attributionControl.setPrefix(false);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution:
            '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · Códigos postales: Correos de México',
        }).addTo(created);
        map.current = created;
        setLeaflet(() => L);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      map.current?.remove();
      map.current = null;
      shown.current = '';
      setLeaflet(null);
    };
  }, []);

  // Zonas guardadas o escritas
  useEffect(() => {
    if (!leaflet) return;
    let active = true;
    let group: FeatureGroup | null = null;
    (async () => {
      const list = JSON.parse(drawn) as Array<{
        name: string;
        zips: string[];
        wholeCity: boolean;
      }>;
      const zips = list.flatMap((zone) => zone.zips);
      const areas = await loadZipAreas(zips);
      if (!active || !map.current) return;
      group = leaflet.featureGroup();
      const own = new Set(list.flatMap((zone) => (zone.wholeCity ? [] : zone.zips)));
      for (const [index, zone] of list.entries()) {
        for (const zip of new Set(zone.zips)) {
          const area = areas.get(zip);
          // Ese código lo atiende otra zona, con su propio envío
          if (!area || (zone.wholeCity && own.has(zip))) continue;
          // Como nodo de texto: Leaflet interpreta las cadenas como HTML
          const label = document.createElement('span');
          label.textContent = `${zone.name} · ${zip}`;
          leaflet
            .polygon(
              area.map((ring) => [ring]),
              { color: colorOf(index), weight: 2, fillOpacity: 0.25 },
            )
            .bindTooltip(label, { sticky: true })
            .addTo(group);
        }
      }
      group.addTo(map.current);
      // Cambiar un nombre no debe mover el mapa
      const key = [...areas.keys()].sort().join();
      if (key && key !== shown.current && !keepView.current) {
        map.current.fitBounds(group.getBounds(), { padding: [16, 16], maxZoom: 15 });
      }
      keepView.current = false;
      shown.current = key;
      setFailed(false);
      setMissing([...new Set(zips)].filter((zip) => !areas.has(zip)));
    })().catch(() => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
      group?.remove();
    };
  }, [drawn, leaflet]);

  const state = place?.state;
  const city = place?.city;
  useEffect(() => {
    if (!leaflet || !state || !city) return;
    let active = true;
    // La ciudad se puede escribir a mano: se busca al terminar, no en cada letra
    const timer = setTimeout(() => {
      findCity({ state, city })
        .then((found) => {
          if (!active || !found || !map.current) return;
          map.current.setView([found.lat, found.lng], 12);
          setCityPrefix(found.prefix);
        })
        // Sin acercar el mapa, todo lo demás sigue funcionando
        .catch(() => undefined);
    }, 700);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [leaflet, state, city]);

  // Límites de los códigos vecinos, y qué código se toca
  useEffect(() => {
    const current = map.current;
    if (!leaflet || !current) return;
    let active = true;
    let outlines: Polyline | null = null;
    const list = prefixes.split(',').filter(Boolean);
    loadOutlines(list)
      .then((rings) => {
        if (!active || rings.length === 0) return;
        outlines = leaflet
          .polyline(
            rings.map((ring) => [...ring, ring[0]!]),
            { color: '#48606A', weight: 2, opacity: 0.8, interactive: false },
          )
          .addTo(current)
          .bringToBack();
      })
      .catch(() => undefined);
    const pick = (event: LeafletMouseEvent) => {
      zipAt(list, event.latlng.lat, event.latlng.lng)
        .then((zip) => {
          if (!active) return;
          keepView.current = true;
          setPicked(zip ? { zip } : null);
          setMessage(
            zip ? null : 'Ahí no hay un código postal en el mapa. Busca la colonia en su zona, arriba.',
          );
        })
        .catch(() => {
          if (active) setMessage('No se pudo leer ese punto del mapa. Intenta de nuevo.');
        });
    };
    current.on('click', pick);
    return () => {
      active = false;
      current.off('click', pick);
      outlines?.remove();
    };
  }, [leaflet, prefixes]);

  // Código elegido
  const pickedZip = picked?.zip;
  useEffect(() => {
    if (!leaflet || !pickedZip) return;
    let active = true;
    let polygon: Polygon | null = null;
    loadZipAreas([pickedZip])
      .then((areas) => {
        const area = areas.get(pickedZip);
        if (!active || !area || !map.current) return;
        polygon = leaflet
          .polygon(
            area.map((ring) => [ring]),
            { color: '#162A32', weight: 4, dashArray: '8 6', fillOpacity: 0.1, interactive: false },
          )
          .addTo(map.current);
        if (!keepView.current) map.current.fitBounds(polygon.getBounds(), { padding: [48, 48], maxZoom: 15 });
        keepView.current = false;
      })
      .catch(() => {
        if (active) setMessage('No se pudo marcar ese código postal. Intenta de nuevo.');
      });
    return () => {
      active = false;
      polygon?.remove();
    };
  }, [leaflet, pickedZip]);

  const owners = picked ? zones.flatMap((z, i) => 
        !z.wholeCity && validZips(z.zips).includes(picked.zip) ? [i] : [],
      ) : [];
  const choices =
    owners.length > 0 ? owners : zones.flatMap((z, index) => (z.wholeCity ? [] : [index]));
  const cityZone = picked
    ? zones.find((z) => z.wholeCity && validZips(z.zips).includes(picked.zip))
    : undefined;

  return (
    <section aria-labelledby="mapa-zonas" className="space-y-3">
      <div>
        <h3 id="mapa-zonas" className="text-sm font-bold">
          Mapa de entregas
        </h3>
        <p className="text-sm text-[#48606A]">
          Toca un área del mapa para agregar o quitar su código postal.
        </p>
      </div>
      {message && <Notice kind="warn">{message}</Notice>}
      {picked && (
        <div className="space-y-2 rounded-xl border border-[#103D40] bg-[#E9F1F1] p-3" role="status">
          <p className="break-words text-sm">
            <strong>C.P. {picked.zip}</strong>
            {cityZone && owners.length === 0
              ? ` · Ya se entrega ahí con «${cityZone.name.trim() || 'Zona nueva'}».`
              : ''}
          </p>
          <div className="flex flex-wrap gap-2">
            {choices.map((index) => {
              const name = zones[index]!.name.trim() || 'Zona nueva';
              return (
                <button
                  key={zones[index]!.id || index}
                  type="button"
                  onClick={() => {
                    keepView.current = true;
                    onToggle(index, picked.zip);
                  }}
                  className={owners.length > 0 ? BUTTON.danger : BUTTON.primary}
                >
                  {owners.length > 0 ? `Quitar de «${name}»` : `Agregar a «${name}»`}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div
        ref={box}
        role="region"
        aria-label="Mapa de las zonas de entrega"
        className="relative isolate z-0 h-96 w-full overflow-hidden rounded-xl border border-[#DFE5E8] bg-[#F6F7F9]"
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
      {failed && (
        <Notice kind="warn">
          No se pudo cargar el mapa. Tus zonas se guardan igual; recarga la página para verlo.
        </Notice>
      )}
      {!failed && missing.length > 0 && (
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
