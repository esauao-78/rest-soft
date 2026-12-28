import type { Metadata } from 'next';
import { PublicFormView } from '@/components/forms/PublicFormView';

export const metadata: Metadata = {
  title: 'Cuéntanos',
  description: 'Contesta en menos de un minuto.',
  robots: { index: false },
  referrer: 'no-referrer',
};

export default async function PublicFormPage({ params }: { params: Promise<{ slug: string }> }) {
  return <PublicFormView slug={(await params).slug} />;
}
