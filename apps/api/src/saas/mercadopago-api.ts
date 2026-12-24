import { BadGatewayException, ServiceUnavailableException } from '@nestjs/common';
import * as crypto from 'node:crypto';

const API = 'https://api.mercadopago.com';
/** Mercado Pago espera la respuesta de un aviso 22 segundos */
const TIMEOUT_MS = 9_000;

export interface MpPreapproval {
  id: string;
  status: 'pending' | 'authorized' | 'paused' | 'cancelled';
  init_point?: string;
  external_reference?: string | number;
  next_payment_date?: string;
}

export interface MpAuthorizedPayment {
  id: number | string;
  preapproval_id: string;
  status: 'scheduled' | 'processed' | 'recycling' | 'cancelled';
  currency_id: string;
  /** La API la devuelve como número o como texto */
  transaction_amount: number | string;
  debit_date: string;
  retry_attempt?: number;
  payment?: { id?: number | string; status?: string };
}

async function call<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(API + path, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ServiceUnavailableException('Mercado Pago no respondió. Intenta de nuevo.');
  }
  if (response.ok) return (await response.json()) as T;
  // Solo el estado: la respuesta puede repetir el correo del cliente
  console.warn(`[mercadopago] ${init.method ?? 'GET'} ${path.split(/[/?]/)[1]}: ${response.status}`);
  if (response.status === 401 || response.status === 403) {
    throw new BadGatewayException('Mercado Pago rechazó las credenciales de Restia.');
  }
  if (response.status === 400) {
    throw new BadGatewayException(
      'Mercado Pago rechazó los datos. Revisa el correo de la cuenta y el importe del plan.',
    );
  }
  throw new ServiceUnavailableException('Mercado Pago no pudo atender la solicitud. Intenta de nuevo.');
}

const segment = (id: string | number) => encodeURIComponent(String(id));

export const mercadoPagoApi = {
  me: (token: string) =>
    call<{ id: number; site_id: string; tags?: string[]; test_data?: { test_user?: boolean } }>(
      token,
      '/users/me',
    ),
  createSubscription: (token: string, body: Record<string, unknown>) =>
    call<MpPreapproval>(token, '/preapproval', { method: 'POST', body: JSON.stringify(body) }),
  getSubscription: (token: string, id: string) =>
    call<MpPreapproval>(token, `/preapproval/${segment(id)}`),
  updateSubscription: (token: string, id: string, body: Record<string, unknown>) =>
    call<MpPreapproval>(token, `/preapproval/${segment(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  getCharge: (token: string, id: string) =>
    call<MpAuthorizedPayment>(token, `/authorized_payments/${segment(id)}`),
  listCharges: (token: string, preapprovalId: string) =>
    call<{ results?: MpAuthorizedPayment[] }>(
      token,
      `/authorized_payments/search?preapproval_id=${segment(preapprovalId)}`,
    ),
};

/** Misma regla que WebhookSignatureValidator del SDK oficial de Mercado Pago */
export function validMercadoPagoSignature(input: {
  secret: string;
  signature?: string;
  requestId?: string;
  dataId?: string;
}): boolean {
  const parts = new Map(
    (input.signature ?? '').split(',').map((part): [string, string] => {
      const at = part.indexOf('=');
      return [part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).trim()];
    }),
  );
  const ts = parts.get('ts') ?? '';
  const received = parts.get('v1') ?? '';
  const dataId = input.dataId?.trim();
  if (!input.secret || !dataId || !/^\d+$/.test(ts) || !/^[0-9a-f]{64}$/i.test(received)) {
    return false;
  }
  const requestId = input.requestId?.trim();
  // Algunas guías firman el id en minúsculas y el SDK lo usa tal cual: ambas formas son válidas
  return [dataId, dataId.toLowerCase()].some((id) => {
    const manifest = `id:${id};${requestId ? `request-id:${requestId};` : ''}ts:${ts};`;
    const expected = crypto.createHmac('sha256', input.secret).update(manifest).digest();
    return crypto.timingSafeEqual(expected, Buffer.from(received, 'hex'));
  });
}
