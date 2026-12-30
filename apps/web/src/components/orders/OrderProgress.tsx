'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bike, Check, ChefHat, ClipboardCheck, PackageCheck, type LucideIcon } from 'lucide-react';
import { formatMxn, type LiveDelivery, type OrderStage } from '@mesa-norte/contracts';
import { apiClient, ApiClientError } from '@/lib/api-client';
import { RouteMap, type MapPoint } from '@/components/maps/RouteMap';

export type Tracking = Awaited<ReturnType<typeof apiClient.trackPublicOrder>>['tracking'];

const REFRESH_MS = 20_000;
/** En camino, el mapa sigue de cerca al repartidor */
const LIVE_REFRESH_MS = 10_000;
/** Una ubicación más vieja se avisa: el repartidor cambió de app o perdió señal */
const STALE_MS = 2 * 60_000;

const STEPS: Array<{ stage: OrderStage; label: string; icon: LucideIcon; deliveryOnly?: boolean }> = [
  { stage: 'pendiente', label: 'Recibido', icon: ClipboardCheck },
  { stage: 'en_preparacion', label: 'En preparación', icon: ChefHat },
  { stage: 'listo', label: 'Listo', icon: PackageCheck },
  { stage: 'enviado', label: 'En camino', icon: Bike, deliveryOnly: true },
  { stage: 'entregado', label: 'Entregado', icon: Check },
];

/** Un servidor anterior no manda la etapa */
export function trackingStage(t: Tracking): OrderStage {
  if (t.stage) return t.stage;
  if (t.elaborationStatus === 'borrador') return 'pendiente';
  if (t.elaborationStatus === 'enviado') return 'en_preparacion';
  return t.elaborationStatus as OrderStage;
}

const HEADLINES: Record<OrderStage, string> = {
  pendiente: 'Recibimos tu pedido',
  en_preparacion: 'Estamos preparando tu pedido',
  listo: 'Tu pedido está listo',
  enviado: 'Tu pedido va en camino',
  entregado: 'Pedido entregado',
  cancelado: 'El pedido fue cancelado',
};

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });

/** Cuánto falta, según la etapa; null si el servidor no lo dice */
export function trackingEta(t: Tracking, now = Date.now()): string | null {
  const stage = trackingStage(t);
  if (stage === 'enviado') {
    const live = t.live;
    if (live && live.stopsAhead > 0) {
      return live.stopsAhead === 1
        ? 'El repartidor entrega otro pedido antes del tuyo'
        : `El repartidor entrega ${live.stopsAhead} pedidos antes del tuyo`;
    }
    if (live?.driver && live.path && now - Date.parse(live.driver.measuredAt) < STALE_MS) {
      return live.path.minutes <= 1 ? 'Está por llegar' : `Llega en unos ${live.path.minutes} min`;
    }
  }
  if (stage === 'entregado' || stage === 'cancelado') return null;
  const arrives =
    t.estimatedAt && Date.parse(t.estimatedAt) > now
      ? `Llega cerca de las ${clock(t.estimatedAt)}`
      : null;
  if (!t.readyBy || (stage !== 'pendiente' && stage !== 'en_preparacion')) return arrives;
  const ready =
    Date.parse(t.readyBy) > now ? `Listo cerca de las ${clock(t.readyBy)}` : 'Ya casi está listo';
  return arrives ? `${ready} · ${arrives}` : ready;
}

/** Consulta el pedido y lo mantiene al día hasta que termina */
export function useTracking(token: string | null) {
  const [tracking, setTracking] = useState<Tracking | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stage = tracking ? trackingStage(tracking) : null;
  const done = stage === 'entregado' || stage === 'cancelado';
  const load = useCallback(async () => {
    if (!token) return;
    try {
      setTracking((await apiClient.trackPublicOrder(token)).tracking);
      setError(null);
    } catch (err) {
      setError(
        err instanceof ApiClientError && err.status === 404
          ? 'No encontramos este pedido. Revisa el enlace.'
          : 'Sin conexión. Volvemos a intentar en unos segundos.',
      );
    }
  }, [token]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!token || done) return;
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, stage === 'enviado' ? LIVE_REFRESH_MS : REFRESH_MS);
    return () => clearInterval(timer);
  }, [token, done, stage, load]);
  return { tracking, error };
}

/** Etapas del pedido, de que se recibe a que se entrega */
export function OrderSteps({ tracking }: { tracking: Tracking }) {
  const stage = trackingStage(tracking);
  const steps = STEPS.filter((s) => !s.deliveryOnly || tracking.channel === 'domicilio');
  const current = steps.findIndex((s) => s.stage === stage);
  const times: Partial<Record<OrderStage, string | null>> = {
    pendiente: tracking.createdAt,
    listo: tracking.readyAt,
    enviado: tracking.dispatchedAt,
    entregado: tracking.deliveredAt,
  };
  return (
    <ol className="flex" aria-label="Avance del pedido">
      {steps.map(({ stage: key, label, icon: Icon }, i) => {
        const reached = i <= current;
        return (
          <li
            key={key}
            aria-current={i === current ? 'step' : undefined}
            className="relative flex flex-1 flex-col items-center gap-1.5 text-center"
          >
            {i > 0 && (
              <span
                aria-hidden="true"
                className={`absolute right-1/2 top-5 h-1 w-full ${reached ? 'bg-[#0B6640]' : 'bg-[#DFE5E8]'}`}
              />
            )}
            <span
              className={`relative z-10 flex h-11 w-11 items-center justify-center rounded-full ${
                reached ? 'bg-[#0B6640] text-white' : 'bg-[#DFE5E8] text-[#48606A]'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className={`text-xs ${i === current ? 'font-bold' : 'text-[#48606A]'}`}>
              {label}
            </span>
            {reached && times[key] && (
              <span className="text-xs tabular-nums text-[#48606A]">{clock(times[key])}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** El repartidor acercándose al domicilio */
function LiveMap({ live, driverName }: { live: LiveDelivery; driverName: string }) {
  const { driver, destination, path } = live;
  if (!driver) return null;
  const points: MapPoint[] = [
    { lat: driver.lat, lng: driver.lng, id: 'repartidor', kind: 'repartidor', mark: 'R', label: driverName },
    ...(destination
      ? [
          {
            lat: destination.lat,
            lng: destination.lng,
            id: 'domicilio',
            kind: 'entrega' as const,
            mark: 'Tú',
            label: 'Tu domicilio',
          },
        ]
      : []),
  ];
  const minutes = Math.round((Date.now() - Date.parse(driver.measuredAt)) / 60_000);
  return (
    <div className="space-y-2">
      <RouteMap points={points} paths={path ? [path] : []} label="Mapa de tu entrega" className="h-64" />
      <p className="text-xs text-[#48606A]">
        {minutes < 2 ? 'Ubicación en vivo.' : `Ubicación de hace ${minutes} min.`}
        {destination?.approximate && ' El punto de tu domicilio es aproximado.'}
      </p>
    </div>
  );
}

/** Seguimiento del pedido como lo ve el cliente */
export function OrderProgress({ tracking }: { tracking: Tracking }) {
  const stage = trackingStage(tracking);
  const eta = trackingEta(tracking);
  return (
    <div className="space-y-5 text-[#162A32]">
      <div role="status">
        <h2 className="text-xl font-bold">{HEADLINES[stage]}</h2>
        {eta && <p className="text-base font-semibold text-[#0B6640]">{eta}</p>}
        <p className="text-sm text-[#48606A]">Pedido {tracking.folio}</p>
      </div>
      {stage !== 'cancelado' && <OrderSteps tracking={tracking} />}
      {stage === 'enviado' && tracking.live && (
        <LiveMap live={tracking.live} driverName={tracking.driver?.name ?? 'Repartidor'} />
      )}
      {tracking.driver && stage === 'enviado' && (
        <p className="text-sm">
          Lo lleva <strong>{tracking.driver.name}</strong>.
        </p>
      )}
      {tracking.deliveryPin && (
        <div className="rounded-xl bg-[#FFF5E0] p-4 text-center text-[#8C4300]">
          <p className="text-sm">Dale este código al repartidor cuando recibas tu pedido</p>
          <p className="text-3xl font-bold tracking-[0.3em] tabular-nums">{tracking.deliveryPin}</p>
        </div>
      )}
      <div className="border-t border-[#DFE5E8] pt-4 text-sm">
        <ul className="space-y-1">
          {tracking.items.map((item, i) => (
            <li key={i}>
              {item.quantity} {item.name}
            </li>
          ))}
        </ul>
        {tracking.totalCents !== undefined && (
          <p className="mt-3 flex justify-between text-base font-bold tabular-nums">
            <span>Total</span>
            <span>{formatMxn(tracking.totalCents)}</span>
          </p>
        )}
      </div>
    </div>
  );
}
