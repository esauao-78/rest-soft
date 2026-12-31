import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { StaffAppGate } from '@/components/auth/StaffAppGate';
import { APPS, appMetadata } from '@/lib/installable-apps';

export const metadata: Metadata = appMetadata(APPS.repartidor);

export default function RepartidorLayout({ children }: { children: ReactNode }) {
  return <StaffAppGate path="/repartidor">{children}</StaffAppGate>;
}
