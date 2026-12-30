import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import type { AiVoiceOption, WhatsAppBotConfig } from '@mesa-norte/contracts';
import { AiProviderService, toMxnCents, type AiImage } from './ai-provider.service';
import { AiWhatsappService } from './ai-whatsapp.service';

const API = 'https://api.elevenlabs.io';
const TIMEOUT_MS = 30_000;
/** Más largo cansa: mejor escrito */
const MAX_SPOKEN = 700;
const VOICES_MS = 10 * 60_000;
/** Precios públicos en USD, solo para estimar el gasto */
const SPEAK_USD_PER_CHAR = 0.08 / 1000;
const LISTEN_USD_PER_SECOND = 0.2 / 3600;

/** Tipo real de la imagen por sus primeros bytes; null si la IA no puede leerla */
export function imageMime(data: Buffer): AiImage['mime'] | null {
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (data.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'image/png';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

/** Texto como se dice en voz alta: sin enlaces, asteriscos ni signos de pesos */
export function spokenText(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\$\s?([\d,]+)\.(\d{2})/g, (_, whole: string, cents: string) =>
      cents === '00' ? `${whole} pesos` : `${whole} pesos con ${Number(cents)} centavos`,
    )
    .replace(/[*_~•]/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** Notas de voz con ElevenLabs. Si falla, la conversación sigue por escrito */
@Injectable()
export class VoiceService {
  private readonly logger = new Logger(VoiceService.name);
  private readonly lists = new Map<string, { at: number; voices: AiVoiceOption[] }>();

  constructor(
    @Inject(AiProviderService) private readonly provider: AiProviderService,
    @Inject(AiWhatsappService) private readonly assistant: AiWhatsappService,
  ) {}

  available(cfg: WhatsAppBotConfig): boolean {
    return this.provider.voiceKey(cfg.organizationId, cfg.branchId) !== null;
  }

  /** Lo que dice una nota de voz; null si no se pudo escuchar. Nunca lanza */
  async listen(cfg: WhatsAppBotConfig, audio: Buffer): Promise<string | null> {
    const access = this.provider.voiceKey(cfg.organizationId, cfg.branchId);
    if (!access) return null;
    try {
      const form = new FormData();
      form.set('model_id', 'scribe_v2');
      form.set('tag_audio_events', 'false');
      form.set('file', new Blob([new Uint8Array(audio)], { type: 'audio/ogg' }), 'nota.ogg');
      const res = await this.call('/v1/speech-to-text', access.key, { method: 'POST', body: form });
      if (!res) return null;
      const data = (await res.json()) as { text?: string; words?: Array<{ end?: number }> };
      const seconds = data.words?.at(-1)?.end ?? 30;
      this.charge(cfg, access.source, seconds * LISTEN_USD_PER_SECOND, 'voice.listen');
      return data.text?.trim() || null;
    } catch (error) {
      this.logger.warn(`Nota de voz sin escuchar: ${(error as Error).name}`);
      return null;
    }
  }

  /** Audio Ogg Opus con la respuesta; null si conviene mandarla escrita. Nunca lanza */
  async speak(cfg: WhatsAppBotConfig, text: string): Promise<Buffer | null> {
    const access = this.provider.voiceKey(cfg.organizationId, cfg.branchId);
    const said = spokenText(text);
    if (!access || !said || said.length > MAX_SPOKEN) return null;
    try {
      const voiceId = cfg.voiceId || (await this.voicesOf(access.key))[0]?.id;
      if (!voiceId) return null;
      const res = await this.call(
        `/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=opus_48000_32`,
        access.key,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: said, model_id: 'eleven_multilingual_v2' }),
        },
      );
      if (!res) return null;
      const audio = Buffer.from(await res.arrayBuffer());
      this.charge(cfg, access.source, said.length * SPEAK_USD_PER_CHAR, 'voice.speak');
      // WhatsApp solo reproduce como nota de voz el formato Ogg
      return audio.toString('latin1', 0, 4) === 'OggS' ? audio : null;
    } catch (error) {
      this.logger.warn(`Respuesta sin voz: ${(error as Error).name}`);
      return null;
    }
  }

  async voices(organizationId: string, branchId: string): Promise<AiVoiceOption[]> {
    const access = this.provider.voiceKey(organizationId, branchId);
    if (!access) throw new ConflictException('Guarda primero tu clave de ElevenLabs.');
    const voices = await this.voicesOf(access.key).catch(() => []);
    if (voices.length === 0) {
      throw new ConflictException(
        'ElevenLabs no devolvió voces. Revisa que la clave tenga permiso para leer voces.',
      );
    }
    return voices;
  }

  /** Voces de la cuenta, primero las que hablan español */
  private async voicesOf(key: string): Promise<AiVoiceOption[]> {
    const saved = this.lists.get(key);
    if (saved && Date.now() - saved.at < VOICES_MS) return saved.voices;
    const res = await this.call('/v2/voices?page_size=100', key, {});
    if (!res) return [];
    const data = (await res.json()) as {
      voices?: Array<{
        voice_id?: string;
        name?: string;
        labels?: Record<string, string> | null;
        verified_languages?: Array<{ language?: string }> | null;
      }>;
    };
    const voices = (data.voices ?? [])
      .flatMap((v) =>
        v.voice_id && v.name
          ? [
              {
                id: v.voice_id,
                name: v.name.slice(0, 80),
                spanish:
                  v.labels?.language === 'es' ||
                  (v.verified_languages ?? []).some((l) => l.language === 'es'),
              },
            ]
          : [],
      )
      .sort((a, b) => Number(b.spanish) - Number(a.spanish));
    if (voices.length > 0) this.lists.set(key, { at: Date.now(), voices });
    return voices;
  }

  private async call(path: string, key: string, init: RequestInit): Promise<Response | null> {
    const res = await fetch(`${API}${path}`, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), 'xi-api-key': key },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return res;
    this.logger.warn(`ElevenLabs respondió ${res.status}`);
    return null;
  }

  private charge(
    cfg: WhatsAppBotConfig,
    source: 'restia' | 'propia',
    usd: number,
    tool: 'voice.listen' | 'voice.speak',
  ): void {
    this.assistant.recordVoiceUsage(cfg.organizationId, cfg.branchId, source, toMxnCents(usd), tool);
  }
}
