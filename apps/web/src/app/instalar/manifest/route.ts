import { cleanSlug, storeApp } from '@/lib/installable-apps';
import { storeName } from '@/lib/store-name';

/** Manifiesto de la app de un restaurante: su nombre debajo del icono y su tienda al abrir */
export async function GET(request: Request) {
  const slug = cleanSlug(new URL(request.url).searchParams.get('slug'));
  const name = slug && (await storeName(slug));
  if (!slug || !name) return new Response('Restaurante no encontrado', { status: 404 });
  const app = storeApp(slug, name);
  const icon = (size: number, purpose: string) => ({
    src: `/restia-app-${size}.png`,
    sizes: `${size}x${size}`,
    type: 'image/png',
    purpose,
  });
  return Response.json(
    {
      id: `/tienda?slug=${slug}`,
      name: app.name,
      short_name: app.shortName,
      description: app.description,
      start_url: app.start,
      scope: '/',
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#F6F7F9',
      theme_color: '#103D40',
      lang: 'es-MX',
      icons: [icon(192, 'any'), icon(512, 'any'), icon(512, 'maskable')],
    },
    {
      headers: {
        'Content-Type': 'application/manifest+json',
        'Cache-Control': 'public, max-age=3600',
      },
    },
  );
}
