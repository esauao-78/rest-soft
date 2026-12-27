import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { OwnerAssistantState } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { OwnerAssistant } from './OwnerAssistant';

const base: OwnerAssistantState = {
  phone: '',
  verifiedAt: null,
  dailyEnabled: true,
  hour: 8,
  alerts: 'todas',
  templateName: '',
  templateLanguage: 'es_MX',
  pending: null,
  needsTemplate: true,
};
const run = async (action: () => Promise<unknown>) => {
  await action();
  return true;
};
const show = (state: Partial<OwnerAssistantState> = {}, extra: object = {}) =>
  render(
    <OwnerAssistant
      branchId="b1"
      state={{ ...base, ...state }}
      connected
      botOn
      aiStopped={false}
      usesMeta
      busy={false}
      run={run}
      {...extra}
    />,
  );

afterEach(() => vi.restoreAllMocks());

it('sin WhatsApp conectado no se puede registrar el número', () => {
  show({}, { connected: false });
  expect(
    (screen.getByRole('button', { name: 'Registrar mi número' }) as HTMLButtonElement).disabled,
  ).toBe(true);
});

it('enseña el código y el enlace para enviarlo', () => {
  show({
    pending: {
      code: 'RESTIA 12345678',
      expiresAt: new Date().toISOString(),
      link: 'https://wa.me/526691000000?text=RESTIA%2012345678',
    },
  });
  expect(screen.getByDisplayValue('RESTIA 12345678')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Abrir WhatsApp' }).getAttribute('href')).toContain('wa.me');
});

it('guarda la hora y los avisos elegidos', async () => {
  const save = vi.spyOn(apiClient, 'updateOwnerAssistant').mockResolvedValue(base);
  show({ phone: '+526699998877' }, { usesMeta: false });
  expect(screen.queryByText(/Plantilla de Meta/)).toBeNull();
  fireEvent.change(screen.getByLabelText(/Hora del resumen/), { target: { value: '10' } });
  fireEvent.change(screen.getByLabelText(/Avisarme de clientes/), { target: { value: 'quejas' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('b1', expect.objectContaining({ hour: 10, alerts: 'quejas' })),
  );
});
