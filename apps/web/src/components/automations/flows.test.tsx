import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_TRIGGER, type FlowsState, type FlowSummary } from '@mesa-norte/contracts';
import { FlowsTab } from '@/components/automations/FlowsTab';
import { suiteApi } from '@/lib/suite-api';

const flow: FlowSummary = {
  id: 'f1',
  organizationId: 'org',
  branchId: 'b',
  name: 'Bienvenida',
  enabled: true,
  enabledAt: '2026-12-01T00:00:00Z',
  once: true,
  trigger: EMPTY_TRIGGER,
  steps: [
    { id: 'a', kind: 'esperar', amount: 1, unit: 'dias' },
    { id: 'c', kind: 'condicion', test: 'compro', tag: '', cents: 0, yes: [], no: [
      { id: 'n', kind: 'whatsapp', text: 'Te extrañamos', templateName: '', templateLanguage: 'es_MX' },
    ] },
  ],
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  active: 2,
  finished: 1,
  at: { a: 2 },
};
const state: FlowsState = {
  flows: [flow],
  tags: ['VIP'],
  forms: [],
  people: [],
  whatsapp: { included: true, connected: true, usesMeta: true },
  emailConnected: false,
};

beforeEach(() => {
  vi.restoreAllMocks();
  // jsdom no abre ventanas <dialog>
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  vi.spyOn(suiteApi, 'flows').mockResolvedValue(state);
});

const click = (name: string | RegExp, role = 'button') =>
  fireEvent.click(screen.getByRole(role, { name }));

describe('Flujos visuales', () => {
  it('avisa antes de apagar un flujo con clientes en camino', async () => {
    const toggle = vi.spyOn(suiteApi, 'toggleFlow').mockResolvedValue({ flow });
    render(<FlowsTab branchId="b" />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Bienvenida' }));
    expect(screen.getByText(/Hay 2 clientes a la mitad/)).toBeTruthy();
    expect(toggle).not.toHaveBeenCalled();
    click('Apagar');
    await waitFor(() => expect(toggle).toHaveBeenCalledWith('b', 'f1', false));
  });

  it('dibuja los caminos y avisa lo que falta', async () => {
    render(<FlowsTab branchId="b" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar: Bienvenida' }));
    expect(screen.getByText('Sí')).toBeTruthy();
    expect(screen.getByText('No')).toBeTruthy();
    expect(screen.getByText('Te extrañamos')).toBeTruthy();
    expect(screen.getByText('2 clientes aquí')).toBeTruthy();
    expect(screen.getByText(/Sin plantilla de Meta/)).toBeTruthy();
  });

  it('agrega un paso dentro del Sí y lo guarda', async () => {
    const save = vi.spyOn(suiteApi, 'saveFlow').mockResolvedValue({ flow });
    render(<FlowsTab branchId="b" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar: Bienvenida' }));
    // Inicio, después de la espera, y luego el del Sí
    fireEvent.click(screen.getAllByRole('button', { name: 'Agregar un paso aquí' })[2]!);
    click(/Cambiar etiqueta/, 'radio');
    click('Continuar');
    fireEvent.change(await screen.findByRole('combobox', { name: /^Etiqueta/ }), { target: { value: 'VIP' } });
    click('Aceptar');
    expect(await screen.findByText('Poner «VIP»')).toBeTruthy();
    click('Guardar');
    await waitFor(() => expect(save).toHaveBeenCalled());
    const steps = save.mock.calls[0]![2].steps!;
    expect(steps[1]).toMatchObject({ yes: [{ kind: 'etiqueta', tag: 'VIP', action: 'agregar' }] });
  });

  it('una plantilla se guarda y se enciende de una vez', async () => {
    const save = vi.spyOn(suiteApi, 'saveFlow').mockResolvedValue({ flow: { ...flow, id: 'nuevo' } });
    const toggle = vi.spyOn(suiteApi, 'toggleFlow').mockResolvedValue({ flow });
    render(<FlowsTab branchId="b" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Usar plantilla: Cumpleaños' }));
    click('Guardar y encender');
    await waitFor(() => expect(toggle).toHaveBeenCalledWith('b', 'nuevo', true));
    expect(save.mock.calls[0]).toMatchObject(['b', null, { name: 'Cumpleaños', trigger: { kind: 'cumpleanos' } }]);
    expect(await screen.findByText(/está encendido/)).toBeTruthy();
  });

  it('si no se puede encender dice por qué y no pierde lo escrito', async () => {
    vi.spyOn(suiteApi, 'saveFlow').mockResolvedValue({ flow });
    vi.spyOn(suiteApi, 'toggleFlow').mockRejectedValue(new Error('Agrega al menos un paso.'));
    render(<FlowsTab branchId="b" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Crear desde cero' }));
    fireEvent.change(screen.getByLabelText('Nombre del flujo'), { target: { value: 'Mío' } });
    click('Guardar y encender');
    expect(await screen.findByText('Agrega al menos un paso.')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Nombre del flujo').value).toBe('Mío');
  });
});
