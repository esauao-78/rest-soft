'use client';

import { useEffect, useState } from 'react';
import type { PublicCampaignLink } from '@mesa-norte/contracts';
import { rememberCampaign } from '@/lib/campaign-origin';
import { suiteApi } from '@/lib/suite-api';

/** Cuenta la visita, recuerda de qué campaña viene y abre la página */
export function OpenCampaignLink({
  code,
  initial,
}: {
  code: string;
  initial: PublicCampaignLink | null;
}) {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const open = async () => {
      const { path } = initial ?? (await suiteApi.publicCampaignLink(code));
      if (!active) return;
      rememberCampaign(code);
      // Contar no debe retrasar al cliente
      await Promise.race([
        suiteApi.countCampaignLink(code).catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
      // Solo páginas propias
      const url = new URL(path, window.location.origin);
      if (active && url.origin === window.location.origin) window.location.replace(url);
    };
    open().catch((err: unknown) => {
      if (active) setError(err instanceof Error ? err.message : 'No se pudo abrir. Intenta de nuevo.');
    });
    return () => {
      active = false;
    };
  }, [code, initial]);
  return (
    <main id="contenido-principal" className="mx-auto max-w-lg p-6 text-center text-base">
      {error ? <p role="alert">{error}</p> : <p>Abriendo{initial?.business ? ` ${initial.business}` : ''}…</p>}
    </main>
  );
}
