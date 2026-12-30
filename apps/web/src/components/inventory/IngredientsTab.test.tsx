import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InventoryIngredient, SubRecipe } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { IngredientsTab } from './IngredientsTab';
import { SubRecipesTab } from './SubRecipesTab';
import { IngredientPicker } from './IngredientPicker';

const shrimp = {
  id: 'i1',
  name: 'Camarón',
  sku: 'ING-001',
  category: 'Proteína',
  baseUnit: 'g',
  onHandBaseQty: 0,
  reservedBaseQty: 0,
  minStockBaseQty: 0,
  avgCostPerMajorUnitCents: 20_000,
} as InventoryIngredient;
const onDone = vi.fn(async () => undefined);

beforeEach(() => {
  vi.restoreAllMocks();
  // jsdom no abre ventanas <dialog>
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  window.scrollTo = vi.fn() as typeof window.scrollTo;
});

describe('Categorías de ingredientes', () => {
  const open = () =>
    render(
      <IngredientsTab
        branchId="b"
        ingredients={[shrimp]}
        categories={['General', 'Proteína', 'Salsas']}
        loading={false}
        onDone={onDone}
      />,
    );

  it('agrega, cambia el nombre y avisa a dónde van al eliminar', async () => {
    const save = vi.spyOn(apiClient, 'saveIngredientCategory').mockResolvedValue({ categories: [] });
    const drop = vi
      .spyOn(apiClient, 'deleteIngredientCategory')
      .mockResolvedValue({ categories: [] });
    open();
    const manage = () => fireEvent.click(screen.getByRole('button', { name: 'Agregar categoría' }));
    manage();
    expect(screen.queryByRole('button', { name: 'Eliminar General' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Nueva categoría'), { target: { value: 'Mariscos' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
    await waitFor(() => expect(save).toHaveBeenLastCalledWith('b', 'Mariscos', undefined));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    manage();
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar nombre de Proteína' }));
    fireEvent.change(screen.getByLabelText('Nuevo nombre para Proteína'), {
      target: { value: 'Carnes' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar nombre' }));
    await waitFor(() => expect(save).toHaveBeenLastCalledWith('b', 'Carnes', 'Proteína'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    manage();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar Proteína' }));
    expect(screen.getByText(/1 ingrediente de esta categoría pasan? a General/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    await waitFor(() => expect(drop).toHaveBeenCalledWith('b', 'Proteína'));
  });

  it('se puede escribir una categoría nueva al crear un ingrediente', async () => {
    const save = vi.spyOn(apiClient, 'upsertIngredient').mockResolvedValue({} as never);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo ingrediente' }));
    const dialog = screen.getByRole('dialog');
    const field = (text: string) =>
      [...dialog.querySelectorAll('label')]
        .find((l) => l.textContent?.startsWith(text))!
        .querySelector('input, select')!;
    fireEvent.change(field('Nombre'), { target: { value: 'Pulpo' } });
    fireEvent.change(field('Categoría'), { target: { value: '__nueva__' } });
    fireEvent.change(field('Nombre de la nueva'), { target: { value: 'Mariscos' } });
    fireEvent.change(field('Por este precio'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        'b',
        expect.objectContaining({ name: 'Pulpo', category: 'Mariscos' }),
      ),
    );
  });
});

describe('Elegir varios ingredientes', () => {
  it('agrega los marcados con su cantidad y no repite los que ya están', async () => {
    const rice = { ...shrimp, id: 'i2', name: 'Arroz' };
    const salt = { ...shrimp, id: 'i3', name: 'Sal' };
    const onAdd = vi.fn();
    render(
      <IngredientPicker
        ingredients={[shrimp, rice, salt]}
        used={[{ kind: 'ingredient', refId: 'i3' }]}
        onAdd={onAdd}
        onClose={() => undefined}
      />,
    );
    const box = (name: RegExp) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
    expect(box(/Sal/).disabled).toBe(true);
    fireEvent.click(box(new RegExp(shrimp.name)));
    fireEvent.change(screen.getByLabelText(`Cantidad de ${shrimp.name}`), {
      target: { value: '0,5' },
    });
    fireEvent.change(screen.getByLabelText(`Unidad de ${shrimp.name}`), {
      target: { value: 'kg' },
    });
    // Buscar otro no desmarca el anterior
    const search = screen.getByLabelText('Buscar ingrediente');
    fireEvent.change(search, { target: { value: 'arroz' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Agregar 2' }));
    await screen.findByText('Escribe la cantidad de Arroz.');
    expect(onAdd).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Cantidad de Arroz'), { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agregar 2' }));
    await waitFor(() =>
      expect(onAdd).toHaveBeenCalledWith([
        { kind: 'ingredient', refId: 'i1', quantity: '0.5', unit: 'kg' },
        { kind: 'ingredient', refId: 'i2', quantity: '120', unit: 'g' },
      ]),
    );
  });
});

describe('Subrecetas', () => {
  it('muestra el costo y guarda una nueva', async () => {
    const existing: SubRecipe = {
      id: 's1',
      organizationId: 'o',
      name: 'Salsa Tampico',
      yieldBaseQty: 1000,
      yieldUnit: 'g',
      yieldPercent: 50,
      lines: [{ kind: 'ingredient', refId: 'i1', quantityBase: 500 }],
      updatedAt: '',
    };
    const save = vi.spyOn(apiClient, 'saveSubRecipe').mockResolvedValue({} as never);
    render(
      <SubRecipesTab
        branchId="b"
        ingredients={[shrimp]}
        subRecipes={[existing]}
        onReload={async () => undefined}
      />,
    );
    // 500 g a $200/kg = $100; con 50% de rendimiento, $200
    expect(screen.getByText('$200.00')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Nombre de la subreceta'), {
      target: { value: 'Relleno' },
    });
    fireEvent.change(screen.getByPlaceholderText('Cant.'), { target: { value: '300' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Insumo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar subreceta' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        'b',
        expect.objectContaining({
          name: 'Relleno',
          yieldBaseQty: 1000,
          lines: [{ kind: 'ingredient', refId: 'i1', quantityBase: 300 }],
        }),
      ),
    );
  });
});
