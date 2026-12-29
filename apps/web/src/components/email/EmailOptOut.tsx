'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { PublicEmailOptOut } from '@mesa-norte/contracts';
import { suiteApi } from '@/lib/suite-api';

/** Página que abre quien ya no quiere recibir correos */
export function EmailOptOut({ token }: { token: string }) {
  const [info, setInfo] = useState<PublicEmailOptOut | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    suiteApi
      .emailOptOutInfo(token)
      .then((loaded) => active && setInfo(loaded))
      .catch(
        (err: unknown) =>
          active && setError(err instanceof Error ? err.message : 'No se pudo abrir. Intenta de nuevo.'),
      );
    return () => {
      active = false;
    };
  }, [token]);
  const leave = async () => {
    setBusy(true);
    setError(null);
    try {
      setInfo(await suiteApi.emailOptOut(token));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#F6F7F9] p-4 text-[#162A32]">
      <div className="w-full max-w-md space-y-4 rounded-2xl border border-[#DFE5E8] bg-white p-6 text-center">
        {info?.done ? (
          <div role="status" className="space-y-2">
            <CheckCircle2 className="mx-auto h-10 w-10 text-[#0B6640]" aria-hidden="true" />
            <h1 className="text-xl font-bold">Ya no recibirás correos</h1>
            <p className="text-sm">{info.business} no te enviará más promociones por correo.</p>
          </div>
        ) : info ? (
          <>
            <h1 className="text-xl font-bold">¿Dejar de recibir correos?</h1>
            <p className="text-sm">
              {info.business} ya no enviará promociones{info.email && ` a ${info.email}`}.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void leave()}
              className="min-h-[52px] w-full rounded-xl bg-[#103D40] px-5 text-base font-bold text-white disabled:opacity-60"
            >
              {busy ? 'Guardando…' : 'Dejar de recibir correos'}
            </button>
          </>
        ) : (
          !error && <p className="text-sm">Cargando…</p>
        )}
        {error && (
          <p role="alert" className="text-sm text-[#9B1C1C]">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
