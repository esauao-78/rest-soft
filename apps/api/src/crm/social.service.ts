import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import type {
  SaveSocialInput,
  SocialChannel,
  SocialConnection,
  SocialContact,
  SocialState,
} from '@mesa-norte/contracts';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { decryptValue, encryptValue } from '../common/data-cipher';
import { metaGraphUrl } from '../notifications/whatsapp-sender.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { isOptOut, plainText } from './reservation-text';

const TIMEOUT_MS = 10_000;
const DAY = 86_400_000;
/** Quien no ha vuelto a escribir en este tiempo se olvida, salvo que haya pedido la baja */
const FORGET_MS = 30 * DAY;
const FLUSH_MS = 5_000;
/** Meta cuenta 24 horas; el margen evita que el mensaje llegue tarde */
export const SOCIAL_WINDOW_MS = DAY - 5 * 60_000;

const tokenKey = (branchId: string) => `social:${branchId}`;
const appSecretKey = (branchId: string) => `social-app:${branchId}`;
const hookKey = (branchId: string) => `social-hook:${branchId}`;
export const socialSecretNames = (branchId: string) => [
  tokenKey(branchId),
  appSecretKey(branchId),
  hookKey(branchId),
];

interface Actor {
  userId: string;
  fullName: string;
}

export type SocialSend =
  | { ok: true; messageId?: string }
  | { ok: false; unsure: boolean; detail: string };

type Json = Record<string, unknown>;
const obj = (value: unknown): Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {};
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(obj) : []);
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const same = (a: string, b: string) => {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
};

/** Página de Facebook y cuenta de Instagram de cada sucursal */
@Injectable()
export class SocialService {
  private readonly logger = new Logger(SocialService.name);
  private flush?: NodeJS.Timeout;

  constructor(@Inject(TenantStoreService) private readonly store: TenantStoreService) {}

  onModuleDestroy(): void {
    if (!this.flush) return;
    clearTimeout(this.flush);
    this.store.persistAndAudit();
  }

  private secrets(): Record<string, string> {
    return (this.store.getRawDatabase().encryptedProviderSecrets ??= {});
  }

  private secret(name: string): string {
    const stored = this.secrets()[name];
    if (!stored) return '';
    try {
      return decryptValue('providers', stored) ?? '';
    } catch {
      return '';
    }
  }

  connection(organizationId: string, branchId: string): SocialConnection | null {
    const found = this.store.getRawDatabase().socialConnectionByBranch?.[branchId];
    return found?.organizationId === organizationId ? found : null;
  }

  contacts(branchId: string): SocialContact[] {
    return ((this.store.getRawDatabase().socialContactsByBranch ??= {})[branchId] ??= []);
  }

  /** Personas a las que Meta permite escribirles una promoción en este momento */
  reachable(organizationId: string, branchId: string, channel: SocialChannel): SocialContact[] {
    const connection = this.connection(organizationId, branchId);
    if (!connection || (channel === 'instagram' && !connection.instagramId)) return [];
    return this.contacts(branchId).filter((c) => c.channel === channel && this.open(c));
  }

  open(contact: SocialContact): boolean {
    return !contact.optedOut && Date.now() - Date.parse(contact.lastInboundAt) < SOCIAL_WINDOW_MS;
  }

  state(organizationId: string, branchId: string, apiOrigin: string | null): SocialState {
    const connection = this.connection(organizationId, branchId);
    return {
      connection: connection && {
        pageId: connection.pageId,
        pageName: connection.pageName,
        instagramId: connection.instagramId,
        instagramName: connection.instagramName,
        connectedAt: connection.connectedAt,
        lastInboundAt: connection.lastInboundAt,
      },
      callbackUrl: apiOrigin
        ? `${apiOrigin}/api/v1/webhooks/social/${encodeURIComponent(branchId)}`
        : null,
      verifyToken: this.verifyToken(branchId),
    };
  }

  private verifyToken(branchId: string): string {
    const saved = this.secret(hookKey(branchId));
    if (saved) return saved;
    const token = randomBytes(24).toString('hex');
    this.secrets()[hookKey(branchId)] = encryptValue('providers', token);
    this.store.persistAndAudit();
    return token;
  }

  // ---------- Conexión ----------

  async connect(
    organizationId: string,
    branchId: string,
    input: SaveSocialInput,
    actor: Actor,
  ): Promise<void> {
    const token = str(input.pageToken).trim() || this.secret(tokenKey(branchId));
    const appSecret = str(input.appSecret).trim() || this.secret(appSecretKey(branchId));
    if (!token) throw new BadRequestException('Pega el token de tu página de Facebook.');
    if (!/^[a-f0-9]{32}$/i.test(appSecret)) {
      throw new BadRequestException('La clave secreta de la app tiene 32 letras y números.');
    }
    const page = await this.ask(
      `${metaGraphUrl('me')}?fields=id,name,instagram_business_account{id,username}`,
      token,
      'GET',
      'Meta no reconoció el token. Debe ser el de la página de Facebook, no el de tu perfil.',
    );
    const pageId = str(page.id);
    if (!pageId) throw new ConflictException('Meta no dijo de qué página es el token.');
    const db = this.store.getRawDatabase();
    const other = Object.values(db.socialConnectionByBranch ?? {}).find(
      (c) => c.pageId === pageId && c.branchId !== branchId,
    );
    if (other) throw new ConflictException('Esta página ya está conectada en otra sucursal.');
    await this.ask(
      `${metaGraphUrl(`${encodeURIComponent(pageId)}/subscribed_apps`)}?subscribed_fields=messages`,
      token,
      'POST',
      'Meta no activó la entrega de mensajes. Revisa que el token tenga los permisos pages_messaging y pages_manage_metadata.',
    );
    const before = this.connection(organizationId, branchId);
    // Los identificadores de las personas son de cada página
    if (before && before.pageId !== pageId) delete db.socialContactsByBranch?.[branchId];
    const instagram = obj(page.instagram_business_account);
    this.secrets()[tokenKey(branchId)] = encryptValue('providers', token);
    this.secrets()[appSecretKey(branchId)] = encryptValue('providers', appSecret);
    (db.socialConnectionByBranch ??= {})[branchId] = {
      organizationId,
      branchId,
      pageId,
      pageName: str(page.name),
      instagramId: str(instagram.id),
      instagramName: str(instagram.username),
      connectedAt: new Date().toISOString(),
      lastInboundAt: before?.pageId === pageId ? before.lastInboundAt : '',
    };
    this.audit(organizationId, branchId, actor, 'social.connected', `Conectó la página «${str(page.name)}»`);
  }

  async disconnect(organizationId: string, branchId: string, actor: Actor): Promise<void> {
    const connection = this.connection(organizationId, branchId);
    if (!connection) return;
    const token = this.secret(tokenKey(branchId));
    const db = this.store.getRawDatabase();
    delete db.socialConnectionByBranch?.[branchId];
    delete db.socialContactsByBranch?.[branchId];
    for (const name of [tokenKey(branchId), appSecretKey(branchId)]) delete this.secrets()[name];
    this.audit(organizationId, branchId, actor, 'social.disconnected', `Desconectó la página «${connection.pageName}»`);
    // Aunque Meta no responda, Restia ya no guarda nada de la cuenta
    await this.ask(
      metaGraphUrl(`${encodeURIComponent(connection.pageId)}/subscribed_apps`),
      token,
      'DELETE',
      '',
    ).catch(() => undefined);
  }

  private audit(organizationId: string, branchId: string, actor: Actor, action: string, reason: string) {
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action,
      targetType: 'social_connection',
      targetId: branchId,
      reason,
    });
  }

  private async ask(url: string, token: string, method: string, problem: string): Promise<Json> {
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new ConflictException('Meta no respondió. Intenta de nuevo en un momento.');
    }
    const data = obj(await res.json().catch(() => null));
    if (res.ok) return data;
    const code = Number(obj(data.error).code);
    this.logger.warn(`Meta rechazó una petición (${res.status}, código ${code || 'sin código'})`);
    throw new ConflictException(`${problem}${code ? ` (código ${code} de Meta)` : ''}`);
  }

  // ---------- Avisos de Meta ----------

  verify(branchId: string, mode: string, token: string, challenge: string): string {
    const saved = this.secret(hookKey(branchId));
    if (!saved || !token || !same(saved, token)) throw new ForbiddenException('Aviso no autorizado.');
    if (mode !== 'subscribe' || !/^[\w.-]{1,200}$/.test(challenge)) {
      throw new BadRequestException('Verificación no válida.');
    }
    return challenge;
  }

  receive(branchId: string, rawBody: Buffer | undefined, signature: string, body: unknown): void {
    const appSecret = this.secret(appSecretKey(branchId));
    if (!appSecret || !rawBody) throw new ForbiddenException('Aviso no autorizado.');
    const expected = `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
    if (!same(expected, signature)) throw new ForbiddenException('Aviso no autorizado.');
    const connection = this.store.getRawDatabase().socialConnectionByBranch?.[branchId];
    if (!connection) return;
    const payload = obj(body);
    const channel: SocialChannel | null =
      payload.object === 'page' ? 'messenger' : payload.object === 'instagram' ? 'instagram' : null;
    if (!channel) return;
    const account = channel === 'instagram' ? connection.instagramId : connection.pageId;
    for (const entry of list(payload.entry)) {
      if (!account || str(entry.id) !== account) continue;
      for (const event of list(entry.messaging)) {
        const message = obj(event.message);
        const userId = str(obj(event.sender).id);
        if (!str(message.mid) || message.is_echo === true || !userId || userId === account) continue;
        this.inbound(connection, channel, userId, str(message.text), Number(event.timestamp));
      }
    }
  }

  private inbound(
    connection: SocialConnection,
    channel: SocialChannel,
    userId: string,
    text: string,
    sentAt: number,
  ): void {
    const now = Date.now();
    const at = new Date(Number.isFinite(sentAt) && sentAt > 0 ? Math.min(sentAt, now) : now).toISOString();
    const db = this.store.getRawDatabase();
    const contacts = this.contacts(connection.branchId).filter(
      (c) => c.optedOut || now - Date.parse(c.lastInboundAt) < FORGET_MS,
    );
    db.socialContactsByBranch![connection.branchId] = contacts;
    let contact = contacts.find((c) => c.channel === channel && c.userId === userId);
    // Meta repite avisos y a veces llegan en desorden
    if (contact && contact.lastInboundAt >= at) return;
    if (!contact) {
      contact = {
        id: `${channel}:${userId}`,
        channel,
        userId,
        name: '',
        lastText: '',
        lastInboundAt: at,
        optedOut: false,
      };
      contacts.push(contact);
      void this.readName(connection, contact);
    }
    contact.lastInboundAt = at;
    contact.lastText = text.slice(0, 200);
    if (at > connection.lastInboundAt) connection.lastInboundAt = at;
    if (isOptOut(text) && !contact.optedOut) {
      contact.optedOut = true;
      void this.send(connection, contact, 'Listo, ya no recibirás promociones. Si cambias de opinión, escribe ALTA.');
    } else if (contact.optedOut && plainText(text) === 'alta') {
      contact.optedOut = false;
      void this.send(connection, contact, 'Listo, volverás a recibir nuestras promociones.');
    }
    this.saveSoon();
  }

  /** Llegan muchos avisos seguidos: se guardan juntos */
  private saveSoon(): void {
    if (this.flush) return;
    this.flush = setTimeout(() => {
      this.flush = undefined;
      this.store.persistAndAudit();
    }, FLUSH_MS);
    this.flush.unref();
  }

  private async readName(connection: SocialConnection, contact: SocialContact): Promise<void> {
    try {
      const profile = await this.ask(
        `${metaGraphUrl(encodeURIComponent(contact.userId))}?fields=name`,
        this.secret(tokenKey(connection.branchId)),
        'GET',
        'Perfil no disponible',
      );
      contact.name = str(profile.name).slice(0, 80);
      this.saveSoon();
    } catch {
      // Sin nombre también se le puede escribir
    }
  }

  // ---------- Envío ----------

  /** Mensaje a quien escribió hace menos de 24 horas. Nunca lanza */
  async send(connection: SocialConnection, contact: SocialContact, text: string): Promise<SocialSend> {
    const token = this.secret(tokenKey(connection.branchId));
    if (!token) return { ok: false, unsure: false, detail: 'La cuenta no está conectada.' };
    let res: Response;
    try {
      res = await fetch(metaGraphUrl(`${encodeURIComponent(connection.pageId)}/messages`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          recipient: { id: contact.userId },
          messaging_type: 'RESPONSE',
          message: { text },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.warn(`Mensaje sin confirmar: ${(error as Error).name}`);
      return { ok: false, unsure: true, detail: 'Meta no respondió.' };
    }
    const data = obj(await res.json().catch(() => null));
    if (res.ok) {
      const messageId = str(data.message_id);
      return { ok: true, ...(messageId ? { messageId } : {}) };
    }
    const code = Number(obj(data.error).code);
    this.logger.warn(`Meta rechazó un mensaje (${res.status}, código ${code || 'sin código'})`);
    return {
      ok: false,
      unsure: false,
      detail:
        code === 190
          ? 'El token de la página venció. Vuelve a conectarla.'
          : code === 10 || code === 200
            ? 'Meta no dio permiso para escribirle: pasaron 24 horas o falta aprobar tu app.'
            : `Meta no aceptó el mensaje${code ? ` (código ${code})` : ''}.`,
    };
  }
}
