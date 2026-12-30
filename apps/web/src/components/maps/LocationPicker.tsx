'use client';

import { useEffect, useRef, useState } from 'react';
import { LocateFixed } from 'lucide-react';
import { cleanPoint, type GeoPoint } from '@mesa-norte/contracts';
import 'leaflet/dist/leaflet.css';
import { useLeaflet } from './use-leaflet';

/** Marca un punto tocando el mapa, moviendo el marcador o con la ubicación del equipo */
export function LocationPicker({
  value,
  onChange,
  center,
  label,
}: {
  value: GeoPoint | null;
  onChange: (point: GeoPoint) => void;
  /** Hacia dónde mirar mientras no hay punto */
  center: GeoPoint | null;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const { handle, failed } = useLeaflet(box);
  const [message, setMessage] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const change = useRef(onChange);
  change.current = onChange;

  const pick = (point: { lat: number; lng: number }) => {
    const clean = cleanPoint({ lat: point.lat, lng: point.lng });
    setMessage(clean ? null : 'Ese punto está fuera de México.');
    if (clean) change.current(clean);
  };
  const pickRef = useRef(pick);
  pickRef.current = pick;

  useEffect(() => {
    if (!handle) return;
    const onClick = (e: { latlng: GeoPoint }) => pickRef.current(e.latlng);
    handle.map.on('click', onClick);
    return () => {
      handle.map.off('click', onClick);
    };
  }, [handle]);

  const lat = value?.lat;
  const lng = value?.lng;
  useEffect(() => {
    if (!handle || lat === undefined || lng === undefined) return;
    const { L, map } = handle;
    const pin = document.createElement('span');
    pin.style.cssText =
      'display:block;width:26px;height:26px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#BD400D;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.5)';
    const marker = L.marker([lat, lng], {
      draggable: true,
      title: 'Mueve el marcador',
      alt: 'Punto elegido',
      icon: L.divIcon({ html: pin, className: '', iconSize: [26, 26], iconAnchor: [13, 31] }),
    }).addTo(map);
    marker.on('dragend', () => pickRef.current(marker.getLatLng()));
    if (map.getZoom() < 14) map.setView([lat, lng], 16);
    else if (!map.getBounds().contains([lat, lng])) map.panTo([lat, lng]);
    return () => {
      marker.remove();
    };
  }, [handle, lat, lng]);

  const centerLat = center?.lat;
  const centerLng = center?.lng;
  useEffect(() => {
    if (!handle || lat !== undefined || centerLat === undefined || centerLng === undefined) return;
    handle.map.setView([centerLat, centerLng], 14);
  }, [handle, lat, centerLat, centerLng]);

  const locate = () => {
    if (!navigator.geolocation) {
      setMessage('Este equipo no da su ubicación. Toca el mapa.');
      return;
    }
    setAsking(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setAsking(false);
        pick({ lat: coords.latitude, lng: coords.longitude });
      },
      () => {
        setAsking(false);
        setMessage('No se pudo leer tu ubicación. Da permiso en el navegador o toca el mapa.');
      },
      { enableHighAccuracy: true, timeout: 12_000 },
    );
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={locate}
        disabled={asking}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#C3CDD2] bg-white px-3 text-sm font-semibold text-[#162A32] disabled:opacity-50"
      >
        <LocateFixed className="h-4 w-4" aria-hidden="true" />
        {asking ? 'Buscando…' : 'Usar mi ubicación'}
      </button>
      <div
        ref={box}
        role="region"
        aria-label={label}
        className="relative isolate z-0 h-56 w-full overflow-hidden rounded-xl border border-[#DFE5E8] bg-[#F6F7F9]"
      />
      {(message || failed) && (
        <p role="status" className="text-sm font-semibold text-[#8C4300]">
          {failed ? 'No se pudo cargar el mapa. Puedes continuar sin él.' : message}
        </p>
      )}
    </div>
  );
}
