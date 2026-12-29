import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { SaleTicketView, StorePaymentsOverview } from '@mesa-norte/contracts';
import ConectarMercadoPagoPage from '@/app/conectar-mercadopago/page';
import TiendaPublicaPage from '@/app/tienda/page';
import { TicketPanel } from '@/components/cash/TicketPanel';
import { StorePaymentReturn } from '@/components/store/StorePaymentReturn';
import { apiClient } from '@/lib/api-client';
import * as leavePage from '@/lib/leave-page';
import { StorePaymentsCard } from './StorePaymentsCard';

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

const connection = {
  sellerId: '9001',
  accountName: 'BRISA',
  test: false,
  connectedAt: '2026-12-01T00:00:00.000Z',
  connectedBy: 'Ana',
  expiresAt: '2027-06-01T00:00:00.000Z',
  needsReconnect: false,
  accepting: true,
};
const overview = (extra: Partial<StorePaymentsOverview>) =>
  vi.spyOn(apiClient, 'getStorePayments').mockResolvedValue({
    storePayments: { mode: 'live', active: false, connection: null, issues: [], ...extra },
  });

it('el Dueño conecta con un botón y Gerencia solo lo consulta', async () => {
  overview({});
  const connect = vi
    .spyOn(apiClient, 'connectStorePayments')
    .mockResolvedValue({ url: 'https://auth.mercadopago.com/authorization' });
  const leave = vi.spyOn(leavePage, 'leaveTo').mockReturnValue(new Promise(() => {}));
  const { unmount } = render(<StorePaymentsCard isOwner />);
  fireEvent.click(await screen.findByRole('button', { name: 'Conectar Mercado Pago' }));
  await waitFor(() =>
    expect(leave).toHaveBeenCalledWith('https://auth.mercadopago.com/authorization'),
  );
  expect(connect).toHaveBeenCalledTimes(1);
  unmount();
  render(<StorePaymentsCard isOwner={false} />);
  await screen.findByText(/Solo el Dueño/);
  expect(screen.queryByRole('button')).toBeNull();
});

it('pide conectar otra vez cuando la cuenta dejó de servir y muestra lo pendiente', async () => {
  overview({
    connection: { ...connection, needsReconnect: true },
    issues: [
      { id: 'x', amountCents: 5000, status: 'review', detail: 'Revísalo.', createdAt: '' },
    ],
  });
  render(<StorePaymentsCard isOwner />);
  expect(await screen.findByRole('button', { name: 'Volver a conectar' })).toBeTruthy();
  expect(screen.getByText('$50.00')).toBeTruthy();
});

it('apagado no ofrece conectar', async () => {
  overview({ mode: 'off' });
  render(<StorePaymentsCard isOwner />);
  await screen.findByText(/todavía no está disponible/);
  expect(screen.queryByRole('button')).toBeNull();
});

it('usa el código de Mercado Pago una vez y lo quita de la dirección', async () => {
  window.history.replaceState(null, '', '/conectar-mercadopago?code=abc&state=xyz');
  const complete = vi.spyOn(apiClient, 'completeStorePayments').mockResolvedValue({
    storePayments: { mode: 'live', active: true, connection, issues: [] },
  });
  render(<ConectarMercadoPagoPage />);
  await screen.findByText(/Cuenta BRISA conectada/);
  expect(complete.mock.calls).toEqual([['abc', 'xyz']]);
  expect(window.location.search).toBe('');
});

it('al volver muestra el resultado y abre el seguimiento solo si está pagado', async () => {
  const get = vi.spyOn(apiClient, 'getStorefrontPayment').mockResolvedValue({
    payment: {
      status: 'pending',
      message: 'Todavía no recibimos la confirmación.',
      amountCents: 21000,
      url: 'https://www.mercadopago.com.mx/x',
      trackingToken: null,
    },
  });
  const onPaid = vi.fn();
  const { unmount } = render(<StorePaymentReturn token="t" paymentId="71" onPaid={onPaid} />);
  expect((await screen.findByRole('link')).getAttribute('href')).toContain('mercadopago.com.mx');
  expect(onPaid).not.toHaveBeenCalled();
  unmount();
  get.mockResolvedValue({
    payment: { status: 'paid', message: 'Pago confirmado.', amountCents: 21000, url: null, trackingToken: 't' },
  });
  render(<StorePaymentReturn token="t" onPaid={onPaid} />);
  await waitFor(() => expect(onPaid).toHaveBeenCalledWith('t'));
});

it('la tienda abre Mercado Pago sin crear el pedido, y no lo ofrece si está apagado', async () => {
  window.history.replaceState(null, '', '/tienda?slug=brisa');
  const storefront = {
    config: { slug: 'brisa', brandTitle: 'Brisa', scheduleLabel: '', subdomain: '', pickupEnabled: true, deliveryZones: [] },
    categories: [],
    products: [
      { id: 'p1', name: 'Taco', description: '', basePriceCents: 5000, variants: [], modifierGroups: [] },
    ],
    paymentMethods: {
      cashOnDelivery: true,
      mercadoPagoEnabled: true,
      mercadoPagoPublicKey: null,
      stripeEnabled: false,
      stripePublishableKey: null,
    },
  } as unknown as Awaited<ReturnType<typeof apiClient.getPublicStorefront>>;
  const load = vi.spyOn(apiClient, 'getPublicStorefront').mockResolvedValue(storefront);
  vi.spyOn(apiClient, 'quotePublicStorefront').mockRejectedValue(new Error('x'));
  const checkout = vi.spyOn(apiClient, 'checkoutPublicStorefront');
  const pay = vi
    .spyOn(apiClient, 'payPublicStorefront')
    .mockResolvedValue({ payment: { url: 'https://www.mercadopago.com.mx/x', token: 't' } });
  const leave = vi.spyOn(leavePage, 'leaveTo').mockReturnValue(new Promise(() => {}));
  const { unmount } = render(<TiendaPublicaPage />);
  fireEvent.click(await screen.findByRole('button', { name: /^\+ Agregar/ }));
  fireEvent.click(screen.getByLabelText('Pago con tarjeta débito o crédito'));
  fireEvent.change(screen.getByPlaceholderText('Tu nombre *'), { target: { value: 'Camila' } });
  fireEvent.change(screen.getByPlaceholderText('Tu WhatsApp / teléfono *'), {
    target: { value: '6695550199' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Pagar · $50.00' }));
  await waitFor(() => expect(leave).toHaveBeenCalledWith('https://www.mercadopago.com.mx/x'));
  expect(pay).toHaveBeenCalledTimes(1);
  expect(checkout).not.toHaveBeenCalled();
  unmount();

  load.mockResolvedValue({
    ...storefront,
    paymentMethods: { ...storefront.paymentMethods!, mercadoPagoEnabled: false },
  });
  render(<TiendaPublicaPage />);
  await screen.findByRole('button', { name: /^\+ Agregar/ });
  expect(screen.queryByText(/tarjeta débito/)).toBeNull();
});

it('el reembolso de un pago en línea se hace en Mercado Pago', () => {
  const ticket = {
    orderId: 'o1',
    folio: 'P-1',
    channelLabel: 'Domicilio',
    tableNumber: null,
    waiterName: 'Tienda en línea',
    subtotalCents: 17500,
    discountCents: 0,
    deliveryFeeCents: 3500,
    netSalesTotalCents: 21000,
    tipsTotalCents: 0,
    paidAppliedCents: 21000,
    refundedCents: 0,
    balanceDueCents: 0,
    changeTotalCents: 0,
    paymentStatus: 'pagado',
    items: [],
    payments: [
      { id: 'p', method: 'transferencia', externalReference: 'MP:71', amountAppliedCents: 21000 },
    ],
    refunds: [],
  } as unknown as SaleTicketView;
  render(
    <TicketPanel ticket={ticket} canRefund needsPin={false} submitting={false} error={null} onRefund={vi.fn()} />,
  );
  expect(screen.getByText('Envío')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Reembolsar' }));
  expect(screen.getByText(/Se devuelve en Mercado Pago/)).toBeTruthy();
  expect(screen.queryByLabelText('Se devuelve por')).toBeNull();
});
