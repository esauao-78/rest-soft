'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { apiClient } from '@/lib/api-client';

/** Regreso de Mercado Pago después de que el Dueño acepta (o no) el permiso */
export default function ConectarMercadoPagoPage() {
  const started = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // El código sirve una sola vez
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    window.history.replaceState(null, '', window.location.pathname);
    if (!code || !state) {
      setFailed(true);
      setMessage('No se dio el permiso en Mercado Pago. Tu cuenta no se conectó.');
      return;
    }
    apiClient
      .completeStorePayments(code, state)
      .then(({ storePayments }) =>
        setMessage(
          `Cuenta ${storePayments.connection?.accountName ?? ''} conectada. Tu tienda ya puede cobrar con Mercado Pago.`,
        ),
      )
      .catch((err: unknown) => {
        setFailed(true);
        setMessage(err instanceof Error ? err.message : 'No se pudo conectar la cuenta.');
      });
  }, []);

  return (
    <main className="mx-auto max-w-lg space-y-4 p-6 text-[#162A32]">
      <h1 className="text-xl font-bold">Mercado Pago</h1>
      <p role={failed ? 'alert' : 'status'} className={failed ? 'text-[#9B1C1C]' : undefined}>
        {message ?? 'Conectando tu cuenta…'}
      </p>
      {message && (
        <Link
          href="/administracion/pagos-cfdi"
          className="inline-flex min-h-[44px] items-center rounded-xl bg-[#BD400D] px-4 text-sm font-bold text-white"
        >
          Volver a Pagos
        </Link>
      )}
    </main>
  );
}
