import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { StaffAppGate } from '@/components/auth/StaffAppGate';
import { APPS, appMetadata } from '@/lib/installable-apps';

export const metadata: Metadata = appMetadata(APPS.mesero);

export default function MeseroLayout({ children }: { children: ReactNode }) {
  return <StaffAppGate path="/mesero">{children}</StaffAppGate>;
}
