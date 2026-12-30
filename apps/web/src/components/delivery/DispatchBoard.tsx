'use client';

import {
  calculatePersistedOrderTotalCents,
  formatMxn,
  orderStage,
  type DeliveryTripRecord,
  type GeoPoint,
  type PersistedOrder,
} from '@mesa-norte/contracts';
import { AdvanceButton } from '@/components/orders/AdvanceButton';
import type { OrderDesk } from '@/components/orders/desk';
import { RouteMap, type MapPoint } from '@/components/maps/RouteMap';
import { Badge } from '@/components/suite/kit';

interface BoardProps {
  desk: Pick<OrderDesk, 'branchId' | 'drivers'>;
  orders: PersistedOrder[];
  onDone: (message: string) => Promise<void>;
  onError: (message: string) => void;
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });

const minutesSince = (iso: string) =>
  Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));

const ago = (iso: string) => {
  const minutes = minutesSince(iso);
  return minutes < 1 ? 'hace un momento' : `hace ${minutes} min`;
};

function Empty({ children }: { children: string }) {
  return (
    <p className="rounded-xl border border-[#DFE5E8] bg-white p-6 text-center text-sm text-[#48606A]">
      {children}
    </p>
  );
}

function OrderCard({ order, children }: { order: PersistedOrder; children: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-[#DFE5E8] bg-white p-4 text-sm">
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-base font-bold">
          {order.folio} · {order.customer?.name ?? 'Cliente'}
        </h2>
        <p className="break-words">{order.customer?.address || 'Sin dirección'}</p>
        <p className="tabular-nums text-[#48606A]">
          {formatMxn(calculatePersistedOrderTotalCents(order))} ·{' '}
          {order.paymentStatus === 'pagado' ? 'pagado' : 'por cobrar'}
        </p>
      </div>
      {children}
    </li>
  );
}

/** Pedidos a domicilio que siguen en el restaurante: los listos van primero */
export function ReadyToGo({ desk, orders, onDone, onError }: BoardProps) {
  const waiting = orders
    .filter((o) => ['en_preparacion', 'listo'].includes(orderStage(o)))
    .sort(
      (a, b) =>
        Number(orderStage(b) === 'listo') - Number(orderStage(a) === 'listo') ||
        a.createdAt.localeCompare(b.createdAt),
    );
  if (waiting.length === 0) return <Empty>No hay pedidos a domicilio por salir.</Empty>;
  return (
    <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {waiting.map((order) => (
        <OrderCard key={order.id} order={order}>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={orderStage(order) === 'listo' ? 'ok' : 'warn'}>
              {orderStage(order) === 'listo' ? 'Listo' : 'En cocina'}
            </Badge>
            <span className="text-[#48606A]">
              Pedido {ago(order.createdAt)}
              {order.delivery?.driverName && ` · Lo lleva ${order.delivery.driverName}`}
            </span>
          </div>
          <AdvanceButton desk={desk} order={order} onDone={onDone} onError={onError} />
        </OrderCard>
      ))}
    </ul>
  );
}

/** Dónde anda cada repartidor y qué lleva */
export function OnTheWay({
  desk,
  orders,
  trips,
  origin,
  onDone,
  onError,
}: BoardProps & { trips: DeliveryTripRecord[]; origin: GeoPoint | null }) {
  if (trips.length === 0) return <Empty>Nadie anda repartiendo en este momento.</Empty>;

  const byDriver = new Map<string, DeliveryTripRecord[]>();
  for (const trip of trips) {
    byDriver.set(trip.driverUserId, [...(byDriver.get(trip.driverUserId) ?? []), trip]);
  }
  const drivers = [...byDriver.values()].map((list) =>
    list.sort((a, b) => a.stopIndex - b.stopIndex || a.dispatchedAt.localeCompare(b.dispatchedAt)),
  );
  const points: MapPoint[] = [
    ...(origin
      ? [{ ...origin, id: 'r', kind: 'restaurante' as const, mark: 'R', label: 'Restaurante' }]
      : []),
    ...drivers.flatMap((list) => {
      const last = list.find((t) => t.lastLocation)?.lastLocation;
      const { driverName, driverUserId } = list[0]!;
      return [
        ...list.flatMap((trip, i) =>
          trip.destination
            ? [
                {
                  lat: trip.destination.lat,
                  lng: trip.destination.lng,
                  id: trip.id,
                  kind: 'entrega' as const,
                  mark: String(i + 1),
                  label: `${trip.orderFolio} · ${driverName}`,
                },
              ]
            : [],
        ),
        ...(last
          ? [
              {
                lat: last.lat,
                lng: last.lng,
                id: driverUserId,
                kind: 'repartidor' as const,
                mark: driverName.trim().charAt(0).toUpperCase() || '•',
                label: `${driverName}, ${ago(last.measuredAt)}`,
              },
            ]
          : []),
      ];
    }),
  ];

  return (
    <div className="space-y-4">
      {points.length > 0 && (
        <RouteMap
          points={points}
          paths={[]}
          label="Mapa de repartidores y entregas"
          className="h-80"
        />
      )}
      {drivers.map((list) => {
        const last = list.find((t) => t.lastLocation)?.lastLocation;
        return (
          <section key={list[0]!.driverUserId} className="space-y-2">
            <h2 className="text-base font-bold">{list[0]!.driverName}</h2>
            <p className="text-sm text-[#48606A]">
              {last
                ? `Ubicación de ${ago(last.measuredAt)}`
                : 'Sin ubicación: no tiene abierta la app del repartidor.'}
            </p>
            <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {list.map((trip, i) => {
                const order = orders.find((o) => o.id === trip.orderId);
                return (
                  order && (
                    <OrderCard key={trip.id} order={order}>
                      <p className="text-[#48606A]">
                        Entrega {i + 1} de {list.length} · salió a las {time(trip.dispatchedAt)}
                      </p>
                      <AdvanceButton desk={desk} order={order} onDone={onDone} onError={onError} />
                    </OrderCard>
                  )
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
