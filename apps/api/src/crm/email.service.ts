import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  EMAIL_LIMITS as LIMITS,
  EMAIL_VARIABLES,
  EMPTY_EMAIL,
  isEmailAddress,
  isWebUrl,
  renderEmail,
  type CustomerRecord,
  type EmailConnection,
  type EmailContent,
  type EmailSender,
  type PublicEmailOptOut,
  type SaveEmailConnectionInput,
} from '@mesa-norte/contracts';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { decryptValue, encryptValue } from '../common/data-cipher';
import { TenantStoreService } from '../store/tenant-store.service';
import { CrmService } from './crm.service';
import {
  emailLinkSecretName,
  mailjet,
  mailjetSecretName,
  sendMailjet,
  type BatchResult,
  type MailjetKeys,
  type MailjetMessage,
} from './mailjet';

const TRACKED = ['open', 'click', 'bounce', 'spam', 'blocked', 'unsub'];

export interface Actor {
  userId: string;
  fullName: string;
}

export interface Origins {
  api: string | null;
  web: string;
}

export interface EmailTarget {
  /** Vacío en los correos de prueba */
  customerId: string;
  name: string;
  email: string;
  customId: string;
}

const line = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '';

const same = (a: string, b: string): boolean => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
};

const hidden = (email: string): string => email.replace(/^(.)[^@]*/, '$1•••');

/** Cuenta de Mailjet del restaurante, armado de cada correo y bajas */
@Injectable()
export class EmailService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(CrmService) private readonly crm: CrmService,
  ) {}

  // ---------- Conexión ----------

  connection(organizationId: string): EmailConnection | null {
    return this.store.getRawDatabase().emailConnectionByOrg?.[organizationId] ?? null;
  }

  private secrets(): Record<string, string> {
    return (this.store.getRawDatabase().encryptedProviderSecrets ??= {});
  }

  private keys(organizationId: string): (MailjetKeys & { hook: string }) | null {
    const stored = this.secrets()[mailjetSecretName(organizationId)];
    const plain = stored ? decryptValue('providers', stored) : null;
    return plain ? JSON.parse(plain) : null;
  }

  private readKeys(organizationId: string, input: SaveEmailConnectionInput): MailjetKeys {
    const [key, secret] = [line(input.apiKey, 200), line(input.apiSecret, 200)];
    if (!key && !secret) {
      const saved = this.keys(organizationId);
      if (saved) return saved;
      throw new BadRequestException('Escribe tu API Key y tu Secret Key de Mailjet.');
    }
    if (![key, secret].every((k) => /^[\x21-\x7e]{16,200}$/.test(k)) || key.includes(':')) {
      throw new BadRequestException('Copia completas las dos claves: API Key y Secret Key.');
    }
    return { key, secret };
  }

  /** Remitentes ya verificados en Mailjet. `*@dominio` significa cualquiera de ese dominio */
  private async activeSenders(keys: MailjetKeys): Promise<EmailSender[]> {
    const { status, data } = await mailjet(keys, 'GET', '/v3/REST/sender?Limit=200');
    if (status === 401 || status === 403) {
      throw new BadRequestException('Mailjet no reconoce esas claves. Cópialas de nuevo.');
    }
    if (status !== 200) {
      throw new ServiceUnavailableException('Mailjet no respondió. Intenta de nuevo en un momento.');
    }
    return (Array.isArray(data.Data) ? data.Data : [])
      .filter((s: Record<string, unknown>) => s.Status === 'Active')
      .map((s: Record<string, unknown>) => ({
        email: String(s.Email ?? '').toLowerCase(),
        name: String(s.Name ?? ''),
      }));
  }

  async senders(
    organizationId: string,
    input: SaveEmailConnectionInput,
  ): Promise<{ senders: EmailSender[] }> {
    return { senders: await this.activeSenders(this.readKeys(organizationId, input)) };
  }

  async connect(
    organizationId: string,
    input: SaveEmailConnectionInput,
    origins: Origins,
    actor: Actor,
  ): Promise<void> {
    const keys = this.readKeys(organizationId, input);
    const fromEmail = line(input.fromEmail, 254).toLowerCase();
    const fromName = line(input.fromName, 60);
    const replyTo = line(input.replyTo, 254).toLowerCase();
    const address = line(input.address, LIMITS.address);
    if (!isEmailAddress(fromEmail)) throw new BadRequestException('Elige el correo que envía.');
    if (fromName.length < 2) throw new BadRequestException('Escribe el nombre que verán tus clientes.');
    if (replyTo && !isEmailAddress(replyTo)) {
      throw new BadRequestException('Revisa el correo para recibir respuestas.');
    }
    if (address.length < 8) {
      throw new BadRequestException('Escribe la dirección del negocio. Aparece al pie de cada correo.');
    }
    const senders = await this.activeSenders(keys);
    const domain = `*${fromEmail.slice(fromEmail.indexOf('@'))}`;
    if (!senders.some((s) => s.email === fromEmail || s.email === domain)) {
      throw new BadRequestException(
        `${fromEmail} todavía no está verificado en Mailjet. Verifícalo ahí y vuelve a intentar.`,
      );
    }
    const hook = this.keys(organizationId)?.hook ?? randomBytes(24).toString('base64url');
    const tracking = await this.trackEvents(keys, organizationId, hook, origins.api);
    this.secrets()[mailjetSecretName(organizationId)] = encryptValue(
      'providers',
      JSON.stringify({ key: keys.key, secret: keys.secret, hook }),
    );
    (this.store.getRawDatabase().emailConnectionByOrg ??= {})[organizationId] = {
      organizationId,
      maskedKey: `****${keys.key.slice(-4)}`,
      fromEmail,
      fromName,
      replyTo,
      address,
      ...tracking,
      apiOrigin: origins.api ?? '',
      webOrigin: origins.web,
      connectedAt: new Date().toISOString(),
    };
    this.audit(organizationId, actor, 'email.connected', `Conectó Mailjet con ${fromEmail}`);
  }

  /** Pide a Mailjet avisar de aperturas y rebotes, sin tocar lo que otro sistema ya tenga puesto */
  private async trackEvents(
    keys: MailjetKeys,
    organizationId: string,
    hook: string,
    api: string | null,
  ): Promise<{ tracking: boolean; trackingDetail: string }> {
    if (!api?.startsWith('https://')) {
      return {
        tracking: false,
        trackingDetail: 'Las aperturas y los rebotes solo se registran con Restia publicado en internet.',
      };
    }
    const mine = `${api}/api/v1/public/email-events/${encodeURIComponent(organizationId)}/`;
    const { status, data } = await mailjet(keys, 'GET', '/v3/REST/eventcallbackurl?Limit=100');
    if (status !== 200) {
      return { tracking: false, trackingDetail: 'Mailjet no permitió activar los avisos. Vuelve a guardar la conexión.' };
    }
    const current: Array<Record<string, any>> = Array.isArray(data.Data) ? data.Data : [];
    const taken: string[] = [];
    let failed = false;
    for (const EventType of TRACKED) {
      const known = current.find((c) => c.EventType === EventType && !c.IsBackup);
      if (known?.Url === mine + hook) continue;
      if (known?.Url && !String(known.Url).startsWith(mine)) {
        taken.push(EventType);
        continue;
      }
      const body = { Url: mine + hook, Version: '2' };
      const reply = known
        ? await mailjet(keys, 'PUT', `/v3/REST/eventcallbackurl/${Number(known.ID)}`, body)
        : await mailjet(keys, 'POST', '/v3/REST/eventcallbackurl', { EventType, ...body });
      if (reply.status === null || reply.status >= 300) failed = true;
    }
    if (taken.length > 0) {
      return {
        tracking: false,
        trackingDetail:
          'Tu cuenta de Mailjet ya manda sus avisos a otro sistema, así que Restia no mostrará todas las aperturas y rebotes. No se cambió nada allá.',
      };
    }
    return failed
      ? { tracking: false, trackingDetail: 'Mailjet no activó todos los avisos. Vuelve a guardar la conexión.' }
      : { tracking: true, trackingDetail: '' };
  }

  async disconnect(organizationId: string, actor: Actor): Promise<void> {
    const connection = this.connection(organizationId);
    const keys = this.keys(organizationId);
    if (connection && keys && connection.apiOrigin) {
      const mine = `${connection.apiOrigin}/api/v1/public/email-events/${encodeURIComponent(organizationId)}/`;
      const { data } = await mailjet(keys, 'GET', '/v3/REST/eventcallbackurl?Limit=100');
      for (const c of Array.isArray(data.Data) ? data.Data : []) {
        if (String(c.Url).startsWith(mine)) {
          await mailjet(keys, 'DELETE', `/v3/REST/eventcallbackurl/${Number(c.ID)}`);
        }
      }
    }
    delete this.secrets()[mailjetSecretName(organizationId)];
    delete this.store.getRawDatabase().emailConnectionByOrg?.[organizationId];
    this.audit(organizationId, actor, 'email.disconnected', 'Desconectó Mailjet');
  }

  private audit(organizationId: string, actor: Actor, action: string, reason: string): void {
    this.store.persistAndAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action,
      targetType: 'email_connection',
      targetId: organizationId,
      reason,
    });
  }

  validHook(organizationId: string, hook: string): boolean {
    const saved = this.keys(organizationId)?.hook;
    return saved !== undefined && same(saved, hook);
  }

  // ---------- Contenido ----------

  /** Revisa lo escrito. Un borrador puede quedar incompleto; lo que se envía, no */
  readContent(
    branchId: string,
    before: EmailContent | null,
    input: Partial<EmailContent>,
    complete: boolean,
  ): EmailContent {
    const next = { ...(before ?? EMPTY_EMAIL) };
    for (const key of ['subject', 'preheader', 'title', 'buttonText', 'buttonUrl'] as const) {
      if (input[key] !== undefined) next[key] = line(input[key], LIMITS[key]);
    }
    if (input.body !== undefined) {
      next.body = String(input.body)
        .replace(/\r\n?/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .slice(0, LIMITS.body);
    }
    if (input.imageId !== undefined) {
      next.imageId = input.imageId || null;
      const photos = this.store.getRawDatabase().storeDesignByBranch?.[branchId]?.images ?? [];
      if (next.imageId && !photos.some((i) => i.id === next.imageId && i.kind === 'foto')) {
        throw new BadRequestException('Esa foto ya no existe. Elige otra.');
      }
    }
    for (const text of [next.subject, next.preheader, next.title, next.body]) {
      const unknown = [...text.matchAll(/\{([^{}]*)\}/g)].find(
        ([, name]) => !(EMAIL_VARIABLES as readonly string[]).includes(name!),
      );
      if (unknown) {
        throw new BadRequestException(`El correo no puede usar ${unknown[0]}. Usa {nombre} o {negocio}.`);
      }
    }
    if (next.buttonUrl && !isWebUrl(next.buttonUrl)) {
      throw new BadRequestException('El enlace del botón debe empezar con https://');
    }
    if (complete) this.assertComplete(next);
    return next;
  }

  assertComplete(content: EmailContent): void {
    if (content.subject.length < 3) throw new BadRequestException('Escribe el asunto del correo.');
    if (content.body.length < 3) throw new BadRequestException('Escribe el mensaje del correo.');
    if (Boolean(content.buttonUrl) !== Boolean(content.buttonText)) {
      throw new BadRequestException('Para el botón escribe su texto y su enlace, o deja los dos vacíos.');
    }
  }

  // ---------- Envío ----------

  private message(
    branchId: string,
    connection: EmailConnection,
    content: EmailContent,
    to: EmailTarget,
  ): MailjetMessage {
    const { organizationId, apiOrigin, webOrigin } = connection;
    const design = this.store.getRawDatabase().storefrontByBranch[branchId]?.design ?? null;
    const image = (id: string | null | undefined) =>
      id && apiOrigin ? `${apiOrigin}/api/v1/public/store-image/${encodeURIComponent(id)}` : null;
    const token = this.optOutToken(organizationId, to.customerId, to.customId);
    const { subject, html, text } = renderEmail(content, {
      business: this.store.findOrganizationById(organizationId)?.name ?? connection.fromName,
      name: to.name,
      address: connection.address,
      design,
      logoUrl: image(design?.logoId),
      imageUrl: image(content.imageId),
      unsubscribeUrl: `${webOrigin}/baja/${token}`,
    });
    return {
      From: { Email: connection.fromEmail, Name: connection.fromName },
      To: [{ Email: to.email, Name: to.name }],
      ...(connection.replyTo ? { ReplyTo: { Email: connection.replyTo } } : {}),
      Subject: subject,
      TextPart: text,
      HTMLPart: html,
      CustomID: to.customId,
      ...(apiOrigin
        ? {
            Headers: {
              'List-Unsubscribe': `<${apiOrigin}/api/v1/public/email-baja/${token}>`,
              'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            },
          }
        : {}),
    };
  }

  async send(
    organizationId: string,
    branchId: string,
    content: EmailContent,
    targets: EmailTarget[],
  ): Promise<BatchResult> {
    const connection = this.connection(organizationId);
    const keys = this.keys(organizationId);
    if (!connection || !keys) {
      return { ok: false, wait: false, detail: 'Mailjet no está conectado.' };
    }
    return sendMailjet(
      keys,
      targets.map((to) => this.message(branchId, connection, content, to)),
    );
  }

  /** Los enlaces de los correos salen de la dirección desde la que se trabaja */
  refreshOrigins(organizationId: string, origins: Origins): void {
    const connection = this.connection(organizationId);
    if (!connection) throw new ConflictException('Primero conecta tu cuenta de Mailjet.');
    connection.webOrigin = origins.web;
    if (origins.api) connection.apiOrigin = origins.api;
  }

  // ---------- Bajas ----------

  private linkKey(organizationId: string): string {
    const name = emailLinkSecretName(organizationId);
    const stored = this.secrets()[name];
    if (stored) {
      const plain = decryptValue('providers', stored);
      if (!plain) throw new ServiceUnavailableException('No se pudo preparar el enlace de baja.');
      return plain;
    }
    const created = randomBytes(32).toString('base64url');
    this.secrets()[name] = encryptValue('providers', created);
    return created;
  }

  private sign(organizationId: string, payload: string): string {
    return createHmac('sha256', this.linkKey(organizationId)).update(payload).digest('base64url');
  }

  private optOutToken(organizationId: string, customerId: string, ref: string): string {
    const payload = Buffer.from(JSON.stringify([organizationId, customerId, ref])).toString('base64url');
    return `${payload}.${this.sign(organizationId, payload)}`;
  }

  private readToken(token: string): { organizationId: string; customerId: string; ref: string } {
    const [payload = '', signature = ''] = token.split('.');
    try {
      const [organizationId, customerId, ref] = JSON.parse(
        Buffer.from(payload, 'base64url').toString('utf8'),
      ) as string[];
      if (
        organizationId &&
        this.secrets()[emailLinkSecretName(organizationId)] &&
        same(this.sign(organizationId, payload), signature)
      ) {
        return { organizationId, customerId: customerId ?? '', ref: ref ?? '' };
      }
    } catch {
      // Se informa abajo
    }
    throw new NotFoundException('Este enlace no es válido. Ábrelo desde el correo que recibiste.');
  }

  private customer(organizationId: string, id: string): CustomerRecord | undefined {
    return (this.store.getRawDatabase().customersByOrg[organizationId] ?? []).find((c) => c.id === id);
  }

  optOutInfo(token: string): PublicEmailOptOut {
    const { organizationId, customerId } = this.readToken(token);
    const customer = this.customer(organizationId, customerId);
    return {
      business: this.store.findOrganizationById(organizationId)?.name ?? 'el restaurante',
      email: customer ? hidden(customer.email) : '',
      done: customer !== undefined && !customer.consentRecords?.email?.granted,
    };
  }

  /** Devuelve a qué correo corresponde la baja, para contarla en su campaña */
  optOut(token: string): { organizationId: string; customerId: string; ref: string } {
    const read = this.readToken(token);
    this.revoke(read.organizationId, read.customerId);
    return read;
  }

  revoke(organizationId: string, customerId: string): void {
    const customer = this.customer(organizationId, customerId);
    if (!customer?.consentRecords?.email?.granted) return;
    this.crm.upsertCustomer(
      organizationId,
      { id: customer.id, name: customer.name, consentEmail: false },
      { userId: 'correo', fullName: customer.name },
      'correo',
    );
  }

  /** La dirección no existe: no se le vuelve a escribir hasta que la corrijan */
  markBounced(organizationId: string, customerId: string, email: string): void {
    const customer = this.customer(organizationId, customerId);
    if (customer && customer.email.toLowerCase() === email.toLowerCase()) {
      customer.bouncedEmail = customer.email;
    }
  }
}
