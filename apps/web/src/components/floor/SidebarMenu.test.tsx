import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { ALL_USER_VIEWS } from '@mesa-norte/contracts';
import { SidebarMenu } from './SidebarMenu';

describe('SidebarMenu', () => {
  beforeEach(() => sessionStorage.clear());

  it('al regresar a Mesas deja abierta la lista del último módulo', () => {
    const first = render(<SidebarMenu currentHref="/operacion/mesas" views={[...ALL_USER_VIEWS]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Productos' }));
    first.unmount();
    render(<SidebarMenu currentHref="/operacion/mesas" views={[...ALL_USER_VIEWS]} />);
    expect(screen.getByRole('link', { name: 'Fichas técnicas' })).toBeTruthy();
  });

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
    expect(screen.getByRole('link', { name: 'Reservas' }).getAttribute('href')).toBe(
      '/operacion/pedidos?canal=reservas',
    );
    expect(screen.queryByRole('button', { name: 'Ventas y cajas' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Finanzas' })).toBeNull();
  });

  it('separa ventas, monitores, gastos y finanzas', () => {
    render(<SidebarMenu currentHref="/operacion/mesas" views={['caja', 'cocina', 'finanzas']} />);
    const linksOf = (name: string) => {
      fireEvent.click(screen.getByRole('button', { name }));
      return screen.getAllByRole('link').map((link) => link.textContent);
    };
    expect(linksOf('Monitores')).toEqual(['Monitor de cocina', 'Monitor de barra']);
    expect(linksOf('Gastos')).toEqual(['Historial de gastos', 'Compras y devoluciones', 'Categorías de gastos']);
    expect(linksOf('Ventas y cajas')).toContain('Arqueos de caja');
    expect(linksOf('Finanzas')).toContain('Conciliación bancaria');
    expect(linksOf('Proveedores')).toEqual([
      'Listado',
      'Cuentas corrientes',
      'Compras y devoluciones',
    ]);
  });

  it('reúne el marketing en su propio módulo', () => {
    render(<SidebarMenu currentHref="/operacion/mesas" views={[...ALL_USER_VIEWS]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Marketing' }));
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Copiloto',
      'Campañas y ventas',
      'Páginas de promociones',
      'Formularios y encuestas',
      'Correos masivos',
      'Automatizaciones',
    ]);
  });

  it('pone los cobros en línea en Configuración, también para contabilidad', () => {
    render(<SidebarMenu currentHref="/operacion/mesas" views={['finanzas', 'pagos_cfdi']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Finanzas' }));
    expect(screen.queryByRole('link', { name: 'Cobros en línea' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Configuración' }));
    expect(screen.getByRole('link', { name: 'Cobros en línea' }).getAttribute('href')).toBe(
      '/administracion/pagos-cfdi',
    );
  });

  it('muestra las tareas a todos y las automatizaciones solo con Marketing', () => {
    const { unmount } = render(<SidebarMenu currentHref="/operacion/tareas" views={['caja']} />);
    expect(screen.getByRole('link', { name: 'Tareas' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clientes y tienda' })).toBeNull();
    unmount();
    render(<SidebarMenu currentHref="/operacion/automatizaciones" views={['marketing']} />);
    expect(screen.getByRole('link', { name: 'Automatizaciones' })).toBeTruthy();
  });

  it('pone las fichas técnicas en Productos y los proveedores aparte', () => {
    render(<SidebarMenu currentHref="/administracion/productos" views={['productos']} />);
    expect(screen.getByRole('link', { name: 'Fichas técnicas' }).getAttribute('href')).toBe(
      '/administracion/productos?ver=fichas',
    );
    expect(screen.queryByRole('button', { name: 'Proveedores' })).toBeNull();
  });

  it('separa ingredientes, recetas, conteos, mermas y traspasos', () => {
    render(<SidebarMenu currentHref="/administracion/inventario" views={['inventario']} />);
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Ingredientes',
      'Recetas',
      'Subrecetas',
      'Control de stock',
      'Conteo físico',
      'Mermas',
      'Traspasos',
      'Control de inventario',
      'Costeo',
    ]);
  });
});
