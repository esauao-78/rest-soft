import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { apiClient, ApiClientError, setStoredToken } from '@/lib/api-client';
import SuscripcionPage from './page';

afterEach(() => vi.restoreAllMocks());

it('no muestra un error de conexión mientras se abre Mercado Pago', async () => {
  setStoredToken('token');
  const data = {
    mercadoPagoAvailable: true,
    subscription: {
      organizationName: 'Prueba',
      planCode: 'basico',
      branchCount: 1,
      status: 'active',
      couponCode: null,
      netBeforeIvaCents: 39900,
      totalWithIvaCents: 46284,
      currentPeriodEnd: '2027-01-01T00:00:00.000Z',
      branchModuleOverrides: {},
    },
    usage: {},
    plans: [],
    coupons: [],
    events: [],
    policy: { summary: '' },
  } as unknown as Awaited<ReturnType<typeof apiClient.getTenantSubscription>>;
  // Al salir de la página, el navegador corta cualquier consulta nueva
  const load = vi
    .spyOn(apiClient, 'getTenantSubscription')
    .mockResolvedValueOnce(data)
    .mockRejectedValue(
      new ApiClientError(0, { code: 'NETWORK_ERROR', message: 'Consulta cortada', requestId: 'x' }),
    );
  const checkout = vi
    .spyOn(apiClient, 'openMercadoPagoCheckout')
    .mockResolvedValue({ url: 'https://www.mercadopago.com.mx/subscriptions/checkout' });
  vi.spyOn(console, 'error').mockImplementation(() => {}); // jsdom no navega

  render(<SuscripcionPage />);
  fireEvent.change(await screen.findByLabelText(/Correo de tu cuenta de Mercado Pago/), {
    target: { value: 'comprador@testuser.com' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Pagar con Mercado Pago' }));

  await waitFor(() => expect(checkout).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.queryByText('Consulta cortada')).toBeNull();
  expect(load).toHaveBeenCalledTimes(1);
});
