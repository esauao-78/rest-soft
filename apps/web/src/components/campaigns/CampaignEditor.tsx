'use client';

import { useRef, useState } from 'react';
import {
  CAMPAIGN_CHANNEL_LABELS,
  CAMPAIGN_LIMITS,
  CAMPAIGN_VARIABLES,
  EMAIL_SEGMENT_LABELS,
  renderCampaign,
  type CampaignChannel,
  type CampaignReach,
  type CampaignsState,
  type EmailSegment,
  type MessageCampaignSummary,
} from '@mesa-norte/contracts';
import { BUTTON, Field, FormDialog, INPUT, Notice } from '@/components/suite/kit';
import { SendDialog } from '@/components/suite/SendDialog';
import { suiteApi } from '@/lib/suite-api';

const CARD = 'space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-4';
const people = (n: number) => `${n} ${n === 1 ? 'persona' : 'personas'}`;
const segmentLabel = (key: EmailSegment) =>
  key === 'todos' ? 'Todos los que aceptan WhatsApp' : EMAIL_SEGMENT_LABELS[key];

export function CampaignEditor({
  branchId,
  state,
  campaign,
  copy,
  onDone,
  onCancel,
}: {
  branchId: string;
  state: CampaignsState;
  campaign: MessageCampaignSummary | null;
  /** Campaña de la que se parte para hacer una nueva */
  copy: MessageCampaignSummary | null;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const from = campaign ?? copy;
  const [id, setId] = useState(campaign?.id ?? null);
  const [channel, setChannel] = useState<CampaignChannel>(from?.channel ?? 'whatsapp');
  const [name, setName] = useState(campaign?.name ?? '');
  const [text, setText] = useState(from?.text ?? '');
  const [path, setPath] = useState(from?.link?.path ?? '');
  const [templateName, setTemplateName] = useState(from?.templateName ?? '');
  const [templateLanguage, setTemplateLanguage] = useState(from?.templateLanguage ?? 'es_MX');
  const [segment, setSegment] = useState<EmailSegment>(from?.audience.segment ?? 'todos');
  const [tag, setTag] = useState(from?.audience.tag ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [reach, setReach] = useState<CampaignReach | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const whatsapp = channel === 'whatsapp';
  const meta = whatsapp && state.whatsapp.usesMeta;
  const connected = whatsapp
    ? state.whatsapp.connected && state.whatsapp.included
    : state.connections[channel];
  const knownPath = path === '' || state.pages.some((p) => p.path === path);

  const save = async () => {
    const saved = await suiteApi.saveCampaign(branchId, id, {
      channel,
      name,
      text,
      path,
      templateName: meta ? templateName.trim() : '',
      templateLanguage: templateLanguage.trim(),
      audience: { segment, tag },
    });
    setId(saved.campaign.id);
    setName(saved.campaign.name);
    return saved;
  };
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await task();
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'No se pudo guardar. Intenta de nuevo.',
      });
    } finally {
      setBusy(false);
    }
  };
  const insert = (variable: string) => {
    const el = textRef.current;
    const at = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? at;
    setText(`${text.slice(0, at)}{${variable}}${text.slice(end)}`);
    el?.focus();
  };
  const preview = `${renderCampaign(text || 'Escribe tu mensaje.', {
    nombre: 'Lupita',
    negocio: state.business,
    enlace: path ? `${typeof window === 'undefined' ? '' : window.location.origin}/l/…` : '',
  })}\n\n${whatsapp ? 'Responde' : 'Escribe'} BAJA para no recibir promociones.`;

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => setReach((await save()).reach));
        }}
        className="space-y-4"
      >
        <section className={CARD}>
          <h2 className="text-base font-bold">Por dónde y a quién</h2>
          <fieldset>
            <legend className="text-sm font-semibold">Enviar por</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {(Object.keys(CAMPAIGN_CHANNEL_LABELS) as CampaignChannel[]).map((key) => (
                <label
                  key={key}
                  className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-semibold ${
                    channel === key ? 'border-[#103D40] bg-[#E9F1F1]' : 'border-[#C3CDD2] bg-white'
                  }`}
                >
                  <input
                    type="radio"
                    name="canal"
                    checked={channel === key}
                    onChange={() => setChannel(key)}
                    className="h-5 w-5 accent-[#103D40]"
                  />
                  {CAMPAIGN_CHANNEL_LABELS[key]}
                </label>
              ))}
            </div>
          </fieldset>
          {whatsapp ? (
            <>
              <Field label="Clientes" hint="Solo cuentan los que aceptaron promociones por WhatsApp.">
                <select
                  value={segment}
                  onChange={(e) => setSegment(e.target.value as EmailSegment)}
                  className={INPUT}
                >
                  {(Object.keys(EMAIL_SEGMENT_LABELS) as EmailSegment[]).map((key) => (
                    <option key={key} value={key}>
                      {segmentLabel(key)}: {state.reach[key]}
                    </option>
                  ))}
                </select>
              </Field>
              {(state.tags.length > 0 || tag) && (
                <Field label="Con la etiqueta (opcional)">
                  <select value={tag} onChange={(e) => setTag(e.target.value)} className={INPUT}>
                    <option value="">Cualquiera</option>
                    {tag && !state.tags.some((t) => t.tag === tag) && <option value={tag}>{tag}</option>}
                    {state.tags.map((t) => (
                      <option key={t.tag} value={t.tag}>
                        {t.tag}: {t.count}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {state.whatsapp.connected && !state.whatsapp.usesMeta && (
                <Notice kind="warn">
                  Tu WhatsApp está conectado con código QR. Mandar promociones así puede hacer que
                  WhatsApp bloquee tu número. Para cuidarlo salen hasta {CAMPAIGN_LIMITS.qrPerDay} al
                  día, de a poco. Para listas grandes conecta la API oficial de Meta.
                </Notice>
              )}
            </>
          ) : (
            <Notice kind="warn">
              Meta solo permite mandar promociones a quien te escribió en las últimas 24 horas. Ahora
              son {people(state.socialReach[channel])}. Para llegar a más gente crea un enlace y
              publícalo en tus historias.
            </Notice>
          )}
        </section>

        <section className={CARD}>
          <h2 className="text-base font-bold">El mensaje</h2>
          <Field label="Texto">
            <textarea
              ref={textRef}
              required
              rows={6}
              maxLength={CAMPAIGN_LIMITS.text}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className={`${INPUT} h-auto py-2`}
            />
          </Field>
          <div className="flex flex-wrap items-center gap-2 text-sm text-[#48606A]">
            Agregar:
            {CAMPAIGN_VARIABLES.filter((v) => v !== 'enlace' || path).map((v) => (
              <button key={v} type="button" onClick={() => insert(v)} className={BUTTON.plain}>
                {v}
              </button>
            ))}
          </div>
          <Field
            label="Página que abre el enlace (opcional)"
            hint="Con un enlace sabrás cuántos lo abrieron y cuánto compraron."
          >
            <select value={path} onChange={(e) => setPath(e.target.value)} className={INPUT}>
              <option value="">Sin enlace</option>
              {!knownPath && <option value={path}>Página que ya no está publicada</option>}
              {state.pages.map((p) => (
                <option key={p.path} value={p.path}>
                  {p.title}
                </option>
              ))}
            </select>
          </Field>
          {meta && (
            <fieldset className="space-y-3 rounded-lg border border-[#DFE5E8] p-3">
              <legend className="px-1 text-sm font-semibold">Plantilla aprobada por Meta</legend>
              <p className="text-sm text-[#48606A]">
                Sin plantilla, el mensaje solo llega a quien te escribió en las últimas 24 horas. Con
                plantilla, todos reciben el texto que te aprobó Meta. Debe llevar{' '}
                {path ? 'tres datos: nombre, negocio y enlace' : 'dos datos: nombre y negocio'}, en ese
                orden.
              </p>
              <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
                <Field label="Nombre de la plantilla">
                  <input
                    value={templateName}
                    onChange={(e) => setTemplateName(e.target.value)}
                    placeholder="promo_fin_de_semana"
                    className={INPUT}
                  />
                </Field>
                <Field label="Idioma">
                  <input
                    value={templateLanguage}
                    onChange={(e) => setTemplateLanguage(e.target.value)}
                    className={INPUT}
                  />
                </Field>
              </div>
            </fieldset>
          )}
          <Field label="Nombre para tu lista (opcional)" hint="Solo lo ves tú.">
            <input
              maxLength={CAMPAIGN_LIMITS.name}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={INPUT}
            />
          </Field>
        </section>

        <section className={CARD}>
          {!connected && (
            <Notice kind="warn">
              {whatsapp && !state.whatsapp.included
                ? 'Tu plan no incluye WhatsApp. Puedes guardar el borrador.'
                : `Puedes guardar el borrador. Para enviarlo, primero conecta ${CAMPAIGN_CHANNEL_LABELS[channel]}${
                    whatsapp ? ' en WhatsApp e IA' : ' en su pestaña'
                  }.`}
            </Notice>
          )}
          {message && <Notice kind={message.kind}>{message.text}</Notice>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !connected} className={BUTTON.primary}>
              {busy ? 'Un momento…' : 'Revisar y enviar'}
            </button>
            {whatsapp && (
              <button
                type="button"
                disabled={busy || !connected}
                onClick={() => void run(async () => {
                  await save();
                  setTesting(true);
                })}
                className={BUTTON.plain}
              >
                Enviar prueba
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const { campaign: saved } = await save();
                  onDone(`«${saved.name}» quedó como borrador.`);
                })
              }
              className={BUTTON.plain}
            >
              Guardar borrador
            </button>
            <button type="button" onClick={onCancel} className={BUTTON.plain}>
              Cancelar
            </button>
          </div>
        </section>
      </form>

      <section aria-label="Vista previa" className="mt-4 lg:sticky lg:top-4 lg:mt-0">
        <h2 className="mb-2 text-sm font-semibold">Así se verá</h2>
        <div className="rounded-xl bg-[#E4EAE6] p-4">
          <p className="ml-auto max-w-[90%] whitespace-pre-wrap break-words rounded-xl rounded-tr-sm bg-white p-3 text-sm">
            {preview}
          </p>
        </div>
        {meta && templateName && (
          <p className="mt-2 text-sm text-[#48606A]">
            Con la plantilla «{templateName}» llegará el texto aprobado en Meta, no este.
          </p>
        )}
      </section>

      {testing && (
        <TestDialog
          onSend={async (phone) => {
            await suiteApi.testCampaign(branchId, id!, phone);
            setMessage({ kind: 'ok', text: `Prueba enviada a ${phone}.` });
          }}
          onClose={() => setTesting(false)}
        />
      )}
      {reach && (
        <SendDialog
          title={`Enviar a ${people(reach.ready)}`}
          note={`Un mensaje enviado ya no se puede recuperar. Salen entre las ${state.limits.fromHour}:00 y las ${state.limits.toHour}:00.`}
          today={state.today}
          onSend={async (scheduledFor) => {
            await suiteApi.launchCampaign(branchId, id!, scheduledFor);
            onDone(
              scheduledFor
                ? 'La campaña quedó programada.'
                : `La campaña va en camino a ${people(reach.ready)}.`,
            );
          }}
          onClose={() => setReach(null)}
        >
          <Excluded reach={reach} restDays={state.limits.restDays} />
          {!whatsapp && (
            <p className="text-sm text-[#48606A]">
              Si la programas, se enviará a quien te haya escrito en las 24 horas anteriores a ese
              momento.
            </p>
          )}
        </SendDialog>
      )}
    </div>
  );
}

function Excluded({ reach, restDays }: { reach: CampaignReach; restDays: number }) {
  const reasons = (
    [
      [reach.needTemplate, 'no te han escrito en 24 horas y falta una plantilla de Meta'],
      [reach.resting, `ya recibieron una promoción en los últimos ${restDays} días`],
      [reach.attended, 'están hablando con tu equipo'],
    ] as const
  ).filter(([count]) => count > 0);
  if (reasons.length === 0) {
    return reach.ready === 0 ? (
      <Notice kind="warn">Por ahora no hay nadie a quien se le pueda enviar.</Notice>
    ) : null;
  }
  return (
    <Notice kind="warn">
      No les llegará a:
      <ul className="mt-1 list-disc pl-5">
        {reasons.map(([count, reason]) => (
          <li key={reason}>
            {people(count)}: {reason}.
          </li>
        ))}
      </ul>
    </Notice>
  );
}

function TestDialog({
  onSend,
  onClose,
}: {
  onSend: (phone: string) => Promise<void>;
  onClose: () => void;
}) {
  const [phone, setPhone] = useState('');
  return (
    <FormDialog
      title="Enviar prueba"
      submitLabel="Enviar prueba"
      onSubmit={() => onSend(phone)}
      onClose={onClose}
    >
      <Field label="Tu WhatsApp" hint="10 dígitos. No uses el mismo número del negocio.">
        <input
          type="tel"
          required
          autoComplete="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className={INPUT}
        />
      </Field>
    </FormDialog>
  );
}
