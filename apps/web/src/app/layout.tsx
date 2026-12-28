import { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { ClerkAuthWrapper } from '@/components/auth/ClerkWrapper';
import { SubscriptionBlockScreen } from '@/components/billing/SubscriptionNotices';
import { ModuleTrail } from '@/components/suite/ModuleTrail';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
});

export const metadata: Metadata = {
  title: 'Restia · Plataforma SaaS para Restaurantes',
  description:
    'Plataforma SaaS profesional de administración para restaurantes en México.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Restia Club',
  },
  icons: {
    icon: '/restia-club-icon.svg',
    apple: '/restia-club-icon.svg',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#103D40',
};

export const dynamic = 'force-dynamic';

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const clerkPublishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || '';

  return (
    <html lang="es-MX" className={inter.variable}>
      <body className="min-h-screen bg-[#F6F7F9] text-[#162A32] antialiased">
        <a
          href="#contenido-principal"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-[#103D40] focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-white"
        >
          Ir al contenido principal
        </a>
        <ClerkAuthWrapper publishableKey={clerkPublishableKey}>{children}</ClerkAuthWrapper>
        <SubscriptionBlockScreen />
        <Suspense fallback={null}>
          <ModuleTrail />
        </Suspense>
      </body>
    </html>
  );
}
