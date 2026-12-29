import { cache } from 'react';
import type { Metadata } from 'next';
import { OpenCampaignLink } from '@/components/campaigns/OpenCampaignLink';
import { suiteApi } from '@/lib/suite-api';

type Props = { params: Promise<{ code: string }> };

const load = cache((code: string) =>
  suiteApi.publicCampaignLink(code, AbortSignal.timeout(4000)).catch(() => null),
);

/** Nombre del restaurante que muestran WhatsApp y Facebook al compartir el enlace */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const link = await load((await params).code);
  return { title: link?.business || 'Restaurante', robots: { index: false } };
}

export default async function CampaignLinkPage({ params }: Props) {
  const { code } = await params;
  return <OpenCampaignLink code={code} initial={await load(code)} />;
}
