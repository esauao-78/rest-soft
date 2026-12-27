'use client';

import { useEffect, useState } from 'react';
import { OrderProgress, useTracking } from '@/components/orders/OrderProgress';

/** Página pública que el restaurante le comparte al cliente */
export default function SeguimientoPage() {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get('p'));
    setReady(true);
  }, []);
  const { tracking, error } = useTracking(token);
  return (
    <main className="min-h-screen bg-[#F6F7F9] px-4 py-8">
      <div className="mx-auto max-w-md space-y-4">
        {tracking?.businessName && (
          <h1 className="text-center text-lg font-bold text-[#103D40]">{tracking.businessName}</h1>
        )}
        <div className="rounded-2xl border border-[#DFE5E8] bg-white p-5">
          {tracking ? (
            <OrderProgress tracking={tracking} />
          ) : (
            !error && <p>{ready && !token ? 'Falta el enlace de tu pedido.' : 'Buscando tu pedido…'}</p>
          )}
          {error && (
            <p role="alert" className={`text-sm text-[#9B1C1C] ${tracking ? 'mt-4' : ''}`}>
              {error}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
