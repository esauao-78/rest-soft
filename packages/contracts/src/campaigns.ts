import type { AutomationLimits } from './marketing';
import type { EmailAudience, EmailCampaignStatus, EmailSegment } from './email-campaigns';

export type CampaignChannel = 'whatsapp' | 'instagram' | 'messenger';
export type SocialChannel = Exclude<CampaignChannel, 'whatsapp'>;

export const CAMPAIGN_CHANNEL_LABELS: Record<CampaignChannel, string> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  messenger: 'Messenger',
};

export const CAMPAIGN_LIMITS = {
  name: 80,
  text: 900,
  /** Máximo de Instagram por mensaje, en bytes */
  instagramBytes: 1000,
  campaigns: 200,
  recipients: 2000,
  links: 100,
  /** Con el celular vinculado por QR, WhatsApp puede bloquear el número si manda muchos */
  qrPerDay: 50,
} as const;

/** Una compra cuenta como «después de recibirlo» durante estos días */
export const CAMPAIGN_SALE_DAYS = 7;

export const CAMPAIGN_VARIABLES = ['nombre', 'negocio', 'enlace'] as const;

// ---------- Enlaces ----------

export interface CampaignLink {
  /** Va en la dirección: /l/<code> */
  code: string;
  /** Página propia que abre, por ejemplo /tienda?slug=… */
  path: string;
  visits: number;
}

export type LinkPlace =
  | 'instagram'
  | 'facebook'
  | 'tiktok'
  | 'anuncio'
  | 'google'
  | 'whatsapp'
  | 'impreso'
  | 'otro';

export const LINK_PLACE_LABELS: Record<LinkPlace, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  anuncio: 'Anuncio pagado',
  google: 'Google',
  whatsapp: 'Estados o grupos de WhatsApp',
  impreso: 'Volante o cartel',
  otro: 'Otro lugar',
};

/** Enlace suelto para una publicación, una historia, un anuncio o un cartel */
export interface SharedLink extends CampaignLink {
  id: string;
  organizationId: string;
  branchId: string;
  name: string;
  place: LinkPlace;
  /** También cuentan las cuentas pagadas en caja con este cupón */
  couponCode: string | null;
  createdAt: string;
}

export interface SaveSharedLinkInput {
  name?: string;
  place?: LinkPlace;
  path?: string;
  couponCode?: string | null;
}

export interface PublicCampaignLink {
  business: string;
  path: string;
}

// ---------- Campañas ----------

export type CampaignRecipientStatus = 'pendiente' | 'enviando' | 'enviado' | 'omitido' | 'fallido';

export interface CampaignRecipient {
  /** Cliente del directorio, o contacto de Instagram o Messenger */
  id: string;
  name: string;
  phone: string;
  status: CampaignRecipientStatus;
  detail: string;
  at?: string;
  messageId?: string;
  delivered?: boolean;
  read?: boolean;
}

export interface CampaignStats {
  total: number;
  pending: number;
  sent: number;
  failed: number;
  skipped: number;
  delivered: number;
  read: number;
}

export interface MessageCampaign {
  id: string;
  organizationId: string;
  branchId: string;
  channel: CampaignChannel;
  name: string;
  text: string;
  link: CampaignLink | null;
  /** Dirección de la web con la que se arma el enlace; se fija al enviar */
  webOrigin: string;
  templateName: string;
  templateLanguage: string;
  /** Solo para WhatsApp */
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
  recipients: CampaignRecipient[];
  closedStats?: CampaignStats;
}

export type MessageCampaignSummary = Omit<
  MessageCampaign,
  'recipients' | 'closedStats' | 'webOrigin'
> & { stats: CampaignStats };

export interface SaveMessageCampaignInput {
  channel?: CampaignChannel;
  name?: string;
  text?: string;
  /** Página que abre el enlace; vacío = sin enlace */
  path?: string;
  templateName?: string;
  templateLanguage?: string;
  audience?: Partial<EmailAudience>;
}

/** Cuántos lo recibirían ahora y por qué los demás no */
export interface CampaignReach {
  ready: number;
  /** Recibieron otra promoción hace poco */
  resting: number;
  /** Meta pide plantilla para escribirles */
  needTemplate: number;
  /** Tu equipo los está atendiendo */
  attended: number;
}

export function campaignStats(recipients: readonly CampaignRecipient[]): CampaignStats {
  const count = (test: (r: CampaignRecipient) => boolean | undefined) =>
    recipients.filter(test).length;
  return {
    total: recipients.length,
    pending: count((r) => r.status === 'pendiente' || r.status === 'enviando'),
    sent: count((r) => r.status === 'enviado'),
    failed: count((r) => r.status === 'fallido'),
    skipped: count((r) => r.status === 'omitido'),
    delivered: count((r) => r.delivered),
    read: count((r) => r.read),
  };
}

/** Texto final. Sin nombre se quita el espacio para que «Hola {nombre}!» quede «Hola!» */
export function renderCampaign(
  text: string,
  values: { nombre: string; negocio: string; enlace: string },
): string {
  const first = values.nombre.trim().split(/\s+/)[0] ?? '';
  const body = text
    .replace(/ ?\{nombre\}/g, (all) => (first ? all.replace('{nombre}', () => first) : ''))
    .replace(/\{negocio\}/g, () => values.negocio)
    .trim();
  if (!values.enlace) return body.replace(/ ?\{enlace\}/g, '').trim();
  return body.includes('{enlace}')
    ? body.replace(/\{enlace\}/g, () => values.enlace)
    : `${body}\n\n${values.enlace}`;
}

// ---------- Instagram y Messenger ----------

export interface SocialConnection {
  organizationId: string;
  branchId: string;
  pageId: string;
  pageName: string;
  instagramId: string;
  instagramName: string;
  connectedAt: string;
  /** Último mensaje recibido; vacío = Meta todavía no manda ninguno */
  lastInboundAt: string;
}

export interface SocialContact {
  id: string;
  channel: SocialChannel;
  /** Identificador que da Meta para esta página */
  userId: string;
  name: string;
  lastText: string;
  lastInboundAt: string;
  optedOut: boolean;
  lastPromoAt?: string;
}

export interface SocialState {
  connection: Omit<SocialConnection, 'organizationId' | 'branchId'> | null;
  callbackUrl: string | null;
  verifyToken: string;
}

export interface SaveSocialInput {
  /** Vacíos = conservar los guardados */
  pageToken?: string;
  appSecret?: string;
}

// ---------- Pantalla y reporte ----------

export interface CampaignsState {
  today: string;
  time: string;
  business: string;
  isOwner: boolean;
  limits: Pick<AutomationLimits, 'fromHour' | 'toHour' | 'restDays'>;
  whatsapp: { connected: boolean; included: boolean; usesMeta: boolean };
  connections: { instagram: boolean; messenger: boolean };
  /** Clientes que aceptan WhatsApp, por grupo */
  reach: Record<EmailSegment, number>;
  /** Personas a las que hoy se les puede escribir */
  socialReach: Record<SocialChannel, number>;
  tags: Array<{ tag: string; count: number }>;
  pages: Array<{ title: string; path: string }>;
  coupons: Array<{ code: string; label: string }>;
  campaigns: MessageCampaignSummary[];
  links: SharedLink[];
}

export const REPORT_DAYS = [7, 30, 90] as const;
export type ReportDays = (typeof REPORT_DAYS)[number];

export interface CampaignSales {
  orders: number;
  cents: number;
}

export interface CampaignReportRow {
  id: string;
  kind: CampaignChannel | 'correo' | 'enlace';
  name: string;
  /** Envío de la campaña o creación del enlace */
  at: string;
  /** null en los enlaces sueltos, que no se envían a nadie */
  sent: number | null;
  /** Desde que se creó; null si no lleva enlace */
  visits: number | null;
  reservations: number;
  /** Compraron desde el enlace, llegaron con su reserva o usaron el cupón */
  direct: CampaignSales;
  /** Compraron en los días siguientes a recibirlo, sin usar el enlace */
  after: CampaignSales;
}

export interface CampaignReport {
  days: ReportDays;
  rows: CampaignReportRow[];
  direct: CampaignSales;
  after: CampaignSales;
  /** Todo lo que vendió la sucursal en el periodo */
  branchCents: number;
}
