import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { CatalogCategory, CatalogProduct } from '@mesa-norte/contracts';
import { ComboFields } from './ComboFields';

const product = (id: string, costCents: number | null, extra: object = {}) =>
  ({ id, name: id, categoryId: 'c', basePriceCents: 5_000, costCents, isCombo: false, ...extra }) as unknown as CatalogProduct;

it('muestra el costo, la utilidad y el margen del combo', () => {
  const onChange = vi.fn();
  render(
    <ComboFields
      products={[product('Rollo', 3_000), product('Agua', 1_000), product('Otro combo', 1, { isCombo: true })]}
      categories={[{ id: 'c', name: 'Menú' } as CatalogCategory]}
      lines={[{ productId: 'Rollo', quantity: 2 }]}
      onChange={onChange}
      costOf={(p) => p.costCents}
      priceCents={10_000}
      platformCents={0}
    />,
  );
  expect(screen.getAllByText('$60.00').length).toBeGreaterThan(0);
  expect(screen.getAllByText('$40.00').length).toBeGreaterThan(0);
  expect(screen.getAllByText('40%').length).toBeGreaterThan(0);
  expect(screen.queryByRole('option', { name: /Otro combo/ })).toBeNull();
  fireEvent.change(screen.getByLabelText('Agregar producto al combo'), { target: { value: 'Agua' } });
  expect(onChange).toHaveBeenCalledWith([
    { productId: 'Rollo', quantity: 2 },
    { productId: 'Agua', quantity: 1 },
  ]);
});
