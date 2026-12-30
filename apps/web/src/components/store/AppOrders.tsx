'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ORDER_STAGE_LABELS } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { OrderSteps, trackingEta, trackingStage } from '@/components/orders/OrderProgress';
import { forgetCustomer, readOrders, type AppOrder } from '@/lib/restia-app';

type Tracking = Awaited<ReturnType<typeof apiClient.trackPublicOrder>>['tracking'];

const REFRESH_MS = 15_000;
/** Los pedidos viejos ya no cambian: no hace falta consultarlos cada vez */
const LIVE_MS = 24 * 60 * 60_000;

const isLive = (order: AppOrder) => Date.now() - Date.parse(order.createdAt) < LIVE_MS;

/** Pedidos hechos desde este celular */
export function AppOrders({ onBrowse }: { onBrowse: () => void }) {
  const [orders, setOrders] = useState<AppOrder[]>([]);
  const [status, setStatus] = useState<Record<string, Tracking | null>>({});

  useEffect(() => {
    const saved = readOrders();
    setOrders(saved);
    let active = true;
    const load = (list: AppOrder[]) =>
      list.forEach(({ token }) =>
        apiClient
          .trackPublicOrder(token)
          .then(({ tracking }) => active && setStatus((s) => ({ ...s, [token]: tracking })))
          .catch(() => active && setStatus((s) => ({ ...s, [token]: s[token] ?? null }))),
      );
    load(saved);
    const timer = setInterval(() => load(saved.filter(isLive)), REFRESH_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  if (orders.length === 0) {
    return (
      <div className="space-y-3 rounded-2xl border border-[#DFE5E8] bg-white p-8 text-center text-sm">
        <p>Aquí verás los pedidos que hagas desde este celular.</p>
        <button
          type="button"
          onClick={onBrowse}
          className="min-h-[44px] rounded-xl bg-[#BD400D] px-4 font-bold text-white"
        >
          Ver restaurantes
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <ul className="space-y-3">
        {orders.map((order) => {
          const tracking = status[order.token];
          return (
            <li key={order.token} className="rounded-2xl border border-[#DFE5E8] bg-white p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold">{order.restaurant}</h2>
                  <p className="text-[#48606A]">
                    {tracking ? `${tracking.folio} · ` : ''}
                    {new Date(order.createdAt).toLocaleString('es-MX', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </p>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold ${
                    tracking && tracking.elaborationStatus !== 'cancelado'
                      ? 'bg-[#E8F7F0] text-[#0B6640]'
                      : 'bg-[#EEF1F3] text-[#48606A]'
                  }`}
                >
                  {tracking
                    ? ORDER_STAGE_LABELS[trackingStage(tracking)]
                    : tracking === null
                      ? 'Sin información'
                      : 'Consultando…'}
                </span>
              </div>
              {tracking && isLive(order) && trackingStage(tracking) !== 'cancelado' && (
                <div className="mt-4 space-y-3">
                  {trackingEta(tracking) && (
                    <p className="font-bold text-[#0B6640]">{trackingEta(tracking)}</p>
                  )}
                  <OrderSteps tracking={tracking} />
                </div>
              )}
              {tracking && (
                <p className="mt-2">
                  {tracking.items.map((i) => `${i.quantity} ${i.name}`).join(', ')}
                </p>
              )}
              {tracking?.driver && <p className="mt-1">Repartidor: {tracking.driver.name}</p>}
              <Link
                href={`/seguimiento?p=${encodeURIComponent(order.token)}`}
                className="mr-2 mt-3 inline-flex min-h-[44px] items-center rounded-xl bg-[#103D40] px-4 font-bold text-white"
              >
                {tracking?.live?.driver ? 'Ver en el mapa' : 'Ver avance'}
              </Link>
              <Link
                href={`/tienda?slug=${encodeURIComponent(order.slug)}&app=1${order.lines ? `&repetir=${encodeURIComponent(order.token)}` : ''}`}
                className="mt-3 inline-flex min-h-[44px] items-center rounded-xl border border-[#C3CDD2] px-4 font-semibold"
              >
                {order.lines ? 'Pedir otra vez' : 'Pedir otra vez aquí'}
              </Link>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        onClick={() => {
          forgetCustomer();
          setOrders([]);
        }}
        className="min-h-[44px] text-sm font-semibold text-[#9B1C1C] underline"
      >
        Borrar mis datos y pedidos de este celular
      </button>
    </div>
  );
}
