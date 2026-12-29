import type { CampaignLink } from './campaigns';
import type { CustomerSegment } from './marketing';
import { storeTheme, type StoreDesign, type StoreImage } from './store-design';

export const EMAIL_LIMITS = {
  name: 80,
  subject: 120,
  preheader: 140,
  title: 100,
  body: 4000,
  buttonText: 30,
  buttonUrl: 500,
  address: 200,
  campaigns: 200,
  recipients: 5000,
} as const;

export const EMAIL_VARIABLES = ['nombre', 'negocio'] as const;

/** Lo que lleva un correo, sin importar si es de una campaña o de un flujo */
export interface EmailContent {
  subject: string;
  /** Texto que se ve junto al asunto en la bandeja de entrada */
  preheader: string;
  title: string;
  body: string;
  imageId: string | null;
  buttonText: string;
  buttonUrl: string;
}

export const EMPTY_EMAIL: EmailContent = {
  subject: '',
  preheader: '',
  title: '',
  body: '',
  imageId: null,
  buttonText: '',
  buttonUrl: '',
};

// ---------- Conexión ----------

export interface EmailSender {
  email: string;
  name: string;
}

export interface EmailConnection {
  organizationId: string;
  maskedKey: string;
  fromEmail: string;
  fromName: string;
  replyTo: string;
  /** Dirección del negocio al pie de cada correo */
  address: string;
  /** Avisos de aperturas, clics y rebotes */
  tracking: boolean;
  trackingDetail: string;
  apiOrigin: string;
  webOrigin: string;
  connectedAt: string;
}

export interface SaveEmailConnectionInput {
  /** Vacías = conservar las guardadas */
  apiKey?: string;
  apiSecret?: string;
  fromEmail?: string;
  fromName?: string;
  replyTo?: string;
  address?: string;
}

// ---------- Campañas ----------

export type EmailSegment = 'todos' | Extract<
  CustomerSegment,
  'nuevos' | 'frecuentes' | 'sin_volver' | 'cumpleanos'
>;

export const EMAIL_SEGMENT_LABELS: Record<EmailSegment, string> = {
  todos: 'Todos los que aceptan correos',
  nuevos: 'Nuevos (30 días)',
  frecuentes: 'Frecuentes (4 o más en 90 días)',
  sin_volver: 'Sin volver (30 días)',
  cumpleanos: 'Cumplen años este mes',
};

export interface EmailAudience {
  segment: EmailSegment;
  /** Además debe tener esta etiqueta; vacío = cualquiera */
  tag: string;
}

export type EmailCampaignStatus = 'borrador' | 'programada' | 'enviando' | 'detenida' | 'enviada';

export const EMAIL_CAMPAIGN_LABELS: Record<EmailCampaignStatus, string> = {
  borrador: 'Borrador',
  programada: 'Programada',
  enviando: 'Enviando',
  detenida: 'Detenida',
  enviada: 'Enviada',
};

export type EmailRecipientStatus = 'pendiente' | 'enviando' | 'enviado' | 'omitido' | 'fallido';

export interface EmailRecipient {
  customerId: string;
  name: string;
  email: string;
  status: EmailRecipientStatus;
  detail: string;
  /** Cuándo se envió */
  at?: string;
  opened?: boolean;
  clicked?: boolean;
  bounced?: boolean;
  unsubscribed?: boolean;
}

export interface EmailStats {
  total: number;
  pending: number;
  sent: number;
  failed: number;
  skipped: number;
  opened: number;
  clicked: number;
  bounced: number;
  unsubscribed: number;
}

export interface EmailCampaign {
  id: string;
  organizationId: string;
  branchId: string;
  name: string;
  content: EmailContent;
  audience: EmailAudience;
  status: EmailCampaignStatus;
  /** Día y hora de la sucursal, YYYY-MM-DDTHH:mm */
  scheduledFor: string | null;
  /** Por qué se detuvo o qué está esperando */
  detail: string;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  recipients: EmailRecipient[];
  /** Mide las visitas y ventas del botón, si abre una página propia */
  link?: CampaignLink | null;
  /** Cifras finales, cuando ya se borró la lista de quién lo recibió */
  closedStats?: EmailStats;
}

export type EmailCampaignSummary = Omit<EmailCampaign, 'recipients' | 'closedStats'> & { stats: EmailStats };

export interface SaveEmailCampaignInput {
  name?: string;
  content?: Partial<EmailContent>;
  audience?: Partial<EmailAudience>;
}

export interface EmailState {
  today: string;
  /** Hora local HH:mm */
  time: string;
  business: string;
  isOwner: boolean;
  connection: Omit<EmailConnection, 'organizationId' | 'apiOrigin' | 'webOrigin'> | null;
  campaigns: EmailCampaignSummary[];
  /** Clientes que hoy recibirían el correo, por grupo */
  reach: Record<EmailSegment, number>;
  tags: Array<{ tag: string; count: number }>;
  photos: StoreImage[];
  design: StoreDesign | null;
  hasStore: boolean;
  /** Páginas publicadas a las que puede llevar el botón */
  pages: Array<{ title: string; path: string }>;
}

export function emailStats(recipients: readonly EmailRecipient[]): EmailStats {
  const count = (test: (r: EmailRecipient) => boolean | undefined) => recipients.filter(test).length;
  return {
    total: recipients.length,
    pending: count((r) => r.status === 'pendiente' || r.status === 'enviando'),
    sent: count((r) => r.status === 'enviado'),
    failed: count((r) => r.status === 'fallido'),
    skipped: count((r) => r.status === 'omitido'),
    opened: count((r) => r.opened),
    clicked: count((r) => r.clicked),
    bounced: count((r) => r.bounced),
    unsubscribed: count((r) => r.unsubscribed),
  };
}

export const isEmailAddress = (value: string): boolean =>
  value.length <= 254 && /^[^\s@<>",;:()[\]\\]+@[^\s@<>",;:()[\]\\]+\.[a-z]{2,}$/i.test(value);

/** Solo enlaces web: un correo no debe llevar otra clase de dirección */
export function isWebUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username;
  } catch {
    return false;
  }
}

// ---------- Aspecto del correo ----------

export interface EmailContext {
  business: string;
  /** Nombre de quien lo recibe */
  name: string;
  address: string;
  design: StoreDesign | null;
  logoUrl: string | null;
  imageUrl: string | null;
  unsubscribeUrl: string;
}

const escapeHtml = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/** Arma el correo. Usa tablas y estilos en línea porque es lo que entienden Outlook y Gmail */
export function renderEmail(content: EmailContent, ctx: EmailContext): RenderedEmail {
  const name = ctx.name.trim().split(/\s+/)[0] ?? '';
  const values: Record<string, string> = { nombre: name, negocio: ctx.business };
  const fill = (text: string) =>
    text.replace(/\{(\w+)\}/g, (all, key: string) => values[key] ?? all).trim();
  const theme = storeTheme(ctx.design);
  const subject = fill(content.subject).replace(/\s+/g, ' ');
  const title = fill(content.title);
  const body = fill(content.body);
  const button =
    content.buttonText && isWebUrl(content.buttonUrl)
      ? { text: content.buttonText, url: content.buttonUrl }
      : null;
  const font = 'font-family:Arial,Helvetica,sans-serif';
  const paragraphs = body
    .split(/\n{2,}/)
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 16px;${font};font-size:16px;line-height:24px;color:#26343B">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`,
    )
    .join('');
  const footer = [ctx.business, ctx.address].filter(Boolean).map(escapeHtml).join('<br>');
  const html = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#F3F5F6">
<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(fill(content.preheader))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F5F6"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#FFFFFF;border-radius:12px;overflow:hidden">
<tr><td align="center" style="background:${theme.primary};padding:20px 24px;${font};font-size:20px;font-weight:bold;color:${theme.onPrimary}">${
    ctx.logoUrl
      ? `<img src="${escapeHtml(ctx.logoUrl)}" alt="${escapeHtml(ctx.business)}" height="56" style="display:block;height:56px;max-width:240px;border:0">`
      : escapeHtml(ctx.business)
  }</td></tr>
${ctx.imageUrl ? `<tr><td><img src="${escapeHtml(ctx.imageUrl)}" alt="" width="600" style="display:block;width:100%;height:auto;border:0"></td></tr>` : ''}
<tr><td style="padding:28px 24px 12px">
${title ? `<h1 style="margin:0 0 16px;${font};font-size:26px;line-height:32px;color:#162A32">${escapeHtml(title)}</h1>` : ''}
${paragraphs}
${
  button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px"><tr><td style="background:${theme.accent};border-radius:8px"><a href="${escapeHtml(button.url)}" target="_blank" rel="noopener" style="display:inline-block;padding:14px 26px;${font};font-size:16px;font-weight:bold;color:${theme.onAccent};text-decoration:none">${escapeHtml(button.text)}</a></td></tr></table>`
    : ''
}
</td></tr>
<tr><td style="padding:18px 24px 24px;border-top:1px solid #E3E8EA;${font};font-size:13px;line-height:20px;color:#48606A">${footer}<br>Recibes este correo porque aceptaste recibir promociones de ${escapeHtml(ctx.business)}. <a href="${escapeHtml(ctx.unsubscribeUrl)}" target="_blank" rel="noopener" style="color:#134B9A">Dejar de recibir correos</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    title,
    body,
    button ? `${button.text}: ${button.url}` : '',
    [ctx.business, ctx.address].filter(Boolean).join('\n'),
    `Dejar de recibir correos: ${ctx.unsubscribeUrl}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  return { subject, html, text };
}

export interface PublicEmailOptOut {
  business: string;
  /** Correo con la mayor parte oculta */
  email: string;
  done: boolean;
}
