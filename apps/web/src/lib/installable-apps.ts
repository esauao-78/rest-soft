import type { Metadata } from 'next';

export type AppKey = 'repartidor' | 'mesero' | 'clientes';

export interface InstallableApp {
  key: AppKey;
  name: string;
  shortName: string;
  description: string;
  start: string;
  manifest: string;
}

export const APPS: Record<AppKey, InstallableApp> = {
  repartidor: {
    key: 'repartidor',
    name: 'Restia · Repartidor',
    shortName: 'Repartidor',
    description: 'Entregas, ruta y dinero por entregar en caja.',
    start: '/repartidor',
    manifest: '/manifest-repartidor.json',
  },
  mesero: {
    key: 'mesero',
    name: 'Restia · Mesero',
    shortName: 'Mesero',
    description: 'Toma comandas en la mesa y mándalas a cocina.',
    start: '/mesero',
    manifest: '/manifest-mesero.json',
  },
  clientes: {
    key: 'clientes',
    name: 'Restia · Pide comida',
    shortName: 'Restia',
    description: 'Pide a domicilio o para recoger y sigue tu pedido en el mapa.',
    start: '/restaurantes',
    manifest: '/manifest-restaurantes.json',
  },
};

const SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/i;

export const cleanSlug = (value: unknown): string | null =>
  typeof value === 'string' && SLUG.test(value) ? value : null;

/** App de clientes que abre directo en la tienda de un restaurante */
export function storeApp(slug: string, restaurant: string): InstallableApp {
  return {
    ...APPS.clientes,
    name: restaurant,
    // Debajo del icono caben unas 12 letras; el celular corta el resto
    shortName: restaurant,
    description: `Pide en ${restaurant} y sigue tu pedido en el mapa.`,
    start: `/tienda?slug=${slug}&app=propia`,
    manifest: `/instalar/manifest?slug=${slug}`,
  };
}

export const appMetadata = (app: InstallableApp): Metadata => ({
  title: app.name,
  description: app.description,
  manifest: app.manifest,
  appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: app.shortName },
  icons: { icon: '/restia-app-192.png', apple: '/restia-app-192.png' },
});

/** Enlace que se le manda a quien va a instalar la app */
export function installUrl(origin: string, key: AppKey, slug?: string | null): string {
  const query = key === 'clientes' && slug ? `?slug=${encodeURIComponent(slug)}` : '';
  return `${origin}/instalar/${key}${query}`;
}

export function inviteText(key: AppKey, url: string, business: string): string {
  if (key === 'clientes') {
    return `Instala la app de ${business} para pedir desde tu celular y seguir tu pedido: ${url}`;
  }
  return `Instala la app de ${APPS[key].shortName.toLowerCase()} de ${business}: ${url}\nEntra con el correo con el que te dimos de alta.`;
}

/** Sin número, WhatsApp pregunta a quién enviarlo; con 10 dígitos es de México */
export function whatsappUrl(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, '');
  const to = digits.length === 10 ? `52${digits}` : digits;
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}
