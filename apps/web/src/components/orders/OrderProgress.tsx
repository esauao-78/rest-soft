'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bike, Check, ChefHat, ClipboardCheck, PackageCheck, type LucideIcon } from 'lucide-react';
import { formatMxn, type OrderStage } from '@mesa-norte/contracts';
import { apiClient, ApiClientError } from '@/lib/api-client';

export type Tracking = Awaited<ReturnType<typeof apiClient.trackPublicOrder>>['tracking'];

const REFRESH_MS = 20_000;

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
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [token, done, load]);
  return { tracking, error };
}

/** Barra de progreso del pedido como la ve el cliente */
export function OrderProgress({ tracking }: { tracking: Tracking }) {
  const stage = trackingStage(tracking);
  const steps = STEPS.filter((s) => !s.deliveryOnly || tracking.channel === 'domicilio');
  const current = steps.findIndex((s) => s.stage === stage);
  const eta =
    tracking.estimatedAt && stage !== 'entregado' && stage !== 'cancelado'
      ? new Date(tracking.estimatedAt).toLocaleTimeString('es-MX', {
          hour: 'numeric',
          minute: '2-digit',
        })
      : null;
  return (
    <div className="space-y-5 text-[#162A32]">
      <div role="status">
        <h2 className="text-xl font-bold">{HEADLINES[stage]}</h2>
        <p className="text-sm text-[#48606A]">
          Pedido {tracking.folio}
          {eta && ` · Llega cerca de las ${eta}`}
        </p>
      </div>
      {stage !== 'cancelado' && (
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
              </li>
            );
          })}
        </ol>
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
