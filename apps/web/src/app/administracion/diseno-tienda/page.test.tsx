import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  DEFAULT_STORE_DESIGN,
  type StoreDesign,
  type StoreDesignOverview,
} from '@mesa-norte/contracts';
import TiendaPublicaPage from '@/app/tienda/page';
import { apiClient } from '@/lib/api-client';
import * as images from '@/lib/prepare-image';
import DisenoTiendaPage from './page';

const design = (extra: Partial<StoreDesign>): StoreDesign => ({ ...DEFAULT_STORE_DESIGN, ...extra });
const overview = (extra: Partial<StoreDesignOverview> = {}): StoreDesignOverview => ({
  slug: 'brisa',
  images: [],
  proposals: [],
  published: null,
  canRestore: false,
  ai: { source: 'restia', creditsLeft: 12, simulated: false },
  ...extra,
});
const start = (extra: Partial<StoreDesignOverview> = {}) =>
  vi.spyOn(apiClient, 'getStoreDesign').mockResolvedValue({ storeDesign: overview(extra) });
const storefront = (published: StoreDesign | null) =>
  vi.spyOn(apiClient, 'getPublicStorefront').mockResolvedValue({
    config: {
      brandTitle: 'Brisa',
      scheduleLabel: 'Lun a Dom',
      slug: 'brisa',
      pickupEnabled: true,
      deliveryZones: [],
      design: published,
    },
    categories: [],
    products: [],
  } as unknown as Awaited<ReturnType<typeof apiClient.getPublicStorefront>>);

beforeEach(() => {
  vi.spyOn(apiClient, 'getMe').mockResolvedValue({
    session: { allowedBranches: [{ id: 'b1', name: 'Centro' }] },
  } as unknown as Awaited<ReturnType<typeof apiClient.getMe>>);
  storefront(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

it('crea diseños, deja elegir uno y solo cambia la tienda al publicar', async () => {
  start();
  const mar = design({ name: 'Mar', primary: '#0A4D68', tagline: 'Del mar a tu mesa' });
  const sol = design({ name: 'Sol', primary: '#7A3E00' });
  const generate = vi
    .spyOn(apiClient, 'generateStoreDesign')
    .mockResolvedValue({ storeDesign: overview({ proposals: [mar, sol] }) });
  const publish = vi
    .spyOn(apiClient, 'publishStoreDesign')
    .mockResolvedValue({ storeDesign: overview({ proposals: [mar, sol], published: sol }) });
  render(<DisenoTiendaPage />);

  const create = await screen.findByRole('button', { name: 'Crear 3 diseños' });
  expect(create).toBeDisabled();
  expect(screen.getByText(/Te quedan 12/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Describe tu negocio en una frase'), {
    target: { value: 'Mariscos' },
  });
  fireEvent.click(create);
  expect(await screen.findByRole('button', { name: 'Elegido: Mar' })).toBeInTheDocument();
  expect(generate).toHaveBeenCalledWith('b1', 'Mariscos');
  expect(publish).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Elegir Sol' }));
  fireEvent.click(screen.getByRole('button', { name: 'Publicar en mi tienda' }));
  await waitFor(() => expect(publish).toHaveBeenCalledWith('b1', sol));
  expect(await screen.findByRole('button', { name: 'Ya está publicado' })).toBeDisabled();
});

it('sin créditos explica que se puede personalizar a mano', async () => {
  start({ ai: { source: null, creditsLeft: 0, simulated: false } });
  render(<DisenoTiendaPage />);
  expect(await screen.findByText(/No hay créditos de IA/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Describe tu negocio en una frase'), {
    target: { value: 'Tacos' },
  });
  expect(screen.getByRole('button', { name: 'Crear 3 diseños' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Frase de bienvenida'), { target: { value: 'Hola' } });
  expect(screen.getByRole('button', { name: 'Publicar en mi tienda' })).toBeEnabled();
});

it('al subir un logo lo muestra en el diseño', async () => {
  start();
  vi.spyOn(images, 'prepareImage').mockResolvedValue('AAAA');
  const logo = { id: 'img-1', kind: 'logo', mime: 'image/png', createdAt: '' } as const;
  const add = vi
    .spyOn(apiClient, 'addStoreImage')
    .mockResolvedValue({ storeDesign: overview({ images: [logo] }) });
  render(<DisenoTiendaPage />);
  fireEvent.change(await screen.findByLabelText('Subir logo'), {
    target: { files: [new File(['x'], 'logo.png', { type: 'image/png' })] },
  });
  expect(await screen.findByLabelText('Mostrar mi logo')).toBeChecked();
  expect(add).toHaveBeenCalledWith('b1', 'logo', 'AAAA');
});

it('la tienda pública usa el diseño publicado', async () => {
  storefront(design({ primary: '#0A4D68', logoId: 'img-1', tagline: 'Del mar a tu mesa' }));
  window.history.replaceState(null, '', '/tienda?slug=brisa');
  const { container } = render(<TiendaPublicaPage />);
  expect(await screen.findByText('Del mar a tu mesa')).toBeInTheDocument();
  expect(screen.getByAltText('Logo de Brisa').getAttribute('src')).toContain('/public/store-image/img-1');
  expect((container.firstChild as HTMLElement).style.getPropertyValue('--sf-primary')).toBe('#0A4D68');
});
