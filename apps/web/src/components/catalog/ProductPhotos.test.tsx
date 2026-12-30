import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { CatalogCategory, CatalogProduct } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import * as images from '@/lib/prepare-image';
import { ProductPhotos } from './ProductPhotos';

const product = (name: string, extra: Partial<CatalogProduct> = {}) =>
  ({ id: name, name, categoryId: 'c', available: true, imageUrl: null, ...extra }) as CatalogProduct;

it('lista lo que se vende en línea sin foto y la sube', async () => {
  vi.spyOn(images, 'prepareImage').mockResolvedValue('AAAA');
  const update = vi.spyOn(apiClient, 'updateProduct').mockResolvedValue({} as never);
  const onSaved = vi.fn(async () => undefined);
  render(
    <ProductPhotos
      branchId="b"
      categories={[{ id: 'c', name: 'Mariscos' } as CatalogCategory]}
      products={[
        product('Aguachile'),
        product('Ceviche', { imageUrl: 'data:image/jpeg;base64,AA' }),
        product('Tostada', { imageUrl: 'data:image/webp;base64,AA' }),
        product('Oculto', { onlineVisibility: 'hidden' }),
      ]}
      onSaved={onSaved}
    />,
  );
  expect(screen.getByText('2 de 3 productos en línea tienen foto')).toBeTruthy();
  expect(screen.queryByText('Ceviche')).toBeNull();
  expect(screen.queryByText('Oculto')).toBeNull();
  expect(screen.getByText(/WhatsApp no puede mostrar/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Subir foto de Aguachile'), {
    target: { files: [new File(['x'], 'foto.png', { type: 'image/png' })] },
  });
  expect(await screen.findByText(/La foto de Aguachile/)).toBeTruthy();
  expect(update).toHaveBeenCalledWith('b', 'Aguachile', { imageUrl: 'data:image/jpeg;base64,AAAA' });
  expect(onSaved).toHaveBeenCalled();
});
