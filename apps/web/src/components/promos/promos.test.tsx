import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PromoPage, PromoPagesState, PublicPromo } from '@mesa-norte/contracts';
import { PromosPanel } from '@/components/promos/PromosPanel';
import { PublicPromoPage } from '@/components/promos/PublicPromoPage';
import { suiteApi } from '@/lib/suite-api';

beforeEach(() => {
  vi.restoreAllMocks();
  // jsdom no abre ventanas <dialog>
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
});

const promo: PublicPromo = {
  title: 'Miércoles de 2x1',
  subtitle: 'Toda la tarde',
  body: '',
  highlights: ['Solo en el restaurante'],
  terms: '',
  imageId: null,
  primary: '#7A1F1F',
  accent: '#D9480F',
  background: '#FFF8F1',
  font: 'moderna',
  buttonText: 'Reservar mesa',
  endsOn: '2027-01-05',
  business: 'Brisa',
  logoId: null,
  ended: false,
  coupon: { code: 'DOS', label: 'Dos por uno', description: '', percent: 50, requiresManager: true },
  link: '/reservar?sucursal=b',
};
const page: PromoPage = {
  ...promo,
  id: 'p1',
  organizationId: 'org',
  branchId: 'b',
  slug: 'miercoles-abc',
  buttonKind: 'reservar',
  phone: '',
  formId: null,
  couponCode: 'DOS',
  published: true,
  visits: 12,
  clicks: 1,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};
const state: PromoPagesState = {
  today: '2026-12-28',
  pages: [page],
  photos: [],
  design: null,
  coupons: [promo.coupon!],
  forms: [],
  hasStore: true,
  ai: { source: 'restia', creditsLeft: 5, simulated: false },
};

describe('Página pública de la promoción', () => {
  it('muestra la promoción y cuenta la visita y el clic', async () => {
    const count = vi.spyOn(suiteApi, 'countPromo').mockResolvedValue({});
    render(<PublicPromoPage slug="abc" initial={promo} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Miércoles de 2x1');
    expect(screen.getByText('Hasta el 5 de enero de 2027')).toBeTruthy();
    expect(screen.getByText('50% de descuento')).toBeTruthy();
    expect(screen.queryByText(/PIN/)).toBeNull();
    const button = screen.getByRole('link', { name: 'Reservar mesa' });
    expect(button.getAttribute('href')).toBe('/reservar?sucursal=b');
    fireEvent.click(button);
    expect(count.mock.calls).toEqual([
      ['abc', 'visita'],
      ['abc', 'clic'],
    ]);
  });

  it('si el servidor no la entregó, la pide desde el navegador', async () => {
    vi.spyOn(suiteApi, 'countPromo').mockResolvedValue({});
    vi.spyOn(suiteApi, 'publicPromo').mockResolvedValue({ ...promo, ended: true, coupon: null });
    render(<PublicPromoPage slug="abc" initial={null} />);
    expect(await screen.findByText('Esta promoción terminó el 5 de enero de 2027.')).toBeTruthy();
  });

  it('avisa si ya no existe y no cuenta la visita', async () => {
    const count = vi.spyOn(suiteApi, 'countPromo').mockResolvedValue({});
    vi.spyOn(suiteApi, 'publicPromo').mockRejectedValue(new Error('Ya no está disponible.'));
    render(<PublicPromoPage slug="abc" initial={null} />);
    expect((await screen.findByRole('alert')).textContent).toBe('Ya no está disponible.');
    expect(count).not.toHaveBeenCalled();
  });
});

describe('Administrar páginas', () => {
  const open = async (next = state) => {
    vi.spyOn(suiteApi, 'promoPages').mockResolvedValue(next);
    render(<PromosPanel branchId="b" businessName="Brisa" />);
    await screen.findByRole('button', { name: 'Crear página' });
  };

  it('lista visitas y clics, y avisa si ya terminó', async () => {
    await open({ ...state, pages: [{ ...page, endsOn: '2026-12-27' }] });
    expect(screen.getByText('12 visitas')).toBeTruthy();
    expect(screen.getByText('1 clic en el botón')).toBeTruthy();
    expect(screen.getByText('Terminada')).toBeTruthy();
  });

  it('crea desde una plantilla y muestra el QR', async () => {
    await open({ ...state, pages: [] });
    const save = vi.spyOn(suiteApi, 'savePromoPage').mockResolvedValue({ page });
    fireEvent.click(screen.getByRole('button', { name: 'Crear página' }));
    fireEvent.click(screen.getByRole('button', { name: /Evento o noche/ }));
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Noche de jazz' } });
    fireEvent.change(screen.getByLabelText(/Puntos clave/), {
      target: { value: 'Música en vivo\n\n Cena ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0]).toEqual([
      'b',
      null,
      expect.objectContaining({
        title: 'Noche de jazz',
        highlights: ['Música en vivo', 'Cena'],
        buttonKind: 'reservar',
        buttonText: 'Reservar mesa',
        published: true,
      }),
    ]);
    expect(await screen.findByText('Enlace y código QR')).toBeTruthy();
  });

  it('la IA llena los textos y se puede volver a los anteriores', async () => {
    await open();
    vi.spyOn(suiteApi, 'draftPromoPage').mockResolvedValue({
      draft: {
        title: 'Título nuevo',
        subtitle: '',
        body: 'Texto',
        highlights: ['Uno'],
        terms: '',
        buttonText: '',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Editar Miércoles de 2x1' }));
    const title = screen.getByLabelText('Título') as HTMLInputElement;
    fireEvent.change(screen.getByLabelText(/De qué trata/), {
      target: { value: 'Dos por uno los miércoles' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Escribir textos' }));
    await waitFor(() => expect(title.value).toBe('Título nuevo'));
    expect((screen.getByLabelText('Texto del botón') as HTMLInputElement).value).toBe('Reservar mesa');
    fireEvent.click(screen.getByRole('button', { name: 'Volver a los textos anteriores' }));
    expect(title.value).toBe('Miércoles de 2x1');
    expect((screen.getByLabelText(/Puntos clave/) as HTMLTextAreaElement).value).toBe(
      'Solo en el restaurante',
    );
  });

  it('sin créditos no deja usar la IA', async () => {
    await open({ ...state, ai: { source: null, creditsLeft: 0, simulated: false } });
    fireEvent.click(screen.getByRole('button', { name: 'Editar Miércoles de 2x1' }));
    fireEvent.change(screen.getByLabelText(/De qué trata/), {
      target: { value: 'Dos por uno los miércoles' },
    });
    const write = screen.getByRole('button', { name: 'Escribir textos' }) as HTMLButtonElement;
    expect(write.disabled).toBe(true);
  });
});
