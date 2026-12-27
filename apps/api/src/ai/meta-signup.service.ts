import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import type {
  MetaSignupMode,
  MetaSignupOffer,
  MetaSignupPlatformState,
  WhatsAppBotConfig,
} from '@mesa-norte/contracts';
import * as crypto from 'node:crypto';
import { encryptValue } from '../common/data-cipher';
import {
  metaAppSecretKey,
  metaGraphUrl,
  metaGraphVersion,
  metaTokenKey,
} from '../notifications/whatsapp-sender.service';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { AiWhatsappService } from './ai-whatsapp.service';
import { WhatsappInboxService } from './whatsapp-inbox.service';

/** La app de Meta de Restia guarda sus claves junto a las de las sucursales, con este nombre */
const RESTIA_APP = 'restia-app';
const pinKey = (phoneNumberId: string) => `whatsapp-pin:${phoneNumberId}`;
const MODES: readonly MetaSignupMode[] = ['off', 'pilot', 'live'];
const META_ID = /^\d{5,30}$/;

export interface UpdateMetaSignupInput {
  mode?: MetaSignupMode;
  appId?: string;
  configId?: string;
  appSecret?: string;
  pilotOrganizationId?: string;
}

export interface MetaSignupInput {
  code?: unknown;
  wabaId?: unknown;
  phoneNumberId?: unknown;
  coexistence?: unknown;
}

interface Actor {
  userId: string;
  fullName: string;
}

/**
 * Conexión de WhatsApp con la ventana de registro de Meta: el restaurante da permiso a la app de
 * Restia y no copia ninguna clave.
 */
@Injectable()
export class MetaSignupService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(AiWhatsappService) private readonly assistant: AiWhatsappService,
    @Inject(WhatsappInboxService) private readonly inbox: WhatsappInboxService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
  ) {}

  private settings() {
    return (this.store.getRawDatabase().metaSignup ??= {
      mode: 'off',
      appId: '',
      configId: '',
      pilotOrganizationId: '',
    });
  }

  private secrets(): Record<string, string> {
    return (this.store.getRawDatabase().encryptedProviderSecrets ??= {});
  }

  private connected(): WhatsAppBotConfig[] {
    return Object.values(this.store.getRawDatabase().whatsappConfigByBranch).filter(
      (cfg) => cfg.metaViaRestia,
    );
  }

  // ---------- Plataforma ----------

  platformState(authHeader: string | undefined, apiOrigin: string | null): MetaSignupPlatformState {
    this.saas.assertPlatformAdmin(authHeader);
    return {
      ...this.settings(),
      hasAppSecret: Boolean(this.secrets()[metaAppSecretKey(RESTIA_APP)]),
      callbackUrl: apiOrigin ? `${apiOrigin}/api/v1/webhooks/whatsapp/restia` : null,
      verifyToken: this.inbox.hookToken(RESTIA_APP),
      connectedBranches: this.connected().length,
    };
  }

  async updatePlatform(
    authHeader: string | undefined,
    input: UpdateMetaSignupInput,
    apiOrigin: string | null,
  ): Promise<MetaSignupPlatformState> {
    const admin = this.saas.assertPlatformAdmin(authHeader);
    const db = this.store.getRawDatabase();
    const text = (value: unknown, saved: string) =>
      typeof value === 'string' ? value.trim() : saved;
    const current = this.settings();
    const mode = input?.mode ?? current.mode;
    const appId = text(input?.appId, current.appId);
    const configId = text(input?.configId, current.configId);
    const pilotOrganizationId = text(input?.pilotOrganizationId, current.pilotOrganizationId);
    const newSecret = text(input?.appSecret, '');
    if (!MODES.includes(mode)) throw new BadRequestException('Estado no válido.');
    if ((appId && !META_ID.test(appId)) || (configId && !META_ID.test(configId))) {
      throw new BadRequestException('Los identificadores de Meta llevan solo dígitos.');
    }
    if (newSecret && !/^[a-f0-9]{32}$/i.test(newSecret)) {
      throw new BadRequestException(
        'La clave secreta de la app de Meta tiene 32 letras y números. Cópiala completa.',
      );
    }
    if (appId !== current.appId && this.connected().length > 0) {
      throw new ConflictException(
        'Hay restaurantes conectados con la app actual. Desconéctalos antes de cambiarla.',
      );
    }
    const secret = newSecret || this.inbox.readSecret(metaAppSecretKey(RESTIA_APP));
    if (mode !== 'off') {
      if (!appId || !configId || !secret) {
        throw new BadRequestException(
          'Para activarlo escribe el identificador de la app, el de la configuración y la clave secreta.',
        );
      }
      if (mode === 'pilot' && !db.organizations.some((o) => o.id === pilotOrganizationId)) {
        throw new BadRequestException('Elige el restaurante de la prueba.');
      }
    }
    if (appId && secret && (newSecret || appId !== current.appId)) {
      await this.inbox.askMeta(
        `${metaGraphUrl(appId)}?fields=id`,
        { headers: { Authorization: `Bearer ${appId}|${secret}` } },
        'Meta no reconoció la app. Revisa el identificador y la clave secreta.',
      );
    }
    if (newSecret) {
      this.secrets()[metaAppSecretKey(RESTIA_APP)] = encryptValue('providers', newSecret);
    }
    db.metaSignup = { mode, appId, configId, pilotOrganizationId };
    this.store.persistAndAudit({
      organizationId: db.organizations[0]?.id ?? 'org-platform',
      branchId: null,
      actorUserId: admin.email,
      actorName: admin.fullName,
      action: 'platform.meta_signup_updated',
      targetType: 'meta_signup',
      targetId: 'global',
      reason: `Conexión de WhatsApp con Meta actualizada (${mode}).`,
    });
    return this.platformState(authHeader, apiOrigin);
  }

  // ---------- Restaurante ----------

  /** Datos públicos para abrir la ventana de Meta; null si el restaurante no debe ver el botón */
  offer(organizationId: string): MetaSignupOffer | null {
    const { mode, appId, configId, pilotOrganizationId } = this.settings();
    if (mode === 'off' || (mode === 'pilot' && pilotOrganizationId !== organizationId)) return null;
    return { appId, configId, graphVersion: metaGraphVersion() };
  }

  async connect(
    organizationId: string,
    branchId: string,
    input: MetaSignupInput,
    actor: Actor,
  ): Promise<{ phone: string; pin: string | null }> {
    const offer = this.offer(organizationId);
    const appSecret = this.inbox.readSecret(metaAppSecretKey(RESTIA_APP));
    if (!offer || !appSecret) {
      throw new ForbiddenException('La conexión con Meta todavía no está disponible.');
    }
    const { code, wabaId, phoneNumberId } = input ?? {};
    if (
      typeof code !== 'string' ||
      !code ||
      code.length > 4000 ||
      typeof wabaId !== 'string' ||
      !META_ID.test(wabaId) ||
      (phoneNumberId !== undefined &&
        (typeof phoneNumberId !== 'string' || !META_ID.test(phoneNumberId)))
    ) {
      throw new BadRequestException('Meta no devolvió los datos completos. Intenta de nuevo.');
    }

    const query = new URLSearchParams({
      client_id: offer.appId,
      client_secret: appSecret,
      code,
    });
    const granted = await this.inbox.askMeta(
      `${metaGraphUrl('oauth/access_token')}?${query.toString()}`,
      {},
      'Meta no aceptó el permiso. Vuelve a tocar Conectar con Meta.',
    );
    const token = typeof granted.access_token === 'string' ? granted.access_token : '';
    if (!token) throw new ConflictException('Meta no entregó el permiso. Intenta de nuevo.');
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    // La cuenta y el número llegan del navegador: valen solo si el permiso de Meta los alcanza
    const listed = await this.inbox.askMeta(
      `${metaGraphUrl(`${wabaId}/phone_numbers`)}?fields=id,display_phone_number`,
      { headers },
      'Meta no dio acceso a esa cuenta de WhatsApp Business.',
    );
    const numbers = (Array.isArray(listed.data) ? listed.data : []) as Array<{
      id?: string;
      display_phone_number?: string;
    }>;
    const number = phoneNumberId
      ? numbers.find((n) => n.id === phoneNumberId)
      : numbers.length === 1
        ? numbers[0]
        : undefined;
    if (!number?.id) {
      throw new ConflictException(
        numbers.length > 1
          ? 'Esa cuenta tiene varios números y Meta no dijo cuál elegiste. Intenta de nuevo.'
          : 'La cuenta quedó sin número de WhatsApp. Vuelve a intentarlo y termina todos los pasos.',
      );
    }
    this.assertFree(branchId, number.id);

    await this.inbox.askMeta(
      metaGraphUrl(`${wabaId}/subscribed_apps`),
      { method: 'POST', headers },
      'Meta no activó la entrega de mensajes.',
    );
    // Un número que sigue en la app de WhatsApp Business ya está registrado
    let pin: string | null = null;
    if (input.coexistence !== true) {
      pin =
        this.inbox.readSecret(pinKey(number.id)) ??
        crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
      await this.inbox.askMeta(
        metaGraphUrl(`${number.id}/register`),
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ messaging_product: 'whatsapp', pin }),
        },
        'Meta no registró el número. Si ya tenía verificación en dos pasos, desactívala en el Administrador de WhatsApp e intenta de nuevo.',
      );
    }

    this.assertFree(branchId, number.id);
    const cfg = this.assistant.getOrInitConfig(organizationId, branchId);
    const secrets = this.secrets();
    secrets[metaTokenKey(branchId)] = encryptValue('providers', token);
    if (pin) secrets[pinKey(number.id)] = encryptValue('providers', pin);
    // La firma de los avisos es la de Restia: la de una app propia anterior ya no aplica
    delete secrets[metaAppSecretKey(branchId)];
    const now = Date.now();
    const seconds = Number(granted.expires_in);
    cfg.whatsappProvider = 'whatsapp_cloud_api';
    cfg.metaViaRestia = true;
    cfg.metaCoexistence = input.coexistence === true;
    cfg.metaTokenConfigured = true;
    cfg.metaAppSecretConfigured = false;
    cfg.metaPhoneNumberId = number.id;
    cfg.metaBusinessId = wabaId;
    cfg.metaTokenExpiresAt =
      seconds > 0 ? new Date(now + seconds * 1000).toISOString() : undefined;
    if (number.display_phone_number) cfg.phoneNumber = number.display_phone_number;
    cfg.updatedAt = new Date(now).toISOString();
    this.audit(cfg, actor, 'whatsapp.meta.connected', 'WhatsApp conectado con la ventana de Meta.');
    return { phone: number.display_phone_number ?? '', pin };
  }

  /** Dos sucursales con el mismo número mezclarían sus mensajes */
  private assertFree(branchId: string, phoneNumberId: string): void {
    if (this.connected().some((c) => c.branchId !== branchId && c.metaPhoneNumberId === phoneNumberId)) {
      throw new ConflictException(
        'Ese número ya está conectado en otra sucursal de Restia. Desconéctalo ahí primero.',
      );
    }
  }

  async disconnect(organizationId: string, branchId: string, actor: Actor): Promise<void> {
    const cfg = this.assistant.getOrInitConfig(organizationId, branchId);
    if (!cfg.metaViaRestia) return;
    const token = this.inbox.readSecret(metaTokenKey(branchId));
    const waba = cfg.metaBusinessId;
    const shared = this.connected().some((c) => c.branchId !== branchId && c.metaBusinessId === waba);
    if (token && waba && !shared) {
      // Aunque Meta no conteste, Restia deja de usar el número
      await this.inbox
        .askMeta(
          metaGraphUrl(`${waba}/subscribed_apps`),
          { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
          '',
        )
        .catch(() => undefined);
    }
    this.clear(cfg);
    this.audit(cfg, actor, 'whatsapp.meta.disconnected', 'WhatsApp desconectado de Meta.');
  }

  private clear(cfg: WhatsAppBotConfig): void {
    delete this.secrets()[metaTokenKey(cfg.branchId)];
    delete cfg.metaViaRestia;
    delete cfg.metaCoexistence;
    delete cfg.metaTokenExpiresAt;
    cfg.metaTokenConfigured = false;
    cfg.metaPhoneNumberId = '';
    cfg.metaBusinessId = '';
    cfg.phoneNumber = '';
    cfg.updatedAt = new Date().toISOString();
  }

  private audit(cfg: WhatsAppBotConfig, actor: Actor, action: string, reason: string): void {
    this.store.persistAndAudit({
      organizationId: cfg.organizationId,
      branchId: cfg.branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action,
      targetType: 'whatsapp_config',
      targetId: cfg.branchId,
      reason,
    });
  }

  // ---------- Avisos de Meta ----------

  verify(mode: string, token: string, challenge: string): string {
    return this.inbox.verifyMeta(RESTIA_APP, mode, token, challenge);
  }

  /** Una sola dirección recibe los mensajes de todos los restaurantes conectados con Restia */
  receive(rawBody: Buffer | undefined, signature: string, body: unknown): void {
    this.inbox.assertMetaSignature(RESTIA_APP, rawBody, signature);
    this.inbox.readMetaBody(body, (phoneNumberId) =>
      this.connected().find(
        (cfg) =>
          cfg.whatsappProvider === 'whatsapp_cloud_api' && cfg.metaPhoneNumberId === phoneNumberId,
      ),
    );
    for (const wabaId of this.inbox.removedAccounts(body)) {
      for (const cfg of this.connected().filter((c) => c.metaBusinessId === wabaId)) {
        this.clear(cfg);
        this.audit(
          cfg,
          { userId: 'meta', fullName: 'Meta' },
          'whatsapp.meta.disconnected',
          'El restaurante quitó el permiso desde WhatsApp.',
        );
      }
    }
  }
}
