'use client';

import { useId, useState } from 'react';
import { Camera } from 'lucide-react';
import {
  findCustomerByCard,
  linkedCustomer,
  type CustomerRecord,
  type OrderCustomerInfo,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { BUTTON, INPUT } from '@/components/suite/kit';
import { QrCameraDialog } from './QrCameraDialog';

/** Liga al cliente por su tarjeta: lector, cámara, código o teléfono */
export function MemberCard({
  branchId,
  customers,
  linked,
  onChange,
}: {
  branchId: string;
  customers: CustomerRecord[];
  /** Con quién está ligado ahora, por tarjeta o por teléfono */
  linked: Pick<OrderCustomerInfo, 'customerId' | 'phone'>;
  onChange: (customer: CustomerRecord | null) => void;
}) {
  const inputId = useId();
  const [code, setCode] = useState('');
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Quien sacó su tarjeta después de abrir esta pantalla */
  const [recent, setRecent] = useState<CustomerRecord[]>([]);
  const member = linkedCustomer([...recent, ...customers], linked);

  const search = async (raw: string) => {
    if (!raw.trim() || busy) return;
    setError(null);
    setBusy(true);
    try {
      let found = findCustomerByCard(customers, raw);
      if (!found) {
        const fresh = (await apiClient.getBranchCrm(branchId)).customers;
        found = findCustomerByCard(fresh, raw);
        if (found) setRecent([found]);
      }
      if (!found) throw new Error('No encontré un cliente con esa tarjeta o teléfono.');
      setCode('');
      onChange(found);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo buscar la tarjeta.');
    } finally {
      setBusy(false);
    }
  };

  if (member) {
    return (
      <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-lg bg-[#E8F7F0] px-3 py-2 text-sm text-[#0B6640]">
        <span>
          <span className="font-bold">{member.name}</span> · {member.pointsBalance} puntos
          <span className="block">Suma puntos al pagar.</span>
        </span>
        {linked.customerId && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="min-h-[44px] shrink-0 px-2 font-semibold underline"
          >
            Quitar
          </button>
        )}
      </div>
    );
  }
  return (
    <div>
      <label htmlFor={inputId} className="mb-1 block text-sm font-semibold">
        Tarjeta de puntos (opcional)
      </label>
      <div className="flex gap-2">
        <input
          id={inputId}
          type="text"
          autoComplete="off"
          placeholder="Escanea o escribe el teléfono"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            // El lector termina con Enter: no debe guardar ni cobrar
            e.preventDefault();
            void search(e.currentTarget.value);
          }}
          className={`${INPUT} min-w-0`}
        />
        <button
          type="button"
          aria-label="Escanear con la cámara"
          title="Escanear con la cámara"
          onClick={() => setCamera(true)}
          className={BUTTON.plain}
        >
          <Camera className="h-5 w-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void search(code)}
          className={BUTTON.plain}
        >
          Buscar
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-1 text-sm font-semibold text-[#9B1C1C]">
          {error}
        </p>
      )}
      {camera && (
        <QrCameraDialog
          onClose={() => setCamera(false)}
          onCode={(value) => {
            setCamera(false);
            void search(value);
          }}
        />
      )}
    </div>
  );
}
