import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Restia · Pide comida',
  description: 'Pide a domicilio o para recoger en los restaurantes de Restia.',
  manifest: '/manifest-restaurantes.json',
  appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: 'Restia' },
  icons: { icon: '/restia-app-192.png', apple: '/restia-app-192.png' },
};

export default function RestaurantesLayout({ children }: { children: ReactNode }) {
  return children;
}
