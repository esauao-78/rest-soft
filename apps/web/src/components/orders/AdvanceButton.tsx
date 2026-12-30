'use client';

import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { orderStage, type OrderStage, type PersistedOrder } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { BUTTON, Field, FormDialog, INPUT, Notice } from '@/components/suite/kit';
import type { OrderDesk } from './desk';

type AdvanceDesk = Pick<OrderDesk, 'branchId' | 'drivers'>;

/** Siguiente paso del pedido, o null si ya terminó */
export function nextStage(order: PersistedOrder): { stage: OrderStage; label: string } | null {
  switch (orderStage(order)) {
    case 'pendiente':
      return { stage: 'en_preparacion', label: 'Enviar ronda a cocina' };
    case 'en_preparacion':
      return { stage: 'listo', label: 'Listo para entregar' };
    case 'listo':
      return order.channel === 'domicilio'
        ? { stage: 'enviado', label: 'Entregar al repartidor' }
        : { stage: 'entregado', label: 'Marcar entregado' };
    case 'enviado':
      return { stage: 'entregado', label: 'Marcar entregado' };
    default:
      return null;
  }
}

export async function sendToKitchen(branchId: string, order: PersistedOrder) {
  await apiClient.addOrderRound(
    branchId,
    order.id,
    { expectedVersion: order.version, sendRound: true },
    `round-${order.id}-v${order.version}`,
  );
}

export function AdvanceButton({
  desk,
  order,
  compact = false,
  onDone,
  onError,
}: {
  desk: AdvanceDesk;
  order: PersistedOrder;
  /** Solo la flecha, para las tablas */
  compact?: boolean;
  onDone: (message: string) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<'driver' | 'pin' | null>(null);
  const next = nextStage(order);
  if (!next) return null;
  const empty = next.stage === 'en_preparacion' && !order.items.some((i) => i.isDraft);

  const advance = async (extra: { driverId?: string; pin?: string } = {}) => {
    if (next.stage === 'en_preparacion') {
      await sendToKitchen(desk.branchId, order);
      return onDone(`Pedido ${order.folio} enviado a cocina.`);
    }
    await apiClient.advanceOrder(desk.branchId, order.id, {
      stage: next.stage,
      expectedVersion: order.version,
      ...extra,
    });
    const done = {
      listo: 'listo para entregar',
      enviado: 'en camino con el repartidor',
      entregado: 'entregado',
    }[next.stage as 'listo' | 'enviado' | 'entregado'];
    await onDone(`Pedido ${order.folio} ${done}.`);
  };
  const press = async () => {
    if (next.stage === 'enviado' && !order.delivery?.driverId) return setAsking('driver');
    if (next.stage === 'entregado' && order.delivery?.pinRequired) return setAsking('pin');
    setBusy(true);
    try {
      await advance();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo cambiar el estado del pedido.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={busy || empty}
        aria-label={compact ? `${next.label}: ${order.folio}` : undefined}
        title={compact ? next.label : empty ? 'Agrega productos primero' : undefined}
        onClick={(e) => {
          e.stopPropagation();
          void press();
        }}
        className={
          compact
            ? 'inline-flex h-11 w-11 items-center justify-center rounded-lg bg-[#134B9A] text-white hover:bg-[#0E3A79] disabled:opacity-40'
            : `${next.stage === 'en_preparacion' ? BUTTON.primary : 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#134B9A] px-4 text-sm font-bold text-white hover:bg-[#0E3A79] disabled:opacity-50'} w-full`
        }
      >
        {!compact && next.label}
        <ArrowRight className="h-5 w-5" aria-hidden="true" />
      </button>
      {asking && (
        <AskDialog
          kind={asking}
          desk={desk}
          order={order}
          onClose={() => setAsking(null)}
          onSubmit={advance}
        />
      )}
    </>
  );
}

function AskDialog({
  kind,
  desk,
  order,
  onClose,
  onSubmit,
}: {
  kind: 'driver' | 'pin';
  desk: AdvanceDesk;
  order: PersistedOrder;
  onClose: () => void;
  onSubmit: (extra: { driverId?: string; pin?: string }) => Promise<void>;
}) {
  const [value, setValue] = useState(kind === 'driver' ? (desk.drivers[0]?.id ?? '') : '');
  return (
    // Los clics de la ventana no deben abrir el renglón de la tabla
    <div onClick={(e) => e.stopPropagation()} role="presentation">
      <FormDialog
        title={kind === 'driver' ? `¿Quién lleva el ${order.folio}?` : `Entregar ${order.folio}`}
        submitLabel={kind === 'driver' ? 'Entregar al repartidor' : 'Marcar entregado'}
        onClose={onClose}
        onSubmit={async () => {
          if (kind === 'driver' && !value) {
            throw new Error('Da de alta un repartidor en Equipo con el perfil Repartidor.');
          }
          await onSubmit(kind === 'driver' ? { driverId: value } : { pin: value.trim() || undefined });
        }}
      >
        {kind === 'driver' ? (
          desk.drivers.length === 0 ? (
            <Notice kind="warn">Todavía no tienes repartidores en esta sucursal.</Notice>
          ) : (
            <Field label="Repartidor">
              <select value={value} onChange={(e) => setValue(e.target.value)} className={INPUT}>
                {desk.drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
          )
        ) : (
          <Field
            label="Código del cliente"
            hint="Son 4 dígitos que el cliente ve en su seguimiento. Dueño y gerente pueden dejarlo vacío."
          >
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className={INPUT}
            />
          </Field>
        )}
      </FormDialog>
    </div>
  );
}
