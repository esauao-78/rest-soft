import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { InstallApp } from '@/components/apps/InstallApp';
import {
  appMetadata,
  APPS,
  cleanSlug,
  storeApp,
  type AppKey,
  type InstallableApp,
} from '@/lib/installable-apps';
import { storeName } from '@/lib/store-name';

type Props = {
  params: Promise<{ app: string }>;
  searchParams: Promise<{ slug?: string | string[] }>;
};

const nameOf = cache(storeName);

async function resolve({ params, searchParams }: Props): Promise<InstallableApp | null> {
  const { app: key } = await params;
  if (!Object.hasOwn(APPS, key)) return null;
  const slug = key === 'clientes' ? cleanSlug((await searchParams).slug) : null;
  const name = slug && (await nameOf(slug));
  return slug && name ? storeApp(slug, name) : APPS[key as AppKey];
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const app = await resolve(props);
  if (!app) return { title: 'App no encontrada' };
  const title = `Instala ${app.name}`;
  return {
    ...appMetadata(app),
    title,
    robots: { index: false },
    openGraph: { title, description: app.description, type: 'website', locale: 'es_MX' },
  };
}

export default async function InstalarPage(props: Props) {
  const app = await resolve(props);
  if (!app) notFound();
  return <InstallApp app={app} />;
}
