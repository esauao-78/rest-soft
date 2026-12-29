import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CatalogProduct } from '@mesa-norte/contracts';
import { needsChoice, StoreProductCard } from '@/components/store/StoreProductCard';

const product = (required: boolean, variants: unknown[] = []) =>
  ({
    id: 'p1',
    name: 'Camaroncito Hot',
    description: '',
    basePriceCents: 17_400,
    imageUrl: null,
    prepTimeMinutes: null,
    variants,
    modifierGroups: [
      { id: 'g', name: 'Extras', required, minSelect: 0, maxSelect: 2, options: [{ id: 'o', name: 'Queso', priceCents: 1_000, available: true }] },
    ],
  }) as unknown as CatalogProduct;

describe('Platillo de la tienda en línea', () => {
  it('con extras opcionales se agrega directo y los extras quedan aparte', () => {
    const onAdd = vi.fn();
    const onExtras = vi.fn();
    render(<StoreProductCard product={product(false)} onAdd={onAdd} onExtras={onExtras} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Agregar Camaroncito Hot' }));
    expect(onAdd).toHaveBeenCalledOnce();
    expect(onExtras).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Elegir extras de Camaroncito Hot' }));
    expect(onExtras).toHaveBeenCalledOnce();
  });

  it('pide elegir solo si hay tamaños u opciones obligatorias', () => {
    expect(needsChoice(product(false))).toBe(false);
    expect(needsChoice(product(true))).toBe(true);
    expect(needsChoice(product(false, [{ id: 'v' }]))).toBe(true);
  });
});
