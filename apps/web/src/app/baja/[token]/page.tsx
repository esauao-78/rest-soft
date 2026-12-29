import type { Metadata } from 'next';
import { EmailOptOut } from '@/components/email/EmailOptOut';

export const metadata: Metadata = {
  title: 'Dejar de recibir correos',
  robots: { index: false },
  referrer: 'no-referrer',
};

export default async function BajaPage({ params }: { params: Promise<{ token: string }> }) {
  return <EmailOptOut token={(await params).token} />;
}
