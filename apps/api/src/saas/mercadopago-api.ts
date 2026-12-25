import { BadGatewayException, ServiceUnavailableException } from '@nestjs/common';
import * as crypto from 'node:crypto';
import { scrubPii } from '@mesa-norte/contracts';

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

export interface MpPayment {
  id: number | string;
  status: string;
  external_reference?: string;
  currency_id: string;
  transaction_amount: number | string;
  transaction_amount_refunded?: number | string;
  collector_id?: number | string;
  collector?: { id?: number | string };
  date_approved?: string | null;
  live_mode?: boolean;
}

export interface MpOAuthToken {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user_id: number | string;
  live_mode?: boolean;
}

/** Mercado Pago recibió la solicitud y la negó; repetirla igual no sirve */
export class MercadoPagoRejected extends BadGatewayException {
  constructor(
    message: string,
    readonly providerStatus: number,
  ) {
    super(message);
  }
}

/** Traduce los rechazos conocidos; el resto conserva un mensaje general */
function rejectionMessage(detail: string): string {
  const minimum = /amount lower than\s*\$?\s*([\d.,]*\d)/i.exec(detail)?.[1];
  if (minimum) return `Mercado Pago no permite cobros menores a $${minimum}.`;
  if (/lower than|minimum amount/i.test(detail)) {
    return 'El importe es menor al mínimo que permite Mercado Pago.';
  }
  if (/real or test users/i.test(detail)) {
    return 'Una cuenta es de prueba y la otra es real. Quien cobra y quien paga deben ser del mismo tipo.';
  }
  if (/cannot be the same|same user/i.test(detail)) {
    return 'No puedes pagarte a ti mismo. Usa el correo de otra cuenta de Mercado Pago.';
  }
  return 'Mercado Pago rechazó los datos. Revisa el correo de la cuenta y el importe.';
}

async function call<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(API + path, {
      ...init,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'Content-Type': 'application/json',
        ...(init.headers as Record<string, string> | undefined),
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ServiceUnavailableException('Mercado Pago no respondió. Intenta de nuevo.');
  }
  if (response.ok) return (await response.json()) as T;
  const failure = (await response.json().catch(() => null)) as { message?: unknown } | null;
  const detail = typeof failure?.message === 'string' ? failure.message.slice(0, 200) : '';
  // La respuesta puede repetir el correo del cliente
  console.warn(
    `[mercadopago] ${init.method ?? 'GET'} ${path.split(/[/?]/)[1]}: ${response.status} ${scrubPii(detail)}`,
  );
  if (response.status === 401 || response.status === 403) {
    throw new MercadoPagoRejected(
      'Mercado Pago rechazó las credenciales de Restia.',
      response.status,
    );
  }
  if (response.status === 400) {
    throw new MercadoPagoRejected(rejectionMessage(detail), 400);
  }
  if (response.status === 404) {
    throw new MercadoPagoRejected('Mercado Pago no encontró lo solicitado.', 404);
  }
  throw new ServiceUnavailableException('Mercado Pago no pudo atender la solicitud. Intenta de nuevo.');
}

const segment = (id: string | number) => encodeURIComponent(String(id));

export const mercadoPagoApi = {
  me: (token: string) =>
    call<{ id: number; site_id: string; nickname?: string; tags?: string[]; test_data?: { test_user?: boolean } }>(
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

  // Cobro de los restaurantes: `token` es siempre el del restaurante
  oauthToken: (body: Record<string, unknown>) =>
    call<MpOAuthToken>('', '/oauth/token', { method: 'POST', body: JSON.stringify(body) }),
  createPreference: (token: string, body: Record<string, unknown>) =>
    call<{ id: string; init_point?: string }>(token, '/checkout/preferences', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getPayment: (token: string, id: string) => call<MpPayment>(token, `/v1/payments/${segment(id)}`),
  findPayments: (token: string, reference: string) =>
    call<{ results?: MpPayment[] }>(
      token,
      `/v1/payments/search?sort=date_created&criteria=desc&external_reference=${segment(reference)}`,
    ),
  /** Sin importe devuelve todo. Repetir la misma clave nunca devuelve dos veces. */
  refundPayment: (token: string, id: string, key: string, amount?: number) =>
    call<{ id: number | string; status?: string }>(token, `/v1/payments/${segment(id)}/refunds`, {
      method: 'POST',
      headers: { 'X-Idempotency-Key': key },
      body: JSON.stringify(amount === undefined ? {} : { amount }),
    }),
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
