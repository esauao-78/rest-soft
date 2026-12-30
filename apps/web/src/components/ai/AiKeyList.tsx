'use client';

import { useState } from 'react';
import {
  AI_PROVIDER_LABELS,
  type AiProviderId,
  type AiProviderKeyInfo,
} from '@mesa-norte/contracts';

const PROVIDER_HELP: Record<AiProviderId, string> = {
  openrouter: 'Se usa primero.',
  anthropic: 'Respaldo si OpenRouter falla o no está configurado.',
  elevenlabs: 'Para escuchar notas de voz y contestar con voz en WhatsApp.',
};

/** Claves de IA: solo se muestran los últimos 4 caracteres; nunca se devuelve la clave */
export function AiKeyList({
  keys,
  onSave,
}: {
  keys: AiProviderKeyInfo[];
  /** null borra la clave. Lanza un error si no se pudo guardar */
  onSave: (provider: AiProviderId, key: string | null) => Promise<void>;
}) {
  const [drafts, setDrafts] = useState<Partial<Record<AiProviderId, string>>>({});
  const [busy, setBusy] = useState<AiProviderId | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async (provider: AiProviderId, key: string | null) => {
    setBusy(provider);
    setMessage(null);
    try {
      await onSave(provider, key);
      setDrafts((prev) => ({ ...prev, [provider]: '' }));
      setMessage({
        ok: true,
        text: `${AI_PROVIDER_LABELS[provider]}: ${key === null ? 'clave eliminada.' : 'clave comprobada y guardada.'}`,
      });
    } catch (err) {
      setMessage({
        ok: false,
        text: err instanceof Error ? err.message : 'No se pudo guardar la clave.',
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3">
      {keys.map(({ provider, configured, masked }) => {
        const label = AI_PROVIDER_LABELS[provider];
        const draft = drafts[provider]?.trim() ?? '';
        return (
          <form
            key={provider}
            onSubmit={(e) => {
              e.preventDefault();
              if (draft) void save(provider, draft);
            }}
            className="space-y-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-extrabold text-[#103D40]">{label}</span>
              <span className="text-xs font-bold text-[#48606A]">
                {configured ? `Guardada (${masked})` : 'Sin clave'}
              </span>
            </div>
            <p className="text-xs text-[#48606A]">{PROVIDER_HELP[provider]}</p>
            <div className="flex flex-wrap gap-2">
              <input
                type="password"
                autoComplete="off"
                aria-label={`Clave de ${label}`}
                value={drafts[provider] ?? ''}
                onChange={(e) =>
                  setDrafts((prev) => ({ ...prev, [provider]: e.target.value }))
                }
                placeholder={configured ? 'Pega una clave nueva para cambiarla' : 'Pega la clave'}
                className="min-h-[44px] min-w-0 flex-1 basis-48 rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs"
              />
              <button
                type="submit"
                disabled={busy !== null || !draft}
                className="min-h-[44px] rounded-xl bg-[#103D40] px-4 text-xs font-bold text-white disabled:opacity-50"
              >
                {busy === provider ? 'Comprobando…' : 'Guardar'}
              </button>
              {configured && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => {
                    if (window.confirm(`¿Eliminar la clave de ${label}?`)) {
                      void save(provider, null);
                    }
                  }}
                  className="min-h-[44px] rounded-xl border border-[#DFE5E8] bg-white px-4 text-xs font-bold text-[#B42318] disabled:opacity-50"
                >
                  Eliminar
                </button>
              )}
            </div>
          </form>
        );
      })}
      <p
        role="status"
        className={`text-xs font-bold ${message?.ok ? 'text-[#17683A]' : 'text-[#B42318]'}`}
      >
        {message?.text}
      </p>
    </div>
  );
}
