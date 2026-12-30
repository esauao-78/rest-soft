import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import {
  AI_MODELS,
  AI_PROVIDERS,
  type AiAccountState,
  type AiKeySource,
  type AiModelId,
  type AiPlatformState,
  type AiProviderId,
  type AiProviderKeyInfo,
  type AiUsageMetric,
  type SessionContext,
} from '@mesa-norte/contracts';
import { decryptValue, encryptValue } from '../common/data-cipher';
import { testShortcutsAllowed } from '../common/runtime-env';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';

const REQUEST_TIMEOUT_MS = 25_000;
/** Incluye el razonamiento del modelo, que también consume salida */
const MAX_OUTPUT_TOKENS = 4_000;
const DEFAULT_MODEL: AiModelId = 'claude-opus-5-6';
const TEXT_PROVIDERS = ['openrouter', 'anthropic'] as const;
type TextProvider = (typeof TEXT_PROVIDERS)[number];

export interface AiImage {
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  base64: string;
}

export interface AiRequest {
  organizationId: string;
  branchId: string;
  system: string;
  prompt: string;
  /** Esquema JSON que debe cumplir la respuesta */
  schema: Record<string, unknown>;
  images?: AiImage[];
  timeoutMs?: number;
  maxOutputTokens?: number;
}

export interface AiSuccess {
  ok: true;
  data: unknown;
  provider: TextProvider;
  model: AiModelId;
  keySource: AiKeySource;
  tokensUsed: number;
  costCents: number;
}

export interface AiUnavailable {
  ok: false;
  reason: 'sin_creditos' | 'presupuesto' | 'proveedor';
  message: string;
}

export interface UpdateAiPlatformInput {
  provider?: AiProviderId;
  /** null borra la clave guardada */
  key?: string | null;
  model?: AiModelId;
}

interface Completion {
  text: string;
  tokensUsed: number;
  costUsd: number;
}

export function isSameMonth(iso: string, now = new Date()): boolean {
  const date = new Date(iso);
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
}

/** Centavos MXN; siempre al menos 1 para que ningún uso aparezca como gratuito */
export function toMxnCents(usd: number): number {
  const configured = Number(process.env.AI_USD_MXN);
  const rate = Number.isFinite(configured) && configured > 0 ? configured : 20;
  return Math.max(1, Math.ceil(usd * rate * 100));
}

function parseObject(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text);
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('respuesta sin formato válido');
  }
  return value as Record<string, unknown>;
}

/**
 * Claves de IA y créditos. Cada negocio usa primero los créditos de su plan, con las claves
 * de Restia; al agotarse sigue con sus propias claves para que la IA no se detenga.
 */
@Injectable()
export class AiProviderService {
  /** Respuestas en curso con créditos del plan, para no pasarse con mensajes simultáneos */
  private readonly inFlight = new Map<string, number>();

  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
  ) {}

  // ---------- Claves ----------

  private secretName(organizationId: string | null, provider: AiProviderId): string {
    return organizationId ? `org:${organizationId}:${provider}` : `global:${provider}`;
  }

  private readKey(organizationId: string | null, provider: AiProviderId): string | null {
    const secrets = this.store.getRawDatabase().encryptedProviderSecrets;
    const stored = secrets?.[this.secretName(organizationId, provider)];
    return stored ? decryptValue('providers', stored) : null;
  }

  private keyInfo(organizationId: string | null): AiProviderKeyInfo[] {
    return AI_PROVIDERS.map((provider) => {
      const key = this.readKey(organizationId, provider);
      return { provider, configured: Boolean(key), masked: key ? `****${key.slice(-4)}` : '' };
    });
  }

  private async storeKey(
    organizationId: string | null,
    provider: AiProviderId,
    rawKey: string | null,
  ): Promise<void> {
    if (!AI_PROVIDERS.includes(provider)) throw new BadRequestException('Proveedor no válido.');
    if (rawKey !== null && typeof rawKey !== 'string') {
      throw new BadRequestException('Escribe la clave.');
    }
    const key = rawKey === null ? null : rawKey.trim();
    if (key !== null) {
      if (!/^[\x21-\x7e]{16,400}$/.test(key)) {
        throw new BadRequestException('La clave no tiene un formato válido.');
      }
      await this.verifyKey(provider, key);
    }
    const db = this.store.getRawDatabase();
    const secrets = (db.encryptedProviderSecrets ??= {});
    const name = this.secretName(organizationId, provider);
    if (key === null) delete secrets[name];
    else secrets[name] = encryptValue('providers', key);
  }

  /** Consulta gratuita al proveedor: evita guardar una clave mal copiada */
  private async verifyKey(provider: AiProviderId, key: string): Promise<void> {
    const requests: Record<AiProviderId, { url: string; headers: Record<string, string> }> = {
      openrouter: {
        url: 'https://openrouter.ai/api/v1/key',
        headers: { Authorization: `Bearer ${key}` },
      },
      anthropic: {
        url: 'https://api.anthropic.com/v1/models?limit=1',
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      },
      elevenlabs: {
        url: 'https://api.elevenlabs.io/v1/user/subscription',
        headers: { 'xi-api-key': key },
      },
    };
    const request = requests[provider];
    let response: Response;
    try {
      response = await fetch(request.url, {
        headers: request.headers,
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new ServiceUnavailableException(
        'No se pudo comprobar la clave con el proveedor. Intenta de nuevo.',
      );
    }
    if (response.ok) return;
    if (response.status === 401 || response.status === 403) {
      // Una clave de ElevenLabs con permisos limitados es válida aunque no lea la cuenta
      const body = await response.text().catch(() => '');
      if (provider === 'elevenlabs' && body.includes('missing_permissions')) return;
      throw new BadRequestException('El proveedor rechazó la clave. Revisa que esté completa.');
    }
    throw new ServiceUnavailableException(
      'El proveedor no respondió bien. La clave no se guardó; intenta de nuevo.',
    );
  }

  async updateOrganizationKey(
    session: SessionContext,
    branchId: string,
    provider: AiProviderId,
    key: string | null,
  ): Promise<AiAccountState> {
    if (session.role !== 'owner') {
      throw new ForbiddenException('Solo el Dueño puede cambiar las claves de IA.');
    }
    await this.storeKey(session.organization.id, provider, key);
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: key === null ? 'ai.provider_key_removed' : 'ai.provider_key_saved',
      targetType: 'ai_provider_key',
      targetId: provider,
      reason: `Clave propia de ${provider} ${key === null ? 'eliminada' : 'guardada'}.`,
    });
    return this.getAccountState(session.organization.id);
  }

  async updatePlatform(
    authHeader: string | undefined,
    input: UpdateAiPlatformInput,
  ): Promise<AiPlatformState> {
    const admin = this.saas.assertPlatformAdmin(authHeader);
    const db = this.store.getRawDatabase();
    if (input?.model !== undefined && !AI_MODELS.some((m) => m.id === input.model)) {
      throw new BadRequestException('Modelo no válido.');
    }
    if (input?.provider !== undefined) {
      if (input.key === undefined) throw new BadRequestException('Escribe la clave.');
      await this.storeKey(null, input.provider, input.key);
    }
    if (input?.model) db.aiModel = input.model;
    this.store.persistAndAudit({
      organizationId: db.organizations[0]?.id ?? 'org-platform',
      branchId: null,
      actorUserId: admin.email,
      actorName: admin.fullName,
      action: 'platform.ai_updated',
      targetType: 'ai_platform',
      targetId: input?.provider ?? 'modelo',
      reason: 'Configuración global de IA actualizada.',
    });
    return this.getPlatformState(authHeader);
  }

  getPlatformState(authHeader: string | undefined): AiPlatformState {
    this.saas.assertPlatformAdmin(authHeader);
    return { keys: this.keyInfo(null), model: this.model() };
  }

  private model(): AiModelId {
    const saved = this.store.getRawDatabase().aiModel;
    return AI_MODELS.find((m) => m.id === saved)?.id ?? DEFAULT_MODEL;
  }

  // ---------- Créditos ----------

  private credits(organizationId: string) {
    const { aiRunsUsed, aiRunsQuota, aiOverageAllowed } =
      this.saas.getOrganizationUsage(organizationId);
    const used = aiRunsUsed + (this.inFlight.get(organizationId) ?? 0);
    const available = aiRunsQuota > 0 && (aiOverageAllowed || used < aiRunsQuota);
    return { used: aiRunsUsed, quota: aiRunsQuota, available };
  }

  private keysFor(organizationId: string | null) {
    return TEXT_PROVIDERS.flatMap((provider) => {
      const key = this.readKey(organizationId, provider);
      return key ? [{ provider, key }] : [];
    });
  }

  getAccountState(organizationId: string): AiAccountState {
    const credits = this.credits(organizationId);
    const hasGlobal = this.keysFor(null).length > 0;
    const hasOwn = this.keysFor(organizationId).length > 0;
    return {
      keys: this.keyInfo(organizationId),
      creditsUsed: credits.used,
      creditsQuota: credits.quota,
      activeSource: credits.available && hasGlobal ? 'restia' : hasOwn ? 'propia' : null,
      simulated: this.useSimulator(organizationId),
    };
  }

  /** Respuestas de ejemplo: solo en desarrollo local y cuando no hay ninguna clave */
  useSimulator(organizationId: string): boolean {
    return (
      testShortcutsAllowed() &&
      this.keysFor(null).length === 0 &&
      this.keysFor(organizationId).length === 0
    );
  }

  private monthMetrics(branchId: string): AiUsageMetric[] {
    const metrics = this.store.getRawDatabase().aiUsageMetricsByBranch[branchId] ?? [];
    return metrics.filter((m) => isSameMonth(m.createdAt));
  }

  /** Gasto estimado del mes con las claves propias; los créditos del plan no cuentan */
  ownSpendCents(branchId: string): number {
    return this.monthMetrics(branchId)
      .filter((m) => m.keySource === 'propia')
      .reduce((sum, m) => sum + m.estimatedCostCents, 0);
  }

  // ---------- Voz ----------

  /** Clave de ElevenLabs que toca usar: la de Restia con créditos del plan, si no la del negocio */
  voiceKey(organizationId: string, branchId: string): { key: string; source: AiKeySource } | null {
    const shared = this.readKey(null, 'elevenlabs');
    if (shared && this.credits(organizationId).available) return { key: shared, source: 'restia' };
    const own = this.readKey(organizationId, 'elevenlabs');
    const budget =
      this.store.getRawDatabase().whatsappConfigByBranch[branchId]?.monthlyBudgetCents ?? 0;
    return own && this.ownSpendCents(branchId) < budget ? { key: own, source: 'propia' } : null;
  }

  // ---------- Llamadas ----------

  async complete(request: AiRequest): Promise<AiSuccess | AiUnavailable> {
    const { organizationId, branchId } = request;
    let failures = 0;

    if (this.credits(organizationId).available) {
      const keys = this.keysFor(null);
      this.inFlight.set(organizationId, (this.inFlight.get(organizationId) ?? 0) + 1);
      try {
        for (const { provider, key } of keys) {
          const result = await this.attempt(request, provider, key, 'restia');
          if (result) return result;
          failures += 1;
        }
      } finally {
        const left = (this.inFlight.get(organizationId) ?? 1) - 1;
        if (left > 0) this.inFlight.set(organizationId, left);
        else this.inFlight.delete(organizationId);
      }
    }

    const ownKeys = this.keysFor(organizationId);
    if (ownKeys.length > 0) {
      const budget =
        this.store.getRawDatabase().whatsappConfigByBranch[branchId]?.monthlyBudgetCents ?? 0;
      if (this.ownSpendCents(branchId) >= budget) {
        return {
          ok: false,
          reason: 'presupuesto',
          message: 'Se alcanzó el presupuesto mensual de IA para tus claves.',
        };
      }
      for (const { provider, key } of ownKeys) {
        const result = await this.attempt(request, provider, key, 'propia');
        if (result) return result;
        failures += 1;
      }
    }

    return failures > 0
      ? {
          ok: false,
          reason: 'proveedor',
          message: 'El proveedor de IA no respondió. Revisa el saldo y la clave.',
        }
      : {
          ok: false,
          reason: 'sin_creditos',
          message: 'No hay créditos de IA disponibles. Agrega tu propia clave para continuar.',
        };
  }

  private async attempt(
    request: AiRequest,
    provider: TextProvider,
    key: string,
    keySource: AiKeySource,
  ): Promise<AiSuccess | null> {
    const model = this.model();
    try {
      const result =
        provider === 'anthropic'
          ? await this.callAnthropic(request, key, model)
          : await this.callOpenRouter(request, key, model);
      return {
        ok: true,
        data: parseObject(result.text),
        provider,
        model,
        keySource,
        tokensUsed: result.tokensUsed,
        costCents: toMxnCents(result.costUsd),
      };
    } catch (error) {
      // Solo el tipo y el estado: el mensaje del proveedor puede repetir datos del cliente
      const status = (error as { status?: number }).status;
      console.warn(
        `[ia] Falló ${provider} (${keySource}): ${status ?? (error as Error)?.name ?? 'error'}`,
      );
      return null;
    }
  }

  private async callAnthropic(
    request: AiRequest,
    apiKey: string,
    model: AiModelId,
  ): Promise<Completion> {
    const client = new Anthropic({
      apiKey,
      authToken: null,
      baseURL: 'https://api.anthropic.com',
      timeout: request.timeoutMs ?? REQUEST_TIMEOUT_MS,
      maxRetries: 0,
      fetch: (url, init) => globalThis.fetch(url, init),
    });
    const params = {
      model,
      max_tokens: request.maxOutputTokens ?? MAX_OUTPUT_TOKENS,
      system: request.system,
      messages: [
        {
          role: 'user' as const,
          content: [
            ...(request.images ?? []).map((image) => ({
              type: 'image' as const,
              source: { type: 'base64' as const, media_type: image.mime, data: image.base64 },
            })),
            { type: 'text' as const, text: request.prompt },
          ],
        },
      ],
      output_config: {
        effort: 'low' as const,
        format: { type: 'json_schema' as const, schema: request.schema },
      },
    };
    // Haiku no admite el modelo alterno cuando se rechaza una petición
    const response =
      model === 'claude-haiku-5-5'
        ? await client.messages.create(params)
        : await client.beta.messages.create({
            ...params,
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
          });
    if (response.stop_reason !== 'end_turn') throw new Error('respuesta incompleta');
    let text = '';
    for (const block of response.content) if (block.type === 'text') text += block.text;
    const { input_tokens: input, output_tokens: output } = response.usage;
    const price = AI_MODELS.find((m) => m.id === model)!;
    return {
      text,
      tokensUsed: input + output,
      costUsd: (input * price.inputUsdPerMillion + output * price.outputUsdPerMillion) / 1e6,
    };
  }

  private async callOpenRouter(
    request: AiRequest,
    apiKey: string,
    model: AiModelId,
  ): Promise<Completion> {
    const price = AI_MODELS.find((m) => m.id === model)!;
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: price.openRouterId,
        max_tokens: request.maxOutputTokens ?? MAX_OUTPUT_TOKENS,
        reasoning: { effort: 'low' },
        provider: { require_parameters: true },
        messages: [
          { role: 'system', content: request.system },
          {
            role: 'user',
            content: [
              { type: 'text', text: request.prompt },
              ...(request.images ?? []).map((image) => ({
                type: 'image_url',
                image_url: { url: `data:${image.mime};base64,${image.base64}` },
              })),
            ],
          },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'respuesta', strict: true, schema: request.schema },
        },
      }),
      signal: AbortSignal.timeout(request.timeoutMs ?? REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw Object.assign(new Error('openrouter'), { status: response.status });
    }
    const body = (await response.json()) as {
      choices?: Array<{ finish_reason?: string; message?: { content?: string | null } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
    };
    const choice = body.choices?.[0];
    if (choice?.finish_reason !== 'stop' || !choice.message?.content) {
      throw new Error('respuesta incompleta');
    }
    const input = body.usage?.prompt_tokens ?? 0;
    const output = body.usage?.completion_tokens ?? 0;
    return {
      text: choice.message.content,
      tokensUsed: input + output,
      costUsd:
        body.usage?.cost ??
        (input * price.inputUsdPerMillion + output * price.outputUsdPerMillion) / 1e6,
    };
  }
}
