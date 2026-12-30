'use client';

import { useState } from 'react';
import {
  DEFAULT_PREP_MINUTES,
  type GeoPoint,
  type LogisticsBranchPolicy,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { LocationPicker } from '@/components/maps/LocationPicker';
import { Field, FormDialog, INPUT, Toggle } from '@/components/suite/kit';

export function DispatchSettings({
  branchId,
  policy,
  onClose,
  onDone,
}: {
  branchId: string;
  policy: LogisticsBranchPolicy;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const [origin, setOrigin] = useState<GeoPoint | null>(policy.origin ?? null);
  const [minutes, setMinutes] = useState(String(policy.prepMinutes ?? DEFAULT_PREP_MINUTES));
  const [pin, setPin] = useState(policy.requireDeliveryPin);
  return (
    <FormDialog
      title="Ajustes de reparto"
      submitLabel="Guardar"
      onClose={onClose}
      onSubmit={async () => {
        await apiClient.updateLogisticsPolicy(branchId, {
          origin,
          prepMinutes: Number(minutes),
          requireDeliveryPin: pin,
        });
        await onDone('Ajustes de reparto guardados.');
      }}
    >
      <Field
        label="Minutos que tarda cocina normalmente"
        hint="El cliente ve en su seguimiento a qué hora estará listo su pedido."
      >
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={240}
          required
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
          className={INPUT}
        />
      </Field>
      <div>
        <Toggle label="Pedir código de 4 dígitos al entregar" checked={pin} onChange={setPin} />
        <p className="text-xs text-[#48606A]">
          El cliente lo ve en su seguimiento y se lo dice al repartidor.
        </p>
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Ubicación del restaurante</h3>
        <p className="text-xs text-[#48606A]">
          Toca el mapa donde está tu local. De ahí salen las rutas de entrega.
        </p>
        <LocationPicker
          value={origin}
          onChange={setOrigin}
          center={null}
          label="Mapa para marcar el restaurante"
        />
      </div>
    </FormDialog>
  );
}
