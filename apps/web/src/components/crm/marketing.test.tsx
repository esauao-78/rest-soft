import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTOMATION_RECIPES,
  DEFAULT_AUTOMATION_LIMITS,
  type AutomationsState,
  type CustomerRecord,
  type TaskRecord,
} from '@mesa-norte/contracts';
import { AutomationsPanel } from '@/components/automations/AutomationsPanel';
import { CustomerDirectory } from '@/components/crm/CustomerDirectory';
import { TasksPanel } from '@/components/tasks/TasksPanel';
import { apiClient } from '@/lib/api-client';
import { suiteApi } from '@/lib/suite-api';

beforeEach(() => {
  vi.restoreAllMocks();
  // jsdom no abre ventanas <dialog>
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
});

const customer = (id: string, change: Partial<CustomerRecord> = {}) =>
  ({
    id,
    organizationId: 'org',
    name: id,
    phone: '6691234567',
    email: '',
    group: 'nuevo',
    visitsCount: 1,
    lastPurchaseAt: null,
    preferences: '',
    creditLimitCents: 0,
    creditBalanceCents: 0,
    pointsBalance: 0,
    birthday: null,
    consentEmail: false,
    consentWhatsapp: true,
    consentSms: false,
    unsubscribed: false,
    unsubscribedAt: null,
    createdAt: '2020-01-01T00:00:00Z',
    updatedAt: '2020-01-01T00:00:00Z',
    ...change,
  }) as CustomerRecord;

describe('Directorio de clientes', () => {
  const show = (customers: CustomerRecord[]) => {
    vi.spyOn(suiteApi, 'customerInsights').mockResolvedValue({ insights: {} });
    vi.spyOn(suiteApi, 'customerProfile').mockImplementation(async (_b, id) => ({
      customer: customers.find((c) => c.id === id)!,
      insight: { spentCents: 0, orders: 0, recentOrders: 0, lastOrderAt: null, favorites: [] },
      timeline: [],
    }));
    render(
      <CustomerDirectory
        branchId="b"
        customers={customers}
        rewards={[]}
        canDiscount
        canManage
        reload={async () => undefined}
        onNotice={vi.fn()}
        onError={vi.fn()}
      />,
    );
  };

  it('filtra por etiqueta', () => {
    show([customer('Ana', { tags: ['terraza'] }), customer('Beto')]);
    fireEvent.change(screen.getByLabelText('Etiqueta'), { target: { value: 'terraza' } });
    expect(screen.getByRole('button', { name: 'Ver Ana' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ver Beto' })).toBeNull();
  });

  it('no da por aceptadas las promociones ni las manda si no se tocaron', async () => {
    show([customer('Ana')]);
    const save = vi
      .spyOn(apiClient, 'upsertCustomer')
      .mockResolvedValue({ requestId: '1', customer: customer('Ana') });
    fireEvent.click(screen.getByRole('button', { name: 'Ver Ana' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    const box = screen.getByLabelText('Aceptó promociones por WhatsApp') as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cliente' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0]![1]).not.toHaveProperty('consentWhatsapp');
  });
});

describe('Tareas', () => {
  const task = (id: string, change: Partial<TaskRecord> = {}) =>
    ({
      id,
      title: id,
      notes: '',
      urgent: false,
      status: 'pendiente',
      dueDate: '2030-01-10',
      dueTime: '',
      assigneeId: '',
      assigneeName: '',
      repeat: 'nunca',
      weekdays: [],
      customerId: null,
      customerName: '',
      completedAt: null,
      completedBy: '',
      ...change,
    }) as TaskRecord;
  const list = (tasks: TaskRecord[], canManage: boolean) =>
    vi.spyOn(suiteApi, 'tasks').mockResolvedValue({
      today: '2030-01-10',
      time: '12:00',
      canManage,
      me: 'yo',
      tasks,
      people: [],
    });

  it('separa las de hoy, marca la vencida y deja terminarla', async () => {
    list([task('Abrir', { dueTime: '09:00' }), task('Inventario', { dueDate: '2030-01-12' })], false);
    const done = vi
      .spyOn(suiteApi, 'setTaskStatus')
      .mockResolvedValue({ task: task('Abrir', { status: 'hecha' }) });
    render(<TasksPanel branchId="b" />);
    expect(await screen.findByText(/Vencida: hoy a las 09:00/)).toBeTruthy();
    expect(screen.queryByText('Inventario')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nueva tarea' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como hecha: Abrir' }));
    await waitFor(() => expect(done).toHaveBeenCalledWith('b', 'Abrir', 'hecha'));
  });
});

describe('Automatizaciones', () => {
  const state = (change: Partial<AutomationsState> = {}): AutomationsState => ({
    recipes: Object.fromEntries(
      AUTOMATION_RECIPES.map((r) => [
        r.key,
        {
          enabled: false,
          amount: r.amount?.initial ?? 0,
          text: r.defaultText,
          templateName: '',
          templateLanguage: 'es_MX',
          assigneeId: '',
        },
      ]),
    ) as AutomationsState['recipes'],
    limits: DEFAULT_AUTOMATION_LIMITS,
    runs: [],
    connected: true,
    usesMeta: true,
    whatsappIncluded: true,
    people: [],
    ...change,
  });

  it('enciende una receta y avisa que falta la plantilla de Meta', async () => {
    const on = state();
    on.recipes.reserva_recordatorio = { ...on.recipes.reserva_recordatorio, enabled: true };
    vi.spyOn(suiteApi, 'automations').mockResolvedValue(state());
    const save = vi.spyOn(suiteApi, 'updateAutomations').mockResolvedValue(on);
    render(<AutomationsPanel branchId="b" />);
    const button = await screen.findByRole('switch', { name: 'Recordar la reserva' });
    expect(screen.queryByText(/Sin plantilla de Meta/)).toBeNull();
    fireEvent.click(button);
    expect(await screen.findByText(/Sin plantilla de Meta/)).toBeTruthy();
    expect(save).toHaveBeenCalledWith('b', {
      recipe: 'reserva_recordatorio',
      settings: { enabled: true },
    });
  });

  it('muestra cómo queda el mensaje con la opción de darse de baja', async () => {
    vi.spyOn(suiteApi, 'automations').mockResolvedValue(state({ usesMeta: false }));
    render(<AutomationsPanel branchId="b" />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Ajustar: Felicitar en su cumpleaños' }),
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Feliz cumpleaños, Lupita.*Responde BAJA/s)).toBeTruthy();
    expect(within(dialog).queryByText('Plantilla aprobada por Meta')).toBeNull();
  });
});
