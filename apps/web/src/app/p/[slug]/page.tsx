import { cache } from 'react';
import type { Metadata } from 'next';
import type { PublicPromo } from '@mesa-norte/contracts';
import { PublicPromoPage } from '@/components/promos/PublicPromoPage';
import { apiClient } from '@/lib/api-client';
import { suiteApi } from '@/lib/suite-api';

type Props = { params: Promise<{ slug: string }> };

/** Si el servidor no responde a tiempo, la página se carga desde el navegador */
const load = cache(
  (slug: string): Promise<PublicPromo | null> =>
    suiteApi.publicPromo(slug, AbortSignal.timeout(4000)).catch(() => null),
);

/** Título, texto y foto que muestran WhatsApp y Facebook al compartir el enlace */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const promo = await load((await params).slug);
  if (!promo) return { title: 'Promoción', robots: { index: false } };
  const title = `${promo.title} · ${promo.business}`;
  const description = promo.subtitle || promo.body.slice(0, 160) || promo.business;
  const image = promo.imageId ?? promo.logoId;
  return {
    title,
    description,
    ...(promo.ended ? { robots: { index: false } } : {}),
    openGraph: {
      title,
      description,
      type: 'website',
      locale: 'es_MX',
      siteName: promo.business,
      ...(image ? { images: [{ url: apiClient.storeImageUrl(image) }] } : {}),
    },
  };
}

export default async function PromoPage({ params }: Props) {
  const { slug } = await params;
  return <PublicPromoPage slug={slug} initial={await load(slug)} />;
}
