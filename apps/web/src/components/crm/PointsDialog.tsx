'use client';

import { useRef, useState } from 'react';
import type { CustomerRecord } from '@mesa-norte/contracts';
import { Field, FormDialog, INPUT } from '@/components/suite/kit';
import { apiClient } from '@/lib/api-client';

/** Suma o quita puntos a mano; el motivo queda en el historial del cliente */
export function PointsDialog({
  customer,
  branchId,
  onClose,
  onSaved,
}: {
  customer: CustomerRecord;
  branchId: string;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [action, setAction] = useState<'sumar' | 'quitar'>('sumar');
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  // Un reintento del mismo ajuste no suma dos veces
  const eventKey = useRef(`manual-${customer.id}-${Date.now()}`);

  const save = async () => {
    const amount = Number(points);
    if (!Number.isInteger(amount) || amount < 1) throw new Error('Escribe cuántos puntos.');
    if (action === 'quitar' && amount > customer.pointsBalance) {
      throw new Error(`Solo tiene ${customer.pointsBalance} puntos.`);
    }
    if (reason.trim().length < 3) throw new Error('Escribe el motivo.');
    const res = await apiClient.applyLoyaltyEvent(branchId, {
      customerId: customer.id,
      type: action === 'sumar' ? 'acumulacion' : 'reversion_reembolso',
      points: amount,
      reference: `Ajuste: ${reason.trim()}`,
      eventKey: eventKey.current,
    });
    await onSaved(`${customer.name} tiene ahora ${res.customer.pointsBalance} puntos.`);
  };

  return (
    <FormDialog
      title={`Puntos de ${customer.name}`}
      submitLabel={action === 'sumar' ? 'Sumar puntos' : 'Quitar puntos'}
      onSubmit={save}
      onClose={onClose}
    >
      <p className="text-sm">Saldo actual: {customer.pointsBalance} puntos</p>
      <Field label="Movimiento">
        <select
          value={action}
          onChange={(e) => setAction(e.target.value as 'sumar' | 'quitar')}
          className={INPUT}
        >
          <option value="sumar">Sumar</option>
          <option value="quitar">Quitar</option>
        </select>
      </Field>
      <Field label="Puntos">
        <input
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          required
          value={points}
          onChange={(e) => setPoints(e.target.value)}
          className={INPUT}
        />
      </Field>
      <Field label="Motivo">
        <input
          required
          maxLength={120}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className={INPUT}
        />
      </Field>
    </FormDialog>
  );
}
