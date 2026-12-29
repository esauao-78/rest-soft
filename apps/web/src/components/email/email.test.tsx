import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailCampaignSummary, EmailState } from '@mesa-norte/contracts';
import { EmailOptOut } from '@/components/email/EmailOptOut';
import { EmailsPanel } from '@/components/email/EmailsPanel';
import { suiteApi } from '@/lib/suite-api';

const connection = {
  fromEmail: 'hola@brisa.mx',
  fromName: 'Brisa',
  address: 'Malecón 100',
  connectedAt: '2026-12-01T00:00:00Z',
} as EmailState['connection'];
const state: EmailState = {
  today: '2026-12-28',
  time: '12:00',
  business: 'Brisa',
  isOwner: true,
  connection,
  campaigns: [],
  reach: { todos: 3, nuevos: 1 } as unknown as EmailState['reach'],
  tags: [],
  photos: [],
  design: null,
  hasStore: false,
  pages: [],
};

beforeEach(() => {
  vi.restoreAllMocks();
  // jsdom no abre ventanas <dialog>
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
});

describe('Correos masivos', () => {
  it('sin Mailjet lo dice y no deja enviar', async () => {
    vi.spyOn(suiteApi, 'email').mockResolvedValue({ ...state, connection: null });
    render(<EmailsPanel branchId="b" />);
    expect(await screen.findByRole('button', { name: 'Conectar Mailjet' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Crear correo' }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Revisar y enviar' }).disabled).toBe(true);
  });

  it('muestra a cuántos llega antes de enviar', async () => {
    vi.spyOn(suiteApi, 'email').mockResolvedValue(state);
    const save = vi.spyOn(suiteApi, 'saveEmailCampaign').mockResolvedValue({
      campaign: { id: 'c1', name: 'Hola' } as EmailCampaignSummary,
      reach: 3,
    });
    const launch = vi
      .spyOn(suiteApi, 'launchEmailCampaign')
      .mockResolvedValue({ campaign: {} as EmailCampaignSummary });
    render(<EmailsPanel branchId="b" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Crear correo' }));
    fireEvent.change(screen.getByLabelText('Asunto'), { target: { value: 'Hola' } });
    fireEvent.change(screen.getByLabelText('Mensaje'), { target: { value: 'Ven hoy' } });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar y enviar' }));
    expect(await screen.findByText('Enviar a 3 clientes')).toBeTruthy();
    expect(save.mock.calls[0]![2]).toMatchObject({ content: { subject: 'Hola', body: 'Ven hoy' } });
    expect(launch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar ahora' }));
    await waitFor(() => expect(launch).toHaveBeenCalledWith('b', 'c1', null));
  });

  it('la baja se confirma con un botón', async () => {
    vi.spyOn(suiteApi, 'emailOptOutInfo').mockResolvedValue({ business: 'Brisa', email: 'l***@correo.mx', done: false });
    const out = vi
      .spyOn(suiteApi, 'emailOptOut')
      .mockResolvedValue({ business: 'Brisa', email: '', done: true });
    render(<EmailOptOut token="t" />);
    const button = await screen.findByRole('button', { name: 'Dejar de recibir correos' });
    expect(out).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(await screen.findByText('Ya no recibirás correos')).toBeTruthy();
  });
});
