import * as crypto from 'node:crypto';
import type { LlmProviderKind } from '@mesa-norte/contracts';

const LOCAL_KDF_KEY = crypto
  .createHash('sha256')
  .update(process.env.MESA_NORTE_SECRET_KEY || 'mesa-norte-local-dev-key-v1')
  .digest();

/**
 * Cifra secretos de WhatsApp / LLM en reposo con AES-256-GCM y devuelve huella no reversible.
 */
export function encryptProviderSecret(rawSecret: string): {
  encrypted: string;
  fingerprint: string;
} {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', LOCAL_KDF_KEY, iv);
  const enc = Buffer.concat([cipher.update(rawSecret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const encrypted = `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
  const fingerprint = `enc:sha256:${crypto.createHash('sha256').update(rawSecret).digest('hex').slice(0, 12)}`;
  return { encrypted, fingerprint };
}

export interface LlmAdapterCallResult {
  providerUsed: LlmProviderKind;
  tokensUsed: number;
  estimatedCostCents: number;
  failed: boolean;
}

/**
 * Adaptador desacoplado para OpenAI / Gemini / Sandbox local.
 * Minimiza datos enviados al modelo (sin PII innecesaria ni cálculos monetarios en el LLM).
 */
export function invokeLlmAdapter(params: {
  provider: LlmProviderKind;
  promptLength: number;
  simulateFailure?: boolean;
}): LlmAdapterCallResult {
  if (params.simulateFailure) {
    return {
      providerUsed: params.provider,
      tokensUsed: 0,
      estimatedCostCents: 0,
      failed: true,
    };
  }
  const tokensUsed = Math.max(80, Math.round(params.promptLength * 1.4));
  const estimatedCostCents = Math.max(1, Math.round(tokensUsed / 250));
  return {
    providerUsed: params.provider,
    tokensUsed,
    estimatedCostCents,
    failed: false,
  };
}
