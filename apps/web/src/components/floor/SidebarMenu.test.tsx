import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ALL_USER_VIEWS } from '@mesa-norte/contracts';
import { SidebarMenu } from './SidebarMenu';

describe('SidebarMenu', () => {
  it('abre Operación y cambia de lista sin acumular abiertas', () => {
    render(<SidebarMenu currentHref="/operacion/mesas" views={[...ALL_USER_VIEWS]} />);
    expect(screen.getByRole('link', { name: 'Mesas' }).getAttribute('aria-current')).toBe('page');
    expect(screen.queryByRole('link', { name: 'Productos' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Productos' }));
    expect(screen.getByRole('link', { name: 'Productos' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Mesas' })).toBeNull();
  });

  it('oculta las listas y pantallas que la persona no tiene asignadas', () => {
    render(<SidebarMenu currentHref="/operacion/mesas" views={['mesas', 'pedidos']} />);
    expect(screen.getByRole('link', { name: 'Pedidos y comandas' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Caja y ventas' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Finanzas' })).toBeNull();
  });
});
