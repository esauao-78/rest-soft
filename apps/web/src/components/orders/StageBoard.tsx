'use client';

import { useState } from 'react';
import {
  ORDER_STAGE_LABELS,
  calculatePersistedOrderTotalCents,
  formatMxn,
  isOrderSettled,
  orderStage,
  type PersistedOrder,
} from '@mesa-norte/contracts';
import { dayLabel, isPastDay, todayIso } from '@/lib/suite';
import { AdvanceButton } from './AdvanceButton';
import type { OrderDesk } from './desk';

interface Group {
  title: string;
  /** Color de la cabecera */
  color: string;
  orders: PersistedOrder[];
  /** Cuántos mostrar antes de «Mostrar más» */
  limit?: number;
}

/** Terminado del todo: cancelado, o entregado y pagado */
const isClosed = (o: PersistedOrder) =>
  orderStage(o) === 'cancelado' || (orderStage(o) === 'entregado' && isOrderSettled(o));

export function deliveryGroups(orders: PersistedOrder[]): Group[] {
  const at = (stage: ReturnType<typeof orderStage>) => orders.filter((o) => orderStage(o) === stage);
  return [
    { title: 'Pendientes', color: '#48606A', orders: at('pendiente') },
    { title: 'En preparación', color: '#A34700', orders: at('en_preparacion') },
    { title: 'Listo para entregar', color: '#134B9A', orders: at('listo') },
    { title: 'Enviados', color: '#7A5B00', orders: at('enviado') },
    { title: 'Entregados', color: '#0B6640', orders: at('entregado'), limit: 5 },
  ];
}

export function counterGroups(orders: PersistedOrder[], history: PersistedOrder[]): Group[] {
  const live = orders.filter((o) => !isClosed(o));
  const at = (...stages: Array<ReturnType<typeof orderStage>>) =>
    live.filter((o) => stages.includes(orderStage(o)));
  return [
    { title: 'Pendiente', color: '#48606A', orders: at('pendiente') },
    { title: 'En curso', color: '#A34700', orders: at('en_preparacion') },
    { title: 'A entregar', color: '#134B9A', orders: at('listo', 'entregado') },
    {
      title: 'Cerradas (últimas 5)',
      color: '#0B6640',
      orders: history
        .filter(isClosed)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 5),
    },
  ];
}

export function StageBoard({
  desk,
  groups,
  delivery,
  selectedId,
  onSelect,
  onDone,
  onError,
}: {
  desk: OrderDesk;
  groups: Group[];
  delivery: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onDone: (message: string) => Promise<void>;
  onError: (message: string) => void;
}) {
  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <StageTable
          key={group.title}
          {...{ desk, group, delivery, selectedId, onSelect, onDone, onError }}
        />
      ))}
    </div>
  );
}

function StageTable({
  desk,
  group,
  delivery,
  selectedId,
  onSelect,
  onDone,
  onError,
}: Omit<Parameters<typeof StageBoard>[0], 'groups'> & { group: Group }) {
  const [all, setAll] = useState(false);
  const shown = all || !group.limit ? group.orders : group.orders.slice(0, group.limit);
  const th = 'px-3 py-2 text-left text-xs font-semibold text-[#48606A]';
  const td = 'px-3 py-2 align-middle';
  return (
    <section className="overflow-hidden rounded-xl border border-[#DFE5E8] bg-white">
      <h2
        style={{ backgroundColor: group.color }}
        className="flex items-center justify-between px-3 py-2 text-sm font-bold text-white"
      >
        <span>{group.title}</span>
        <span className="tabular-nums">{group.orders.length}</span>
      </h2>
      {shown.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-[#DFE5E8]">
              <tr>
                <th className={th}>Pedido</th>
                <th className={`${th} hidden sm:table-cell`}>Hora</th>
                {delivery ? (
                  <>
                    <th className={`${th} hidden 2xl:table-cell`}>Dirección</th>
                    <th className={`${th} hidden 2xl:table-cell`}>Teléfono</th>
                    <th className={th}>Cliente</th>
                    <th className={`${th} hidden sm:table-cell`}>Repartidor</th>
                    <th className={`${th} hidden sm:table-cell`}>Tiempo</th>
                  </>
                ) : (
                  <>
                    <th className={`${th} hidden sm:table-cell`}>Estado</th>
                    <th className={th}>Cliente</th>
                  </>
                )}
                <th className={`${th} text-right`}>Total</th>
                <th className={th}>
                  <span className="sr-only">Avanzar</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DFE5E8]">
              {shown.map((order) => {
                const past = isPastDay(order.createdAt);
                const stage = orderStage(order);
                const owes = stage !== 'cancelado' && !isOrderSettled(order);
                return (
                  <tr
                    key={order.id}
                    onClick={() => onSelect(order.id)}
                    className={`cursor-pointer ${
                      selectedId === order.id ? 'bg-[#E3EDED]' : 'hover:bg-[#F6F7F9]'
                    }`}
                  >
                    <td className={td}>
                      <button
                        type="button"
                        className="min-h-[44px] whitespace-nowrap font-bold text-[#103D40] underline"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelect(order.id);
                        }}
                      >
                        {order.folio}
                      </button>
                    </td>
                    <td className={`${td} hidden whitespace-nowrap sm:table-cell`}>
                      {past ? (
                        <span className="text-[#8C4300]">
                          {dayLabel(todayIso(new Date(order.createdAt)))}
                        </span>
                      ) : (
                        new Date(order.createdAt).toLocaleTimeString('es-MX', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      )}
                    </td>
                    {delivery ? (
                      <>
                        <td className={`${td} hidden 2xl:table-cell`}>{order.customer?.address}</td>
                        <td className={`${td} hidden whitespace-nowrap 2xl:table-cell`}>
                          {order.customer?.phone}
                        </td>
                        <td className={td}>{order.customer?.name}</td>
                        <td className={`${td} hidden sm:table-cell`}>
                          {order.delivery?.driverName ?? 'Sin asignar'}
                        </td>
                        <td className={`${td} hidden whitespace-nowrap sm:table-cell`}>
                          {order.delivery?.estimatedMinutes
                            ? `${order.delivery.estimatedMinutes} min`
                            : ''}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className={`${td} hidden sm:table-cell`}>{ORDER_STAGE_LABELS[stage]}</td>
                        <td className={td}>{order.customer?.name ?? 'Sin nombre'}</td>
                      </>
                    )}
                    <td className={`${td} whitespace-nowrap text-right font-semibold tabular-nums`}>
                      {formatMxn(calculatePersistedOrderTotalCents(order))}
                      {owes && stage === 'entregado' && (
                        <span className="block text-xs text-[#8C4300]">Falta cobrar</span>
                      )}
                    </td>
                    <td className={`${td} w-14`}>
                      <AdvanceButton
                        compact
                        desk={desk}
                        order={order}
                        onDone={onDone}
                        onError={onError}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {shown.length < group.orders.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="min-h-[44px] w-full border-t border-[#DFE5E8] text-sm font-semibold text-[#103D40]"
        >
          Mostrar más
        </button>
      )}
    </section>
  );
}
