import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { CatalogCategory, CatalogProduct, StoreContact } from '@mesa-norte/contracts';
import { StoreFooter, StoreTopBar } from './StoreContactInfo';
import { StoreMenu } from './StoreMenu';

const category = (id: string, name: string, subcategories: string[] = []) =>
  ({ id, name, subcategories }) as unknown as CatalogCategory;
const product = (name: string, categoryId: string, subcategory: string | null = null) =>
  ({ id: name, name, categoryId, subcategory, description: '', imageUrl: null }) as unknown as CatalogProduct;

it('ordena el menú por categoría y subcategoría, sin secciones vacías', () => {
  render(
    <StoreMenu
      categories={[category('s', 'Sushis', ['Naturales', 'Horneados']), category('v', 'Vacía')]}
      products={[
        product('Rollo al horno', 's', 'Horneados'),
        product('Rollo fresco', 's', 'Naturales'),
        product('Limonada', 'borrada'),
      ]}
      renderProduct={(p) => <p key={p.id}>{p.name}</p>}
    />,
  );
  const nav = screen.getByRole('navigation', { name: 'Categorías del menú' });
  expect(within(nav).getAllByRole('link').map((l) => l.textContent)).toEqual(['Sushis', 'Otros']);
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
    'Naturales',
    'Horneados',
  ]);
  fireEvent.change(screen.getByLabelText('Buscar en el menú'), { target: { value: 'LIMÓNADA' } });
  expect(screen.queryByText('Rollo fresco')).toBeNull();
  expect(screen.getByText('Limonada')).toBeInTheDocument();
});

it('enlaza teléfono, mapa, redes y facturación', () => {
  const contact: StoreContact = {
    phone: '669 100 0000',
    whatsapp: '669 100 0000',
    whatsappMessage: 'Quiero pedir',
    address: 'Av. del Mar 10',
    facebook: '',
    instagram: 'https://www.instagram.com/brisa',
    invoiceUrl: '',
  };
  render(
    <>
      <StoreTopBar contact={contact} invoiceUrl="/facturar" />
      <StoreFooter title="Brisa" contact={contact} clubUrl="/mi-club" bookingUrl="/reservar" />
    </>,
  );
  expect(screen.getByRole('link', { name: 'Factura tu consumo' }).getAttribute('href')).toBe('/facturar');
  expect(screen.getByRole('link', { name: /WhatsApp/ }).getAttribute('href')).toBe(
    'https://wa.me/526691000000?text=Quiero%20pedir',
  );
  expect(screen.getAllByRole('link', { name: 'Instagram' })).toHaveLength(2);
  expect(screen.queryByRole('link', { name: 'Facebook' })).toBeNull();
});
