import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
});

export const metadata: Metadata = {
  title: 'Mesa Norte · Operación de Mesas | Brisa del Puerto',
  description:
    'Plataforma SaaS de administración para restaurantes en México. Fase 01: Prototipo navegable del salón en modo demostración.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#103D40',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es-MX" className={inter.variable}>
      <body className="min-h-screen bg-[#F6F7F9] text-[#162A32] antialiased">
        <a
          href="#contenido-principal"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-[#103D40] focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-white"
        >
          Ir al contenido principal
        </a>
        {children}
      </body>
    </html>
  );
}
