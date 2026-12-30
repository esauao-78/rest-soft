'use client';

import { useEffect, useRef } from 'react';
import type { DeliveryPath, GeoPoint } from '@mesa-norte/contracts';
import 'leaflet/dist/leaflet.css';
import { useLeaflet } from './use-leaflet';

export type MapPointKind = 'restaurante' | 'repartidor' | 'entrega';

export interface MapPoint extends GeoPoint {
  id: string;
  kind: MapPointKind;
  /** Texto corto dentro del marcador, por ejemplo el número de parada */
  mark: string;
  label: string;
}

const COLORS: Record<MapPointKind, string> = {
  restaurante: '#103D40',
  repartidor: '#134B9A',
  entrega: '#BD400D',
};

/** Paradas, repartidor y camino en el mapa */
export function RouteMap({
  points,
  paths,
  label,
  className = 'h-72',
}: {
  points: MapPoint[];
  paths: DeliveryPath[];
  label: string;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const framed = useRef('');
  const { handle, failed } = useLeaflet(box);
  const drawn = JSON.stringify({ points, paths });

  useEffect(() => {
    if (!handle) return;
    const { L, map } = handle;
    const shown = JSON.parse(drawn) as { points: MapPoint[]; paths: DeliveryPath[] };
    const group = L.featureGroup();
    for (const path of shown.paths) {
      L.polyline(path.line, {
        color: '#134B9A',
        weight: 5,
        opacity: 0.75,
        // Punteada cuando no sigue las calles
        dashArray: path.byStreets ? undefined : '2 10',
        interactive: false,
      }).addTo(group);
    }
    for (const point of shown.points) {
      // Nodos de texto: Leaflet interpreta las cadenas como HTML
      const pin = document.createElement('span');
      pin.textContent = point.mark;
      pin.style.cssText = `display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:50%;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45);background:${COLORS[point.kind]};color:#fff;font:700 14px sans-serif`;
      const label = document.createElement('span');
      label.textContent = point.label;
      L.marker([point.lat, point.lng], {
        icon: L.divIcon({ html: pin, className: '', iconSize: [32, 32], iconAnchor: [16, 16] }),
        title: point.label,
        alt: point.label,
        zIndexOffset: point.kind === 'repartidor' ? 1000 : 0,
      })
        .bindTooltip(label)
        .addTo(group);
    }
    group.addTo(map);
    // El mapa se queda donde lo dejaron, salvo que cambien las paradas o el repartidor salga de él
    const fixed = shown.points
      .filter((p) => p.kind !== 'repartidor')
      .map((p) => `${p.id}${p.lat}${p.lng}`)
      .sort()
      .join();
    const key = `${fixed}|${shown.points.some((p) => p.kind === 'repartidor')}`;
    const lost = shown.points.some(
      (p) => p.kind === 'repartidor' && !map.getBounds().contains([p.lat, p.lng]),
    );
    if (shown.points.length > 0 && (key !== framed.current || lost)) {
      map.fitBounds(group.getBounds(), { padding: [32, 32], maxZoom: 16 });
      framed.current = key;
    }
    return () => {
      group.remove();
    };
  }, [handle, drawn]);

  if (failed) return <p className="text-sm text-[#8C4300]">No se pudo cargar el mapa.</p>;
  return (
    <div
      ref={box}
      role="region"
      aria-label={label}
      className={`relative isolate z-0 w-full overflow-hidden rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] ${className}`}
    />
  );
}
