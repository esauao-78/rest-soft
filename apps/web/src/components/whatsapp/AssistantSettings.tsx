'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AI_AGENT_ROLE_LABELS,
  formatMxn,
  type AiUsageMetric,
  type AiVoiceOption,
  type WhatsAppBotConfig,
} from '@mesa-norte/contracts';
import { BUTTON, Field, INPUT, Toggle } from '@/components/suite/kit';
import { apiClient } from '@/lib/api-client';

export function AssistantSettings({
  branchId,
  config,
  metrics,
  hasVoiceKey,
  busy,
  run,
}: {
  branchId: string;
  config: WhatsAppBotConfig;
  metrics: AiUsageMetric[];
  /** El negocio guardó su clave de ElevenLabs */
  hasVoiceKey: boolean;
  busy: boolean;
  run: (action: () => Promise<unknown>, done?: string) => Promise<boolean>;
}) {
  const [form, setForm] = useState({
    personality: config.personality,
    schedule: config.scheduleLabel,
    knowledge: config.knowledge ?? '',
    limit: String(config.dailyMessageLimit),
    budget: String(Math.round(config.monthlyBudgetCents / 100)),
  });
  const set =
    (key: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((prev) => ({ ...prev, [key]: e.target.value }));

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <form
        className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void run(
            () =>
              apiClient.updateWhatsAppConfig(branchId, {
                personality: form.personality,
                scheduleLabel: form.schedule,
                knowledge: form.knowledge,
                dailyMessageLimit: Number(form.limit) || 1,
                monthlyBudgetCents: Math.round((Number(form.budget) || 0) * 100),
              }),
            'Asistente actualizado.',
          );
        }}
      >
        <h2 className="text-base font-bold">Lo que debe saber</h2>
        <p className="text-sm text-[#48606A]">
          Ya conoce tu menú, precios, extras, productos agotados y zonas de entrega. El horario y las
          zonas se toman de{' '}
          <Link href="/administracion/app-restia" className="font-semibold underline">
            App Restia
          </Link>
          .
        </p>
        <Field
          label="Información del negocio"
          hint="Ubicación, estacionamiento, formas de pago, promociones, preguntas frecuentes."
        >
          <textarea
            rows={6}
            maxLength={4000}
            value={form.knowledge}
            onChange={set('knowledge')}
            className="w-full rounded-lg border border-[#C3CDD2] p-3 text-sm"
          />
        </Field>
        <Field label="Horario" hint="Solo se usa si no lo configuraste en App Restia.">
          <input
            className={INPUT}
            maxLength={300}
            placeholder="Martes a domingo de 13:00 a 22:00"
            value={form.schedule}
            onChange={set('schedule')}
          />
        </Field>
        <Field label="Forma de hablar">
          <input
            className={INPUT}
            maxLength={500}
            value={form.personality}
            onChange={set('personality')}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Respuestas al día" hint="Al llegar al límite atiende tu equipo.">
            <input
              className={INPUT}
              type="number"
              min={1}
              value={form.limit}
              onChange={set('limit')}
            />
          </Field>
          <Field label="Gasto mensual máximo" hint="Pesos, solo con tus propias claves de IA.">
            <input
              className={INPUT}
              type="number"
              min={0}
              value={form.budget}
              onChange={set('budget')}
            />
          </Field>
        </div>
        <button type="submit" disabled={busy} className={BUTTON.primary}>
          Guardar
        </button>
      </form>

      <div className="space-y-4">
      <VoiceSettings
        branchId={branchId}
        config={config}
        hasVoiceKey={hasVoiceKey}
        busy={busy}
        run={run}
      />
      <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5">
        <h2 className="text-base font-bold">Uso de IA</h2>
        <p className="text-sm text-[#48606A]">
          Este mes con tus claves: <strong>{formatMxn(config.spentMonthCents)}</strong> de{' '}
          {formatMxn(config.monthlyBudgetCents)}
        </p>
        {metrics.length === 0 && (
          <p className="text-sm text-[#48606A]">Todavía no hay respuestas de IA.</p>
        )}
        <ul className="divide-y divide-[#DFE5E8] text-sm">
          {metrics.slice(0, 10).map((m) => (
            <li key={m.id} className="flex justify-between gap-2 py-2">
              <span>
                {AI_AGENT_ROLE_LABELS[m.agentRole]}
                <span className="block text-xs text-[#48606A]">
                  {new Date(m.createdAt).toLocaleString('es-MX')}
                  {m.keySource &&
                    (m.keySource === 'restia' ? ' · 1 crédito del plan' : ' · clave propia')}
                </span>
              </span>
              <span className="tabular-nums">{formatMxn(m.estimatedCostCents)}</span>
            </li>
          ))}
        </ul>
      </section>
      </div>
    </div>
  );
}

function VoiceSettings({
  branchId,
  config,
  hasVoiceKey,
  busy,
  run,
}: {
  branchId: string;
  config: WhatsAppBotConfig;
  hasVoiceKey: boolean;
  busy: boolean;
  run: (action: () => Promise<unknown>, done?: string) => Promise<boolean>;
}) {
  const [voices, setVoices] = useState<AiVoiceOption[] | null>(null);
  const [problem, setProblem] = useState('');
  const on = config.voiceReplies === true;
  useEffect(() => {
    let active = true;
    apiClient.getAiVoices(branchId).then(
      (res) => {
        if (!active) return;
        setVoices(res.voices);
        setProblem('');
      },
      (err: unknown) => {
        if (!active) return;
        setVoices(null);
        setProblem(err instanceof Error ? err.message : 'No se pudieron cargar las voces.');
      },
    );
    return () => {
      active = false;
    };
  }, [branchId, hasVoiceKey]);

  return (
    <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5">
      <h2 className="text-base font-bold">Notas de voz</h2>
      <p className="text-sm text-[#48606A]">
        El asistente escucha las notas de voz de tus clientes con ElevenLabs. Si trae un enlace o un
        pedido por confirmar, también lo manda escrito.
      </p>
      <Toggle
        label="Contestar con nota de voz a quien mande una"
        checked={on}
        onChange={(voiceReplies) => {
          if (!busy) {
            void run(
              () => apiClient.updateWhatsAppConfig(branchId, { voiceReplies }),
              voiceReplies ? 'Contestará con voz.' : 'Contestará por escrito.',
            );
          }
        }}
      />
      {voices && (
        <Field label="Voz" hint="Son las voces de la cuenta de ElevenLabs.">
          <select
            className={INPUT}
            disabled={busy || !on}
            value={config.voiceId ?? ''}
            onChange={(e) => {
              const voiceId = e.target.value;
              void run(() => apiClient.updateWhatsAppConfig(branchId, { voiceId }), 'Voz guardada.');
            }}
          >
            <option value="">Automática</option>
            {voices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
                {v.spanish ? ' (español)' : ''}
              </option>
            ))}
          </select>
        </Field>
      )}
      {problem && <p className="text-sm text-[#8C4300]">{problem}</p>}
    </section>
  );
}
