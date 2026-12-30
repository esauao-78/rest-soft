'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Banknote, Navigation, Phone, RefreshCw, Route } from 'lucide-react';
import {
  DELIVERY_PAYMENT_METHODS,
  formatMxn,
  PAYMENT_METHOD_LABELS,
  type DriverRun,
  type DriverStop,
  type PaymentMethod,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { locateAddress } from '@/lib/geocode';
import { useLiveLocation } from '@/components/delivery/use-live-location';
import { RouteMap, type MapPoint } from '@/components/maps/RouteMap';
import { useBranchSession, useResource } from '@/components/suite/hooks';
import {
  Badge,
  BUTTON,
  Facts,
  Field,
  FormDialog,
  HEADER_LINK,
  INPUT,
  Notice,
  SuiteShell,
} from '@/components/suite/kit';

const REFRESH_MS = 25_000;

/** Con punto dudoso, Google Maps busca por la dirección escrita */
const mapsPlace = (stop: DriverStop, place: DriverRun['place']) =>
  stop.destination && !stop.destination.approximate
    ? `${stop.destination.lat},${stop.destination.lng}`
    : [stop.address, place?.city, place?.state].filter(Boolean).join(', ');

function mapsUrl(stops: DriverStop[], place: DriverRun['place']): string {
  const query = new URLSearchParams({ api: '1', travelmode: 'driving' });
  query.set('destination', mapsPlace(stops.at(-1)!, place));
  if (stops.length > 1) {
    query.set('waypoints', stops.slice(0, -1).map((s) => mapsPlace(s, place)).join('|'));
  }
  return `https://www.google.com/maps/dir/?${query}`;
}

export default function RepartidorPage() {
  const { branchId, label, error: sessionError } = useBranchSession();
  const { data: run, error, loading, reload } = useResource<DriverRun>(branchId, () =>
    apiClient.getDriverRun(branchId!),
  );
  const [delivering, setDelivering] = useState<DriverStop | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const stops = run?.stops ?? [];

  const { state: gps, point, start } = useLiveLocation(stops.length > 0, (p) =>
    apiClient.sendDriverLocation(branchId!, p),
  );

  useEffect(() => {
    if (!branchId) return;
    const refresh = () => {
      if (!document.hidden) void reload();
    };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [branchId, reload]);

  // Ubica en el mapa las direcciones que el cliente no marcó, una por una
  const searched = useRef(new Set<string>());
  useEffect(() => {
    if (!run || !branchId) return;
    const missing = run.stops.filter((s) => !s.destination && !searched.current.has(s.tripId));
    if (missing.length === 0) return;
    missing.forEach((s) => searched.current.add(s.tripId));
    void (async () => {
      let found = false;
      for (const stop of missing) {
        const spot = await locateAddress(stop.address, run).catch(() => null);
        if (spot) {
          await apiClient.setTripDestination(branchId, stop.tripId, spot).catch(() => undefined);
          found = true;
        }
        // El buscador de OpenStreetMap permite una consulta por segundo
        await new Promise((done) => setTimeout(done, 1_100));
      }
      if (found) await reload();
    })();
  }, [run, branchId, reload]);

  const arrange = useCallback(
    async (firstTripId?: string) => {
      setBusy(true);
      setMessage(null);
      try {
        await apiClient.arrangeDriverRoute(branchId!, firstTripId);
        await reload();
        setMessage({
          kind: 'ok',
          text: firstTripId ? 'Ruta acomodada con esa entrega primero.' : 'Ruta acomodada.',
        });
      } catch (err) {
        setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Intenta de nuevo.' });
      } finally {
        setBusy(false);
      }
    },
    [branchId, reload],
  );

  const points: MapPoint[] = run
    ? [
        ...(run.origin
          ? [{ ...run.origin, id: 'r', kind: 'restaurante' as const, mark: 'R', label: 'Restaurante' }]
          : []),
        ...stops.flatMap((s, i) =>
          s.destination
            ? [
                {
                  lat: s.destination.lat,
                  lng: s.destination.lng,
                  id: s.tripId,
                  kind: 'entrega' as const,
                  mark: String(i + 1),
                  label: `${i + 1}. ${s.folio} · ${s.customerName}`,
                },
              ]
            : [],
        ),
        ...(point
          ? [{ ...point, id: 'yo', kind: 'repartidor' as const, mark: 'Yo', label: 'Tu ubicación' }]
          : []),
      ]
    : [];
  const failure = sessionError ?? error;

  return (
    <SuiteShell
      title="Mis entregas"
      label={run ? `${run.driverName} · ${label}` : label}
      actions={
        <button type="button" onClick={() => void reload()} className={HEADER_LINK}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Actualizar
        </button>
      }
    >
      <div className="mx-auto max-w-lg space-y-4">
        {failure && <Notice kind="error">{failure}</Notice>}
        {message && (
          <Notice kind={message.kind} onClose={() => setMessage(null)}>
            {message.text}
          </Notice>
        )}
        {!run && !failure && <p className="text-sm text-[#48606A]">Cargando tus entregas…</p>}
        {run && !run.isDriver && stops.length === 0 && (
          <Notice kind="warn">
            Esta pantalla es para el celular del repartidor. Entra con la cuenta de alguien que tenga
            el perfil Repartidor en Equipo para ver sus entregas.
          </Notice>
        )}

        {run && stops.length > 0 && (
          <>
            {gps !== 'activa' && (
              <div className="space-y-2 rounded-xl border border-[#F5C26B] bg-[#FFF8E8] p-4 text-sm text-[#5C3A00]">
                <p className="font-semibold">
                  {gps === 'sin_permiso'
                    ? 'El celular no da permiso de ubicación. Actívalo en los ajustes del navegador.'
                    : gps === 'sin_senal'
                      ? 'Buscando la señal de GPS…'
                      : 'Comparte tu ubicación para que el cliente vea por dónde vas.'}
                </p>
                {gps === 'apagada' && (
                  <button type="button" onClick={start} className={`${BUTTON.dark} w-full`}>
                    Compartir mi ubicación
                  </button>
                )}
              </div>
            )}
            {points.length > 0 && (
              <RouteMap
                points={points}
                paths={run.path ? [run.path] : []}
                label="Mapa de tu ruta"
              />
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm">
                <strong>{stops.length === 1 ? '1 entrega' : `${stops.length} entregas`}</strong>
                {run.path && ` · unos ${run.path.km} km, ${run.path.minutes} min de camino`}
              </p>
              {stops.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void arrange()}
                    className={BUTTON.plain}
                  >
                    <Route className="h-4 w-4" aria-hidden="true" />
                    Mejor ruta
                  </button>
                  <a
                    href={mapsUrl(stops, run.place)}
                    target="_blank"
                    rel="noreferrer"
                    className={BUTTON.plain}
                  >
                    Ver todo en Google Maps
                  </a>
                </div>
              )}
            </div>
            <ol className="space-y-3">
              {stops.map((stop, i) => (
                <StopCard
                  key={stop.tripId}
                  stop={stop}
                  place={run.place}
                  number={i + 1}
                  busy={busy}
                  onFirst={i > 0 ? () => void arrange(stop.tripId) : null}
                  onDeliver={() => setDelivering(stop)}
                />
              ))}
            </ol>
            <p className="text-xs text-[#48606A]">
              Deja esta pantalla abierta mientras repartes. Al pasar a Google Maps el celular pausa
              tu ubicación; vuelve aquí para que el cliente te siga viendo.
            </p>
          </>
        )}

        {run && stops.length === 0 && run.isDriver && (
          <p className="rounded-xl border border-[#DFE5E8] bg-white p-6 text-center text-sm text-[#48606A]">
            No llevas entregas. Aparecen aquí cuando el restaurante te da el pedido.
          </p>
        )}

        {run && run.upcoming.length > 0 && (
          <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
            <h2 className="text-sm font-bold">Por recoger en el restaurante</h2>
            <ul className="mt-2 divide-y divide-[#EDF1F3] text-sm">
              {run.upcoming.map((o) => (
                <li key={o.orderId} className="flex items-start justify-between gap-3 py-2">
                  <span className="min-w-0 break-words">
                    <strong>{o.folio}</strong> · {o.address}
                  </span>
                  <Badge tone={o.ready ? 'ok' : 'muted'}>{o.ready ? 'Listo' : 'En cocina'}</Badge>
                </li>
              ))}
            </ul>
          </section>
        )}

        {run?.isDriver && (
          <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
            <h2 className="flex items-center gap-2 text-sm font-bold">
              <Banknote className="h-5 w-5 text-[#0B6640]" aria-hidden="true" />
              Efectivo que debes entregar en caja
            </h2>
            <p className="mt-1 text-3xl font-bold tabular-nums">{formatMxn(run.cash.cashCents)}</p>
            <p className="text-xs text-[#48606A]">
              {run.deliveredToday === 1 ? '1 entrega hoy' : `${run.deliveredToday} entregas hoy`}. Si
              te dieron cambio para salir, súmalo.
            </p>
            {run.cash.collections.length > 0 && (
              <Facts
                rows={run.cash.collections.map(
                  (c) =>
                    [
                      `${c.folio} · ${PAYMENT_METHOD_LABELS[c.method]}`,
                      formatMxn(c.amountCents),
                    ] as const,
                )}
              />
            )}
          </section>
        )}
      </div>
      {delivering && branchId && (
        <DeliverDialog
          branchId={branchId}
          stop={delivering}
          onClose={() => setDelivering(null)}
          onDone={async () => {
            setMessage({ kind: 'ok', text: `Pedido ${delivering.folio} entregado.` });
            await reload();
          }}
        />
      )}
    </SuiteShell>
  );
}

function StopCard({
  stop,
  place,
  number,
  busy,
  onFirst,
  onDeliver,
}: {
  stop: DriverStop;
  place: DriverRun['place'];
  number: number;
  busy: boolean;
  onFirst: (() => void) | null;
  onDeliver: () => void;
}) {
  const current = number === 1;
  return (
    <li
      className={`space-y-3 rounded-xl border bg-white p-4 text-sm ${current ? 'border-2 border-[#BD400D]' : 'border-[#DFE5E8]'}`}
    >
      <div className="flex items-start gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#BD400D] font-bold text-white">
          {number}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-base font-bold">{stop.customerName}</h2>
          <p className="break-words">{stop.address}</p>
          <p className="text-xs text-[#48606A]">
            {stop.folio} · {stop.items.map((i) => `${i.quantity} ${i.name}`).join(', ')}
          </p>
        </div>
      </div>
      {stop.comment && <Notice kind="warn">{stop.comment}</Notice>}
      {stop.destination?.approximate && (
        <p className="text-xs font-semibold text-[#8C4300]">
          El punto del mapa es aproximado; guíate por la dirección.
        </p>
      )}
      {!stop.destination && (
        <p className="text-xs font-semibold text-[#8C4300]">
          No encontramos la dirección en el mapa. «Navegar» la busca en Google Maps.
        </p>
      )}
      <p className="font-bold tabular-nums">
        {stop.dueCents > 0
          ? `Cobrar ${formatMxn(stop.dueCents)} · ${PAYMENT_METHOD_LABELS[stop.suggestedMethod]}`
          : 'Ya está pagado, no cobres'}
      </p>
      <div className="flex flex-wrap gap-2">
        <a
          href={mapsUrl([stop], place)}
          target="_blank"
          rel="noreferrer"
          className={`${current ? BUTTON.dark : BUTTON.plain} flex-1`}
        >
          <Navigation className="h-4 w-4" aria-hidden="true" />
          Navegar
        </a>
        {stop.phone && (
          <a
            href={`tel:${stop.phone.replace(/[^\d+]/g, '')}`}
            className={BUTTON.plain}
            aria-label={`Llamar a ${stop.customerName}`}
          >
            <Phone className="h-4 w-4" aria-hidden="true" />
            Llamar
          </a>
        )}
        {onFirst && (
          <button type="button" disabled={busy} onClick={onFirst} className={BUTTON.plain}>
            Ir primero aquí
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={onDeliver}
        className={`${current ? BUTTON.primary : BUTTON.plain} w-full`}
      >
        Marcar entregado
      </button>
    </li>
  );
}

function DeliverDialog({
  branchId,
  stop,
  onClose,
  onDone,
}: {
  branchId: string;
  stop: DriverStop;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [method, setMethod] = useState<PaymentMethod>(stop.suggestedMethod);
  const [pin, setPin] = useState('');
  return (
    <FormDialog
      title={`Entregar ${stop.folio}`}
      submitLabel="Marcar entregado"
      onClose={onClose}
      onSubmit={async () => {
        await apiClient.deliverTrip(branchId, stop.tripId, {
          pin: stop.pinRequired ? pin.trim() : undefined,
          paymentMethod: stop.dueCents > 0 ? method : undefined,
        });
        await onDone();
      }}
    >
      <p className="text-sm">
        {stop.customerName} · {stop.address}
      </p>
      {stop.dueCents > 0 ? (
        <Field label={`¿Cómo te pagó los ${formatMxn(stop.dueCents)}?`}>
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value as PaymentMethod)}
            className={INPUT}
          >
            {DELIVERY_PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_METHOD_LABELS[m]}
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <Notice kind="ok">Ya está pagado, no cobres nada.</Notice>
      )}
      {stop.pinRequired && (
        <Field label="Código del cliente" hint="Son 4 dígitos que el cliente ve en su seguimiento.">
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            required
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            className={INPUT}
          />
        </Field>
      )}
    </FormDialog>
  );
}
