import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WhatsAppBotConfig } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import * as signup from '@/lib/meta-signup';
import { Connection } from './Connection';

const offer = { appId: '1', configId: '2', graphVersion: 'v23.0' };
const config = { whatsappProvider: 'whatsapp_cloud_api', phoneNumber: '' } as WhatsAppBotConfig;
const run = async (action: () => Promise<unknown>) => {
  await action();
  return true;
};
const show = (extra: object = {}, cfg: Partial<WhatsAppBotConfig> = {}) =>
  render(
    <Connection
      branchId="b1"
      config={{ ...config, ...cfg }}
      reception={{ callbackUrl: 'https://x.mx', verifyToken: 't' }}
      metaSignup={offer}
      busy={false}
      run={run}
      {...extra}
    />,
  );

beforeEach(() => {
  vi.spyOn(signup, 'loadMetaSdk').mockResolvedValue();
});
afterEach(() => vi.restoreAllMocks());

it('sin aprobación de Meta el botón no aparece', () => {
  show({ metaSignup: null });
  expect(screen.queryByRole('button', { name: 'Conectar con Meta' })).toBeNull();
  expect(screen.getByText('1. Datos de tu app de Meta')).toBeTruthy();
});

it('conecta con lo que devuelve la ventana y enseña el PIN', async () => {
  const result = { code: 'c', wabaId: '5', phoneNumberId: '7', coexistence: false };
  vi.spyOn(signup, 'openMetaSignup').mockResolvedValue(result);
  const connect = vi
    .spyOn(apiClient, 'connectWhatsAppMeta')
    .mockResolvedValue({ phone: '', pin: '012345' });
  show();
  const button = await screen.findByRole('button', { name: 'Conectar con Meta' });
  await waitFor(() => expect(button).toHaveProperty('disabled', false));
  fireEvent.click(button);
  expect(await screen.findByText('012345')).toBeTruthy();
  expect(connect).toHaveBeenCalledWith('b1', result);
});

it('avisa si se cierra la ventana y si un bloqueador la impide', async () => {
  vi.spyOn(signup, 'openMetaSignup').mockResolvedValue(null);
  const { unmount } = show();
  const button = await screen.findByRole('button', { name: 'Conectar con Meta' });
  await waitFor(() => expect(button).toHaveProperty('disabled', false));
  fireEvent.click(button);
  expect(await screen.findByText(/sin terminar la conexión/)).toBeTruthy();
  unmount();
  vi.mocked(signup.loadMetaSdk).mockRejectedValue(new Error('sdk'));
  show();
  expect(await screen.findByText(/bloqueador de anuncios/)).toBeTruthy();
});

it('conectado ofrece desconectar y avisa si el permiso vence', () => {
  show({}, { metaViaRestia: true, metaTokenExpiresAt: new Date(Date.now() + 86_400_000).toISOString() });
  expect(screen.getByText(/El permiso de Meta vence/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Volver a conectar' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Desconectar' })).toBeTruthy();
  expect(screen.queryByText('1. Datos de tu app de Meta')).toBeNull();
});

it('solo acepta mensajes de Facebook', () => {
  const data = JSON.stringify({
    type: 'WA_EMBEDDED_SIGNUP',
    event: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING',
    data: { waba_id: '5' },
  });
  expect(signup.readSignupMessage('https://www.facebook.com', data)).toEqual({
    wabaId: '5',
    coexistence: true,
  });
  expect(signup.readSignupMessage('https://malfacebook.com', data)).toBeNull();
  expect(signup.readSignupMessage('https://www.facebook.com', '{')).toBeNull();
});

it('espera los datos del número cuando llegan después del permiso', async () => {
  let answer: (r: { authResponse: { code: string } }) => void = () => undefined;
  window.FB = { init: vi.fn(), login: (cb) => (answer = cb) };
  const pending = signup.openMetaSignup(offer);
  answer({ authResponse: { code: 'c' } });
  window.dispatchEvent(
    new MessageEvent('message', {
      origin: 'https://www.facebook.com',
      data: JSON.stringify({
        type: 'WA_EMBEDDED_SIGNUP',
        event: 'FINISH',
        data: { waba_id: '5', phone_number_id: '7' },
      }),
    }),
  );
  expect(await pending).toEqual({ code: 'c', wabaId: '5', phoneNumberId: '7', coexistence: false });
  delete window.FB;
});
