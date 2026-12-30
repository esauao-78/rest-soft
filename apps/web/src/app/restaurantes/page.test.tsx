import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RestaurantCard } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { rememberOrder, saveProfile } from '@/lib/restia-app';
import RestaurantesPage from './page';

const card = (extra: Partial<RestaurantCard> = {}): RestaurantCard => ({
  slug: 'sushi',
  name: 'Sushi Uno',
  city: 'Mazatlán',
  cuisine: 'Sushi y asiática',
  tagline: '',
  logoId: null,
  heroId: null,
  color: '#103D40',
  state: { open: true, message: 'Cierra a las 22:00' },
  pickup: true,
  delivers: true,
  delivery: { feeCents: 3000, minOrderCents: 0, etaMinutes: 30 },
  matches: [],
  ...extra,
});

describe('App de restaurantes', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as never;
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('usa el código postal guardado y filtra por tipo de comida', async () => {
    saveProfile({ zip: '82000' });
    const search = vi.spyOn(apiClient, 'searchRestaurants').mockResolvedValue({
      restaurants: [
        card(),
        card({ slug: 'tacos', name: 'Tacos Dos', cuisine: 'Tacos y antojitos', delivery: null }),
      ],
    });
    render(<RestaurantesPage />);
    const link = (await screen.findByText('Sushi Uno')).closest('a');
    expect(link?.getAttribute('href')).toBe('/tienda?slug=sushi&app=1');
    expect(search).toHaveBeenLastCalledWith('', '82000');
    expect(screen.getByText('No entrega en 82000, puedes recoger')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tacos y antojitos' }));
    expect(screen.queryByText('Sushi Uno')).toBeNull();
  });

  it('muestra los pedidos de este celular y permite borrarlos', async () => {
    rememberOrder({ token: 'trk-1', slug: 'sushi', restaurant: 'Sushi Uno' });
    vi.spyOn(apiClient, 'searchRestaurants').mockResolvedValue({ restaurants: [] });
    vi.spyOn(apiClient, 'trackPublicOrder').mockResolvedValue({
      requestId: '',
      tracking: {
        folio: 'SU-0001',
        channel: 'domicilio',
        elaborationStatus: 'en_preparacion',
        paymentStatus: 'pendiente',
        items: [{ name: 'California', quantity: 2 }],
        driver: null,
        updatedAt: '',
      },
    });
    render(<RestaurantesPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Mis pedidos' }));
    expect(await screen.findByRole('list', { name: 'Avance del pedido' })).toBeTruthy();
    fireEvent.click(screen.getByText(/Borrar mis datos/));
    await waitFor(() => expect(screen.queryByText('Sushi Uno')).toBeNull());
    expect(window.localStorage.length).toBe(0);
  });
});
