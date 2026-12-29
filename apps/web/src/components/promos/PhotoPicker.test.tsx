import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { StoreImage } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { PhotoPicker } from './PhotoPicker';

const photos: StoreImage[] = ['a', 'b'].map((id) => ({
  id,
  kind: 'foto',
  mime: 'image/jpeg',
  createdAt: '2026-12-01T00:00:00Z',
}));
afterEach(() => vi.restoreAllMocks());

const open = (canUpload = true) => {
  const onChange = vi.fn();
  const onReload = vi.fn().mockResolvedValue(undefined);
  render(
    <PhotoPicker
      branchId="b1"
      photos={photos}
      canUpload={canUpload}
      value="b"
      onChange={onChange}
      onReload={onReload}
    />,
  );
  return { onChange, onReload };
};

it('elimina una foto después de confirmar y la quita de la página', async () => {
  const remove = vi.spyOn(apiClient, 'removeStoreImage').mockResolvedValue({} as never);
  const { onChange, onReload } = open();
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar foto 2' }));
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Sí, eliminar' }));
  await waitFor(() => expect(onReload).toHaveBeenCalled());
  expect(remove).toHaveBeenCalledWith('b1', 'b');
  expect(onChange).toHaveBeenCalledWith(null);
});

it('explica por qué no se puede y conserva la foto', async () => {
  vi.spyOn(apiClient, 'removeStoreImage').mockRejectedValue(new Error('La página «2x1» usa esta foto.'));
  const { onChange } = open();
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar foto 1' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sí, eliminar' }));
  expect(await screen.findByText('La página «2x1» usa esta foto.')).toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
});
