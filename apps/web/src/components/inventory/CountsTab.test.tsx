import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InventoryIngredient, StockCountRecord } from '@mesa-norte/contracts';

const api = vi.hoisted(() => ({
  stockCounts: vi.fn(),
  startStockCount: vi.fn(),
  saveStockCount: vi.fn(),
  finishStockCount: vi.fn(),
  removeStockCount: vi.fn(),
}));
vi.mock('@/lib/suite-api', () => ({ suiteApi: api }));

import { CountsTab, countSheetHtml } from './CountsTab';

const item = (id: string, name: string, extra: Partial<InventoryIngredient> = {}) =>
  ({
    id,
    name,
    sku: id,
    category: 'Proteína',
    baseUnit: 'g',
    onHandBaseQty: 2000,
    reservedBaseQty: 0,
    minStockBaseQty: 0,
    avgCostPerMajorUnitCents: 10_000,
    ...extra,
  }) as InventoryIngredient;

const count: StockCountRecord = {
  id: 'c1',
  organizationId: 'o',
  branchId: 'b',
  status: 'en_curso',
  createdBy: 'Ana',
  createdAt: '2026-12-01T18:00:00.000Z',
  finishedAt: null,
  lines: [
    {
      ingredientId: 'i1',
      name: 'Camarón <b>',
      category: 'Proteína',
      baseUnit: 'g',
      unit: 'kg',
      stockBase: 2000,
      countedBase: null,
      update: true,
    },
  ],
};

describe('CountsTab', () => {
  beforeEach(() => vi.clearAllMocks());

  it('elige qué contar, guarda al salir del campo y muestra la diferencia', async () => {
    api.stockCounts.mockResolvedValueOnce({ counts: [] }).mockResolvedValue({ counts: [count] });
    api.startStockCount.mockResolvedValue({ count });
    api.saveStockCount.mockResolvedValue({
      count: { ...count, lines: [{ ...count.lines[0], countedBase: 1500 }] },
    });
    render(
      <CountsTab
        branchId="b"
        businessLabel="Brisa"
        items={[item('i1', 'Camarón'), item('i2', 'Sal', { trackStock: false })]}
        onDone={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Nuevo conteo' }));
    expect(screen.queryByText('Sal')).toBeNull();
    fireEvent.click(screen.getByLabelText(/Camarón/));
    fireEvent.click(screen.getByRole('button', { name: 'Contar 1 artículo(s)' }));

    const input = await screen.findByLabelText(/Conteo de Camarón/);
    expect(api.startStockCount).toHaveBeenCalledWith('b', ['i1']);
    expect(screen.getByRole('button', { name: 'Terminar conteo' })).toHaveProperty('disabled', true);
    fireEvent.change(input, { target: { value: '1.5' } });
    expect(screen.getByText('-500 g')).toBeTruthy();
    fireEvent.blur(input);
    await waitFor(() =>
      expect(api.saveStockCount).toHaveBeenCalledWith('b', 'c1', [
        { ingredientId: 'i1', counted: 1.5, unit: 'kg' },
      ]),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Terminar conteo' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
  });

  it('la hoja impresa no ejecuta lo que traiga el nombre', () => {
    expect(countSheetHtml(count, 'Brisa')).not.toContain('<b>');
  });
});
