export const mailjetSecretName = (organizationId: string) => `org:${organizationId}:mailjet`;
/** Firma los enlaces de baja. Sobrevive a cambiar de cuenta para que los correos viejos sigan sirviendo */
export const emailLinkSecretName = (organizationId: string) => `org:${organizationId}:email-links`;

export interface MailjetKeys {
  key: string;
  secret: string;
}

export interface MailjetMessage {
  From: { Email: string; Name: string };
  To: Array<{ Email: string; Name: string }>;
  ReplyTo?: { Email: string };
  Subject: string;
  TextPart: string;
  HTMLPart: string;
  CustomID: string;
  Headers?: Record<string, string>;
}

export interface MailjetReply {
  /** null = no hubo respuesta */
  status: number | null;
  data: Record<string, any>;
}

const API = 'https://api.mailjet.com';

/** Nunca lanza: quien llama decide qué hacer con cada respuesta */
export async function mailjet(
  { key, secret }: MailjetKeys,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: object,
  timeoutMs = 15_000,
): Promise<MailjetReply> {
  try {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    let data: Record<string, any> = {};
    try {
      data = (text ? JSON.parse(text) : {}) ?? {};
    } catch {
      // Una respuesta que no es JSON se trata solo por su código
    }
    return { status: response.status, data };
  } catch {
    return { status: null, data: {} };
  }
}

export type SendOutcome =
  | { kind: 'enviado' }
  | { kind: 'rechazado'; detail: string }
  /** No hubo respuesta clara: repetirlo podría duplicarlo */
  | { kind: 'dudoso' };

export type BatchResult =
  | { ok: true; outcomes: SendOutcome[] }
  /** Mailjet no tomó ninguno: se pueden volver a mandar */
  | { ok: false; wait: boolean; detail: string };

const REJECTIONS: Record<string, string> = {
  'mj-0013': 'La dirección de correo no es válida.',
  'send-0008': 'Mailjet no reconoce tu correo remitente. Verifícalo en tu cuenta de Mailjet.',
};

/** Manda hasta 50 mensajes, cada uno a una sola persona para que no se vean entre sí */
export async function sendMailjet(
  keys: MailjetKeys,
  messages: MailjetMessage[],
): Promise<BatchResult> {
  const { status, data } = await mailjet(keys, 'POST', '/v3.1/send', { Messages: messages }, 60_000);
  const results: unknown = data.Messages;
  if (Array.isArray(results) && results.length === messages.length) {
    return {
      ok: true,
      outcomes: results.map((r: Record<string, any>): SendOutcome => {
        if (r?.Status === 'success') return { kind: 'enviado' };
        const error = r?.Errors?.[0] ?? {};
        return {
          kind: 'rechazado',
          detail:
            REJECTIONS[String(error.ErrorCode ?? '')] ??
            `Mailjet no lo aceptó: ${String(error.ErrorMessage ?? 'sin motivo').slice(0, 160)}`,
        };
      }),
    };
  }
  if (status === 429) {
    return { ok: false, wait: true, detail: 'Mailjet pidió esperar. Seguimos en unos minutos.' };
  }
  if (status === 401) {
    return { ok: false, wait: false, detail: 'Mailjet rechazó tus claves. Revísalas en Conexión.' };
  }
  if (status !== null && status >= 400 && status < 500) {
    const reason = String(data.ErrorMessage ?? '').slice(0, 160);
    return {
      ok: false,
      wait: false,
      detail: `Mailjet no aceptó el envío (${status}). Revisa el límite y el estado de tu cuenta.${reason ? ` Dijo: ${reason}` : ''}`,
    };
  }
  return { ok: true, outcomes: messages.map(() => ({ kind: 'dudoso' })) };
}
