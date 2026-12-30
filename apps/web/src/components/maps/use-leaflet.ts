import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Map as LeafletMap } from 'leaflet';

type Leaflet = typeof import('leaflet');

export interface MapHandle {
  L: Leaflet;
  map: LeafletMap;
}

/** Crea un mapa de OpenStreetMap dentro de `box` y lo desmonta con la pantalla */
export function useLeaflet(box: RefObject<HTMLDivElement | null>) {
  const [handle, setHandle] = useState<MapHandle | null>(null);
  const [failed, setFailed] = useState(false);
  const created = useRef<LeafletMap | null>(null);
  useEffect(() => {
    let active = true;
    import('leaflet')
      .then((module) => {
        if (!active || !box.current) return;
        const L = (module.default ?? module) as Leaflet;
        // La rueda del ratón sigue moviendo la página
        const map = L.map(box.current, { scrollWheelZoom: false }).setView([23.6, -102.5], 5);
        map.attributionControl.setPrefix(false);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution:
            '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
        }).addTo(map);
        created.current = map;
        setHandle({ L, map });
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      created.current?.remove();
      created.current = null;
      setHandle(null);
    };
  }, [box]);
  return { handle, failed };
}
