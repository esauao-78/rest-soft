import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { InvoiceFileFormat, InvoiceMode } from '@mesa-norte/contracts';

const HOSTS: Record<InvoiceMode, string> = {
  test: 'https://apisandbox.facturama.mx',
  live: 'https://api.facturama.mx',
};
/** Timbrar pasa por el proveedor y el SAT: tarda más que una consulta */
const TIMEOUT_MS = 25_000;

export interface FacturamaAccount {
  mode: InvoiceMode;
  user: string;
  password: string;
}

interface Stamp {
  Uuid?: string;
}
export interface FacturamaInvoice {
  Id?: string;
  Folio?: string | number;
  Status?: string;
  /** La versión 4 lo entrega suelto; las consultas, dentro del complemento */
  TaxStamp?: Stamp;
  Complement?: { TaxStamp?: Stamp };
}
export interface FacturamaCancellation {
  Status?: string;
  Message?: string;
  ExpirationDate?: string;
}
interface FacturamaFile {
  Content?: string;
}

/** El proveedor revisó la solicitud y la negó: no se timbró nada y repetirla igual no sirve */
export class FacturamaRejected extends BadRequestException {}

/** Las credenciales de Restia fallan: tampoco se timbró nada */
export class FacturamaDenied extends ServiceUnavailableException {}

function rejection(body: unknown): string {
  const { Message, ModelState } = (body ?? {}) as {
    Message?: unknown;
    ModelState?: Record<string, unknown>;
  };
  const details = Object.values(ModelState ?? {})
    .flat()
    .filter((v): v is string => typeof v === 'string');
  const text = (details.length ? details.join(' ') : typeof Message === 'string' ? Message : '')
    .replace(/<[^>]*>|\s+/g, ' ')
    .trim();
  return text ? `El SAT no aceptó los datos: ${text.slice(0, 400)}` : 'El SAT no aceptó los datos.';
}

async function call<T>(
  account: FacturamaAccount,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  let response: Response;
  let payload: unknown;
  try {
    response = await fetch(HOSTS[account.mode] + path, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${account.user}:${account.password}`).toString('base64')}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text();
    payload = text ? JSON.parse(text) : null;
  } catch {
    throw new ServiceUnavailableException('El servicio de facturación no respondió.');
  }
  if (response.ok) return payload as T;
  // Sin el detalle: puede repetir datos fiscales del cliente
  console.warn(`[facturama] ${method} ${path.split(/[/?]/).slice(1, 3).join('/')}: ${response.status}`);
  if (response.status === 401 || response.status === 403) {
    throw new FacturamaDenied('La cuenta de facturación de Restia no está disponible. Avisa a soporte.');
  }
  if ([400, 404, 409, 422].includes(response.status)) {
    throw new FacturamaRejected(rejection(payload));
  }
  throw new ServiceUnavailableException('El servicio de facturación no pudo atender la solicitud.');
}

const query = (params: Record<string, string>) => new URLSearchParams(params).toString();

export const uuidOf = (invoice: FacturamaInvoice | null): string =>
  invoice?.TaxStamp?.Uuid ?? invoice?.Complement?.TaxStamp?.Uuid ?? '';

export const facturamaApi = {
  certificates: (account: FacturamaAccount) => call<unknown>(account, 'GET', '/api-lite/csds'),
  saveCertificate: (
    account: FacturamaAccount,
    rfc: string,
    files: { certificate: string; privateKey: string; password: string },
    replace: boolean,
  ) =>
    call<unknown>(
      account,
      replace ? 'PUT' : 'POST',
      replace ? `/api-lite/csds/${encodeURIComponent(rfc)}` : '/api-lite/csds',
      {
        Rfc: rfc,
        Certificate: files.certificate,
        PrivateKey: files.privateKey,
        PrivateKeyPassword: files.password,
      },
    ),
  create: (account: FacturamaAccount, document: unknown) =>
    call<FacturamaInvoice>(account, 'POST', '/api-lite/4/cfdis', document),
  find: (account: FacturamaAccount, folio: string, rfcIssuer: string) =>
    call<FacturamaInvoice[] | null>(
      account,
      'GET',
      `/cfdi?${query({ type: 'issuedLite', page: '0', status: 'all', folio, rfcIssuer })}`,
    ),
  get: (account: FacturamaAccount, id: string) =>
    call<FacturamaInvoice>(account, 'GET', `/api-lite/cfdis/${encodeURIComponent(id)}`),
  cancel: (account: FacturamaAccount, id: string, motive: string, uuidReplacement?: string) =>
    call<FacturamaCancellation>(
      account,
      'DELETE',
      `/api-lite/cfdis/${encodeURIComponent(id)}?${query({ motive, ...(uuidReplacement ? { uuidReplacement } : {}) })}`,
    ),
  file: (account: FacturamaAccount, id: string, format: InvoiceFileFormat) =>
    call<FacturamaFile>(account, 'GET', `/cfdi/${format}/issuedLite/${encodeURIComponent(id)}`),
  email: (account: FacturamaAccount, id: string, email: string) =>
    call<unknown>(
      account,
      'POST',
      `/Cfdi?${query({ CfdiType: 'issuedLite', CfdiId: id, Email: email })}`,
    ),
};
