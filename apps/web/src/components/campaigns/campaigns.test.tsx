import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignsState, MessageCampaignSummary, SharedLink } from '@mesa-norte/contracts';
import { CampaignsPanel } from '@/components/campaigns/CampaignsPanel';
import { currentCampaign, rememberCampaign } from '@/lib/campaign-origin';
import { suiteApi } from '@/lib/suite-api';

const state: CampaignsState = {
  today: '2026-12-28',
  time: '12:00',
  business: 'Brisa',
  isOwner: true,
  limits: { fromHour: 9, toHour: 21, restDays: 7 },
  whatsapp: { connected: true, included: true, usesMeta: true },
  connections: { instagram: false, messenger: false },
  reach: { todos: 3, nuevos: 1 } as unknown as CampaignsState['reach'],
  socialReach: { instagram: 0, messenger: 0 },
  tags: [],
  pages: [{ title: 'Tienda en línea', path: '/tienda?slug=brisa' }],
  coupons: [],
  campaigns: [],
  links: [],
};

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  // jsdom no abre ventanas <dialog>
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
});

describe('Campañas y ventas', () => {
  it('antes de enviar dice a cuántos llega y a quiénes no', async () => {
    vi.spyOn(suiteApi, 'campaigns').mockResolvedValue(state);
    const save = vi.spyOn(suiteApi, 'saveCampaign').mockResolvedValue({
      campaign: { id: 'c1', name: 'Hola' } as MessageCampaignSummary,
      reach: { ready: 2, resting: 1, needTemplate: 0, attended: 0 },
    });
    const launch = vi.spyOn(suiteApi, 'launchCampaign').mockResolvedValue({});
    render(<CampaignsPanel branchId="b" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Crear campaña' }));
    fireEvent.change(screen.getByLabelText('Texto'), { target: { value: 'Hola {nombre}' } });
    expect(screen.getByText(/Hola Lupita/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Revisar y enviar' }));
    expect(await screen.findByText('Enviar a 2 personas')).toBeTruthy();
    expect(screen.getByText(/1 persona: ya recibieron una promoción/)).toBeTruthy();
    expect(save.mock.calls[0]![2]).toMatchObject({ channel: 'whatsapp', text: 'Hola {nombre}' });
    expect(launch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar ahora' }));
    await waitFor(() => expect(launch).toHaveBeenCalledWith('b', 'c1', null));
  });

  it('explica la regla de 24 horas y no deja enviar sin conexión', async () => {
    vi.spyOn(suiteApi, 'campaigns').mockResolvedValue(state);
    render(<CampaignsPanel branchId="b" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Crear campaña' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Instagram' }));
    expect(screen.getByText(/te escribió en las últimas 24 horas/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Revisar y enviar' }).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Enviar prueba' })).toBeNull();
  });

  it('crea un enlace y muestra su QR', async () => {
    vi.spyOn(suiteApi, 'campaigns').mockResolvedValue(state);
    vi.spyOn(suiteApi, 'saveCampaignLink').mockResolvedValue({
      link: { id: 'l1', code: 'abcd2345', name: 'Historia', path: '/tienda?slug=brisa' } as SharedLink,
    });
    render(<CampaignsPanel branchId="b" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Enlaces' }));
    fireEvent.click(screen.getByRole('button', { name: 'Crear enlace' }));
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Historia' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect((await screen.findByLabelText<HTMLInputElement>('Enlace')).value).toContain('/l/abcd2345');
  });

  it('muestra lo que vendió cada campaña', async () => {
    vi.spyOn(suiteApi, 'campaigns').mockResolvedValue(state);
    vi.spyOn(suiteApi, 'campaignReport').mockResolvedValue({
      days: 30,
      branchCents: 100_000,
      direct: { orders: 1, cents: 25_000 },
      after: { orders: 0, cents: 0 },
      rows: [
        {
          id: 'l1',
          kind: 'enlace',
          name: 'Historia',
          at: '2026-12-20T12:00:00Z',
          sent: null,
          visits: 8,
          reservations: 0,
          direct: { orders: 1, cents: 25_000 },
          after: { orders: 0, cents: 0 },
        },
      ],
    });
    render(<CampaignsPanel branchId="b" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Ventas generadas' }));
    expect(await screen.findByText('Historia')).toBeTruthy();
    expect(screen.getByText('1 venta, 25% de la sucursal')).toBeTruthy();
  });

  it('recuerda el enlace siete días', () => {
    rememberCampaign('abcd2345');
    expect(currentCampaign()).toBe('abcd2345');
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 8 * 86_400_000);
    expect(currentCampaign()).toBeUndefined();
    localStorage.setItem('restia:campaign:v1', 'roto');
    expect(currentCampaign()).toBeUndefined();
  });
});
