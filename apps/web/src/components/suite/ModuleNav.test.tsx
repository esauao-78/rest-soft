import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiClient } from '@/lib/api-client';
import { saveTrail, visitModule } from '@/lib/module-trail';
import { ModuleNav } from './ModuleNav';

beforeEach(() => {
  sessionStorage.clear();
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

it('recuerda el recorrido sin dar vueltas entre dos módulos', () => {
  let trail = visitModule([], '/operacion/mesas');
  trail = visitModule(trail, '/administracion/productos?ver=fichas');
  trail = visitModule(trail, '/administracion/inventario');
  expect(trail).toHaveLength(3);
  expect(visitModule(trail, '/administracion/productos?ver=fichas')).toEqual([
    '/operacion/mesas',
    '/administracion/productos?ver=fichas',
  ]);
});

it('regresa al módulo y a la sección de donde se viene', () => {
  saveTrail(['/operacion/mesas', '/administracion/productos?ver=fichas']);
  window.history.replaceState(null, '', '/administracion/inventario');
  render(<ModuleNav />);
  expect(screen.getByRole('link', { name: 'Regresar a Fichas técnicas' }).getAttribute('href')).toBe(
    '/administracion/productos?ver=fichas',
  );
});

it('sin recorrido regresa a Mesas y abre el menú en la lista del módulo', async () => {
  vi.spyOn(apiClient, 'getMe').mockResolvedValue({
    session: { role: 'owner', enabledModules: [] },
  } as never);
  window.history.replaceState(null, '', '/administracion/productos?ver=fichas');
  render(<ModuleNav />);
  expect(screen.getByRole('link', { name: 'Regresar a Mesas' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Abrir menú' }));
  const link = await screen.findByRole('link', { name: 'Fichas técnicas' });
  expect(link.getAttribute('aria-current')).toBe('page');
});
