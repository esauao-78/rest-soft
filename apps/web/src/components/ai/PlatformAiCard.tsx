'use client';

import { useEffect, useState } from 'react';
import { AI_MODELS, type AiModelId, type AiPlatformState } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { AiKeyList } from './AiKeyList';

export function PlatformAiCard({ platformToken }: { platformToken: string }) {
  const [ai, setAi] = useState<AiPlatformState | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiClient
      .getPlatformAi(platformToken)
      .then((res) => active && setAi(res.ai))
      .catch(() => active && setError('No se pudo cargar la configuración de IA.'));
    return () => {
      active = false;
    };
  }, [platformToken]);

  const changeModel = async (model: AiModelId) => {
    setSaving(true);
    setError(null);
    try {
      setAi((await apiClient.updatePlatformAi(platformToken, { model })).ai);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar el modelo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-4">
      <div>
        <h2 className="text-base font-bold">Inteligencia artificial (claves de Restia)</h2>
        <p className="text-xs text-[#48606A]">
          Pagan los créditos incluidos en cada plan. Al agotarse, cada negocio sigue con sus propias
          claves. Los créditos por mes se definen al editar cada plan.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-xs font-bold text-[#B42318]">
          {error}
        </p>
      )}
      {ai && (
        <>
          <label className="block space-y-1 text-xs font-bold">
            <span>Modelo para todos los negocios (precio en USD por millón de tokens)</span>
            <select
              value={ai.model}
              disabled={saving}
              onChange={(e) => void changeModel(e.target.value as AiModelId)}
              className="min-h-[44px] w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-sm"
            >
              {AI_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {`${m.label} · entrada $${m.inputUsdPerMillion}, salida $${m.outputUsdPerMillion}`}
                </option>
              ))}
            </select>
          </label>
          <AiKeyList
            keys={ai.keys}
            onSave={async (provider, key) => {
              setAi((await apiClient.updatePlatformAi(platformToken, { provider, key })).ai);
            }}
          />
        </>
      )}
    </section>
  );
}
