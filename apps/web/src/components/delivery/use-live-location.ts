import { useCallback, useEffect, useRef, useState } from 'react';

const SEND_MS = 10_000;

export type LocationState = 'apagada' | 'activa' | 'sin_permiso' | 'sin_senal';

/**
 * Manda la ubicación mientras `active` y la app esté en pantalla. Los navegadores la pausan
 * al cambiar de app o apagar la pantalla, por eso también se pide que no se apague.
 */
export function useLiveLocation(
  active: boolean,
  send: (point: { lat: number; lng: number; accuracyMeters: number }) => Promise<unknown>,
) {
  const [enabled, setEnabled] = useState(false);
  const [state, setState] = useState<LocationState>('apagada');
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const sendRef = useRef(send);
  sendRef.current = send;

  // Si ya dio permiso antes, empieza sola
  useEffect(() => {
    if (!navigator.permissions?.query) return;
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((permission) => permission.state === 'granted' && setEnabled(true))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!active || !enabled) return;
    if (!navigator.geolocation) {
      setState('sin_permiso');
      return;
    }
    let last = 0;
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        setState('activa');
        setPoint({ lat: coords.latitude, lng: coords.longitude });
        if (Date.now() - last < SEND_MS) return;
        last = Date.now();
        sendRef
          .current({
            lat: coords.latitude,
            lng: coords.longitude,
            accuracyMeters: coords.accuracy,
          })
          // Sin red se manda el siguiente punto en cuanto llegue
          .catch(() => {
            last = 0;
          });
      },
      (err) => setState(err.code === err.PERMISSION_DENIED ? 'sin_permiso' : 'sin_senal'),
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 30_000 },
    );
    let lock: WakeLockSentinel | null = null;
    let closed = false;
    const keepAwake = () => {
      if (document.hidden) return;
      navigator.wakeLock
        ?.request('screen')
        .then((sentinel) => {
          if (closed) void sentinel.release();
          else lock = sentinel;
        })
        .catch(() => undefined);
    };
    keepAwake();
    document.addEventListener('visibilitychange', keepAwake);
    return () => {
      closed = true;
      navigator.geolocation.clearWatch(watch);
      document.removeEventListener('visibilitychange', keepAwake);
      void lock?.release().catch(() => undefined);
      setState('apagada');
      setPoint(null);
    };
  }, [active, enabled]);

  return { state, point, start: useCallback(() => setEnabled(true), []) };
}
