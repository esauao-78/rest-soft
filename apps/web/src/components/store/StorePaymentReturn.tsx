'use client';

import { useEffect, useRef, useState } from 'react';
import { formatMxn, type StorePaymentPublicState } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';

const EVERY_MS = 5_000;
/** Después de esto basta con recargar la página */
const MAX_CHECKS = 60;

/** Estado del pago al volver de Mercado Pago; consulta hasta tener un resultado */
export function StorePaymentReturn({
  token,
  paymentId,
  onPaid,
}: {
  token: string;
  paymentId?: string;
  onPaid: (trackingToken: string) => void;
}) {
  const [state, setState] = useState<StorePaymentPublicState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const paid = useRef(onPaid);
  paid.current = onPaid;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    let checks = 0;
    const check = async () => {
      let waiting = true;
      try {
        const { payment } = await apiClient.getStorefrontPayment(token, paymentId);
        if (!active) return;
        setState(payment);
        setError(null);
        waiting = payment.status === 'pending' || payment.status === 'refund_due';
        if (payment.status === 'paid' && payment.trackingToken) paid.current(payment.trackingToken);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'No se pudo consultar tu pago.');
      }
      checks += 1;
      if (waiting && checks < MAX_CHECKS) timer = setTimeout(() => void check(), EVERY_MS);
    };
    void check();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [token, paymentId]);

  const good = state?.status === 'paid';
  return (
    <section
      role="status"
      className={`space-y-3 rounded-2xl border-2 p-5 text-sm ${
        good
          ? 'border-[#9AD8BC] bg-[#E8F7F0] text-[#0B6640]'
          : 'border-[#F5C26B] bg-[#FFFBEB] text-[#8C4300]'
      }`}
    >
      <h2 className="text-base font-extrabold">
        {state ? `Tu pago de ${formatMxn(state.amountCents)}` : 'Tu pago'}
      </h2>
      <p>{error ?? state?.message ?? 'Consultando tu pago…'}</p>
      {state?.url && (
        <a
          href={state.url}
          className="inline-flex min-h-[44px] items-center rounded-xl bg-[#BD400D] px-4 font-bold text-white"
        >
          Volver a Mercado Pago
        </a>
      )}
    </section>
  );
}
