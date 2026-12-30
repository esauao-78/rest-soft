import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DriverCashSummary } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { DriverCuts } from './DriverCuts';

vi.mock('@/lib/api-client', () => ({
  apiClient: { getCashState: vi.fn(), closeDriverCut: vi.fn() },
}));

const collection = (orderId: string, amountCents: number) => ({
  orderId,
  folio: orderId.toUpperCase(),
  customerName: 'Cliente',
  deliveredAt: null,
  amountCents,
  method: 'efectivo' as const,
});
const driver: DriverCashSummary = {
  driverUserId: 'carlos',
  driverName: 'Carlos',
  collections: [collection('p1', 10_000), collection('p2', 5_000)],
  cashCents: 15_000,
};

describe('Corte de repartidores', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    });
    vi.mocked(apiClient.getCashState).mockResolvedValue({
      openSessions: [{ id: 'caja-1', registerName: 'Caja 1' }],
    } as never);
  });

  it('calcula lo que debe entregar y manda el corte con la forma de pago corregida', async () => {
    vi.mocked(apiClient.closeDriverCut).mockResolvedValue({
      settlement: { driverName: 'Carlos', differenceCents: -1_000 },
    } as never);
    const onDone = vi.fn(async () => undefined);
    render(
      <DriverCuts branchId="b" drivers={[driver]} error={null} settlements={[]} onDone={onDone} />,
    );
    expect(screen.getByText('$150.00')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hacer corte' }));
    await waitFor(() => expect(apiClient.getCashState).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText('Cómo pagó P2'), { target: { value: 'transferencia' } });
    fireEvent.change(screen.getByLabelText(/Cambio que llevaba/), { target: { value: '200' } });
    expect(screen.getByText('$300.00')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Efectivo que entrega/), { target: { value: '290' } });
    expect(screen.getByText(/Faltan \$10.00/)).toBeTruthy();
    fireEvent.submit(document.querySelector('form')!);

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(apiClient.closeDriverCut).toHaveBeenCalledWith(
      'b',
      {
        driverUserId: 'carlos',
        cashSessionId: 'caja-1',
        openingFundCents: 20_000,
        declaredCashCents: 29_000,
        orders: [
          { orderId: 'p1', method: 'efectivo', amountCents: 10_000 },
          { orderId: 'p2', method: 'transferencia', amountCents: 5_000 },
        ],
      },
      expect.stringMatching(/^corte-/),
    );
  });

  it('sin caja abierta no hace el corte', async () => {
    vi.mocked(apiClient.getCashState).mockResolvedValue({ openSessions: [] } as never);
    vi.mocked(apiClient.closeDriverCut).mockClear();
    render(
      <DriverCuts branchId="b" drivers={[driver]} error={null} settlements={[]} onDone={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Hacer corte' }));
    expect(await screen.findByRole('link', { name: 'Abrir caja', hidden: true })).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Efectivo que entrega/), { target: { value: '150' } });
    fireEvent.submit(document.querySelector('form')!);
    expect(await screen.findByText('Abre una caja antes de hacer el corte.')).toBeTruthy();
    expect(apiClient.closeDriverCut).not.toHaveBeenCalled();
  });
});
