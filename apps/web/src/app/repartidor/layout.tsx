import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Restia · Repartidor',
  description: 'Entregas, ruta y dinero por entregar en caja.',
  manifest: '/manifest-repartidor.json',
  appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: 'Repartidor' },
  icons: { icon: '/restia-app-192.png', apple: '/restia-app-192.png' },
};

export default function RepartidorLayout({ children }: { children: ReactNode }) {
  return children;
}
