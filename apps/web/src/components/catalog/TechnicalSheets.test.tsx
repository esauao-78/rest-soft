import { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiClient } from '@/lib/api-client';
import { TechnicalSheets } from './TechnicalSheets';

const product = (id: string, name: string) => ({
  id,
  name,
  sku: id,
  categoryId: 'cat-1',
  imageUrl: null,
  basePriceCents: 10000,
});
const salsa = {
  id: 'sub-1',
  organizationId: 'org',
  name: 'Salsa de la casa',
  yieldBaseQty: 1000,
  yieldUnit: 'ml',
  yieldPercent: 100,
  lines: [{ kind: 'ingredient', refId: 'ing-1', quantityBase: 500 }],
  updatedAt: '',
};
const tomate = { id: 'ing-1', name: 'Tomate', baseUnit: 'g', avgCostPerMajorUnitCents: 2000 };

function Screen() {
  const [id, setId] = useState<string | null>(null);
  return (
    <TechnicalSheets
      branchId="b"
      businessName="Prueba"
      categories={[{ id: 'cat-1', name: 'Tacos' }] as never}
      products={[product('p1', 'Taco de pescado'), product('p2', 'Taco de camarón')] as never}
      recipes={[{ productId: 'p2', lines: [], sheet: { steps: ['Freír'] } }] as never}
      ingredients={[tomate] as never}
      subRecipes={[salsa] as never}
      loading={false}
      productId={id}
      onOpen={setId}
      onSaved={async () => undefined}
    />
  );
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
});
afterEach(() => vi.restoreAllMocks());

it('crea la ficha de un producto que no la tiene', async () => {
  render(<Screen />);
  fireEvent.click(screen.getByRole('button', { name: 'Crear ficha técnica' }));
  expect(screen.queryByRole('radio', { name: /Taco de camarón/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  expect(await screen.findByText('Elige un producto o una subreceta de la lista.')).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: /Taco de pescado/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  expect(await screen.findByText('Ficha técnica: Taco de pescado')).toBeTruthy();
});

it('guarda la ficha de una subreceta sin cambiar lo que rinde', async () => {
  const save = vi.spyOn(apiClient, 'saveSubRecipe').mockResolvedValue({} as never);
  render(<Screen />);
  fireEvent.click(screen.getByRole('button', { name: 'Crear ficha técnica' }));
  fireEvent.click(screen.getByRole('radio', { name: /Salsa de la casa/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Nuevo paso' }));
  fireEvent.change(screen.getByLabelText('Paso 1'), { target: { value: 'Licuar' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0]![1]).toMatchObject({
    id: 'sub-1',
    yieldBaseQty: 1000,
    yieldUnit: 'ml',
    lines: salsa.lines,
    sheet: { steps: ['Licuar'] },
  });
});
