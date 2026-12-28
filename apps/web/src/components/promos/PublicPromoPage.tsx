'use client';

import { useEffect, useState } from 'react';
import type { PublicPromo } from '@mesa-norte/contracts';
import { PromoView } from '@/components/promos/PromoView';
import { suiteApi } from '@/lib/suite-api';

/** Página que abre el cliente desde el enlace o el QR */
export function PublicPromoPage({ slug, initial }: { slug: string; initial: PublicPromo | null }) {
  const [promo, setPromo] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (promo) return;
    let active = true;
    suiteApi
      .publicPromo(slug)
      .then((loaded) => active && setPromo(loaded))
      .catch(
        (err: unknown) =>
          active && setError(err instanceof Error ? err.message : 'No se pudo abrir. Intenta de nuevo.'),
      );
    return () => {
      active = false;
    };
  }, [slug, promo]);

  const loaded = promo !== null;
  useEffect(() => {
    if (loaded) void suiteApi.countPromo(slug, 'visita').catch(() => undefined);
  }, [slug, loaded]);

  if (!promo) {
    return (
      <main id="contenido-principal" className="mx-auto max-w-lg p-6 text-center text-base">
        {error ? <p role="alert">{error}</p> : <p>Cargando…</p>}
      </main>
    );
  }
  return (
    <main id="contenido-principal">
      <PromoView
        promo={promo}
        className="min-h-dvh"
        onClick={() => void suiteApi.countPromo(slug, 'clic').catch(() => undefined)}
      />
    </main>
  );
}
