'use client';

import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import type {
  FeatureGroup,
  LeafletMouseEvent,
  Map as LeafletMap,
  Polygon,
  Polyline,
} from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { BUTTON, INPUT, Notice } from '@/components/suite/kit';
import {
  loadOutlines,
  loadZipAreas,
  searchPlaces,
  splitZips,
  zipAt,
  type Place,
} from '@/lib/zip-areas';

interface MapZone {
  id: string;
  name: string;
  zips: string;
}

/** El nombre de la zona siempre acompaña al color */
const COLORS = ['#BD400D', '#1D4ED8', '#0F766E', '#7E22CE', '#A16207', '#BE185D'];
const colorOf = (index: number) => COLORS[index % COLORS.length]!;
const validZips = (zips: string) => splitZips(zips).filter((zip) => /^\d{5}$/.test(zip));

type Leaflet = typeof import('leaflet');

/** Área de cada código postal donde entrega el restaurante; se eligen por colonia o tocando el mapa */
export function DeliveryZonesMap({
  zones,
  onToggle,
}: {
  zones: MapZone[];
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
  const [text, setText] = useState('');
  const [searching, setSearching] = useState(false);
  const [places, setPlaces] = useState<Place[]>([]);
  const [picked, setPicked] = useState<Place | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const drawn = JSON.stringify(
    zones.map((zone) => ({ name: zone.name.trim() || 'Zona nueva', zips: validZips(zone.zips) })),
  );
  const prefixes = [
    ...new Set(
      [...zones.flatMap((zone) => validZips(zone.zips)), ...(picked ? [picked.zip] : [])].map((zip) =>
        zip.slice(0, 2),
      ),
    ),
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
      const list = JSON.parse(drawn) as Array<{ name: string; zips: string[] }>;
      const zips = list.flatMap((zone) => zone.zips);
      const areas = await loadZipAreas(zips);
      if (!active || !map.current) return;
      group = leaflet.featureGroup();
      for (const [index, zone] of list.entries()) {
        for (const zip of new Set(zone.zips)) {
          const area = areas.get(zip);
          if (!area) continue;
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
          setPlaces([]);
          setPicked(zip ? { zip, label: '' } : null);
          setMessage(zip ? null : 'Ahí no hay un código postal en el mapa. Busca la colonia por su nombre.');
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

  const search = async () => {
    const name = text.trim();
    if (searching) return;
    if (name.length < 3) {
      setMessage('Escribe al menos 3 letras de la colonia.');
      return;
    }
    keepView.current = false;
    setSearching(true);
    setMessage(null);
    setPlaces([]);
    setPicked(null);
    try {
      // Con el mapa ya acercado a la ciudad, primero salen las colonias de ahí
      const near = map.current && map.current.getZoom() >= 9 ? map.current.getBounds().toBBoxString() : null;
      const found = await searchPlaces(name, near);
      if (found.length === 1) setPicked(found[0]!);
      else setPlaces(found);
      if (found.length === 0) {
        setMessage('No encontramos esa colonia. Escríbela con su ciudad, o toca su área en el mapa.');
      }
    } catch {
      setMessage('No se pudo buscar la colonia. Intenta de nuevo en un momento.');
    } finally {
      setSearching(false);
    }
  };
  const owners = picked ? zones.flatMap((z, i) => (validZips(z.zips).includes(picked.zip) ? [i] : [])) : [];
  const choices = owners.length > 0 ? owners : zones.map((_, index) => index);

  return (
    <section aria-labelledby="mapa-zonas" className="space-y-3">
      <div>
        <h3 id="mapa-zonas" className="text-sm font-bold">
          Mapa de entregas
        </h3>
        <p className="text-sm text-[#48606A]">
          Busca una colonia o toca un área del mapa para agregar su código postal.
        </p>
      </div>
      <div className="flex gap-2">
        <input
          type="search"
          aria-label="Buscar colonia"
          placeholder="Colonia y ciudad"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            // Está dentro del formulario de la página
            e.preventDefault();
            void search();
          }}
          className={INPUT}
        />
        <button type="button" disabled={searching} onClick={() => void search()} className={BUTTON.dark}>
          <Search className="h-4 w-4" aria-hidden="true" />
          {searching ? 'Buscando…' : 'Buscar'}
        </button>
      </div>
      {places.length > 0 && (
        <ul
          aria-label="Colonias encontradas"
          className="divide-y divide-[#EDF1F3] overflow-hidden rounded-xl border border-[#DFE5E8]"
        >
          {places.map((place) => (
            <li key={`${place.zip}${place.label}`}>
              <button
                type="button"
                onClick={() => {
                  setPicked(place);
                  setPlaces([]);
                }}
                className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-x-3 px-3 py-2 text-left text-sm hover:bg-[#F6F7F9]"
              >
                <span className="min-w-0 break-words">{place.label}</span>
                <span className="font-semibold">C.P. {place.zip}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {message && <Notice kind="warn">{message}</Notice>}
      {picked && (
        <div className="space-y-2 rounded-xl border border-[#103D40] bg-[#E9F1F1] p-3" role="status">
          <p className="break-words text-sm">
            <strong>C.P. {picked.zip}</strong>
            {picked.label && ` · ${picked.label}`}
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
