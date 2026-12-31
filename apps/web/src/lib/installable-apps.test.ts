import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/instalar/manifest/route';
import { rememberStaffApp, takeLanding } from './app-entry';
import { APPS, cleanSlug, installUrl, inviteText, whatsappUrl } from './installable-apps';
import { appVisit, recentOrder, rememberOrder } from './restia-app';

vi.mock('./store-name', () => ({
  storeName: vi.fn(async (slug: string) => (slug === 'ramen-mio' ? 'Ramen Mío' : null)),
}));

describe('Apps para instalar', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });
  afterEach(() => vi.useRealTimers());

  it('cada app tiene su manifiesto y abre en su pantalla', () => {
    for (const app of Object.values(APPS)) {
      const file = `public${app.manifest}`;
      expect(existsSync(file)).toBe(true);
      expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
        id: app.start,
        start_url: app.start,
        name: app.name,
      });
    }
  });

  it('la app de un restaurante lleva su nombre y abre su tienda', async () => {
    const res = await GET(new Request('http://localhost/instalar/manifest?slug=ramen-mio'));
    expect(await res.json()).toMatchObject({
      name: 'Ramen Mío',
      start_url: '/tienda?slug=ramen-mio&app=propia',
    });
    const missing = await GET(new Request('http://localhost/instalar/manifest?slug=otro'));
    expect(missing.status).toBe(404);
  });

  it('arma el enlace y el mensaje de WhatsApp', () => {
    expect(installUrl('https://x.mx', 'clientes', 'ramen-mio')).toBe(
      'https://x.mx/instalar/clientes?slug=ramen-mio',
    );
    expect(installUrl('https://x.mx', 'mesero', 'ramen-mio')).toBe('https://x.mx/instalar/mesero');
    expect(whatsappUrl('669 123 4567', 'hola & adiós')).toBe(
      'https://wa.me/526691234567?text=hola%20%26%20adi%C3%B3s',
    );
    expect(whatsappUrl('', 'hola')).toBe('https://wa.me/?text=hola');
    expect(inviteText('repartidor', 'https://x.mx/i', 'Ramen Mío')).toContain('Ramen Mío');
    expect(cleanSlug('../acceso')).toBeNull();
  });

  it('tras iniciar sesión regresa una sola vez a la app que se abrió', () => {
    expect(takeLanding()).toBe('/operacion/mesas');
    rememberStaffApp('/mesero');
    expect(takeLanding()).toBe('/mesero');
    expect(takeLanding()).toBe('/operacion/mesas');
    rememberStaffApp('/administracion/finanzas');
    expect(takeLanding()).toBe('/operacion/mesas');
  });

  it('distingue la app de Restia de la del restaurante y la conserva al volver de pagar', () => {
    expect(appVisit(new URLSearchParams('slug=a'))).toBeNull();
    expect(appVisit(new URLSearchParams('app=propia'))).toBe('propia');
    expect(appVisit(new URLSearchParams('pago=x'))).toBe('propia');
    expect(appVisit(new URLSearchParams('app=1'))).toBe('restia');
  });

  it('encuentra el pedido reciente de esa tienda y olvida los de otro día', () => {
    vi.useFakeTimers({ now: new Date('2026-12-30T12:00:00Z') });
    rememberOrder({ token: 't1', slug: 'ramen-mio', restaurant: 'Ramen Mío' });
    expect(recentOrder('ramen-mio')).toBe('t1');
    expect(recentOrder('otro')).toBeNull();
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'));
    expect(recentOrder('ramen-mio')).toBeNull();
  });
});
