'use client';

import { useState } from 'react';
import {
  ORDER_CHANNEL_LABELS,
  calculatePersistedOrderTotalCents,
  formatMxn,
  type PersistedOrder,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { Field, FormDialog, INPUT } from '@/components/suite/kit';

const REASONS = ['El cliente ya no lo quiso', 'Pedido duplicado', 'Error al capturar', 'Prueba'];

export function CancelOrderDialog({
  branchId,
  order,
  canCancelSent,
  onClose,
  onDone,
}: {
  branchId: string;
  order: PersistedOrder;
  /** Sin este permiso, lo que ya está en cocina pide PIN de gerente */
  canCancelSent: boolean;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [pin, setPin] = useState('');
  const active = order.items.filter((i) => i.elaborationStatus !== 'cancelado');
  const sent = active.some((i) => !i.isDraft);
  return (
    <FormDialog
      danger
      title={`Cancelar pedido ${order.folio}`}
      submitLabel="Cancelar pedido"
      dismissLabel="Volver"
      onClose={onClose}
      onSubmit={async () => {
        await apiClient.cancelOrder(branchId, order.id, {
          expectedVersion: order.version,
          reason: reason.trim(),
          managerPin: pin || undefined,
        });
        await onDone(`Pedido ${order.folio} cancelado.`);
      }}
    >
      <p className="text-sm text-[#48606A]">
        {ORDER_CHANNEL_LABELS[order.channel]}
        {order.tableNumber ? ` ${order.tableNumber}` : ''}, {active.length}{' '}
        {active.length === 1 ? 'producto' : 'productos'},{' '}
        {formatMxn(calculatePersistedOrderTotalCents(order))}. Sale de las cuentas por cobrar y queda
        en el historial como cancelado.
        {sent && ' Cocina verá la cancelación.'}
      </p>
      <div className="flex flex-wrap gap-2">
        {REASONS.map((text) => (
          <button
            key={text}
            type="button"
            aria-pressed={reason === text}
            onClick={() => setReason(text)}
            className={`min-h-[44px] rounded-lg border px-3 text-sm font-semibold ${
              reason === text
                ? 'border-[#103D40] bg-[#103D40] text-white'
                : 'border-[#C3CDD2] bg-white text-[#162A32]'
            }`}
          >
            {text}
          </button>
        ))}
      </div>
      <Field label="Motivo">
        <input
          required
          minLength={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className={INPUT}
        />
      </Field>
      {sent && !canCancelSent && (
        <Field label="PIN de gerente" hint="Ya se envió a cocina, por eso se pide autorización.">
          <input
            required
            type="password"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            className={INPUT}
          />
        </Field>
      )}
    </FormDialog>
  );
}
