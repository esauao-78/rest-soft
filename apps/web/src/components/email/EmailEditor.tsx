'use client';

import { useState } from 'react';
import {
  EMAIL_LIMITS,
  EMAIL_SEGMENT_LABELS,
  EMPTY_EMAIL,
  type EmailCampaignSummary,
  type EmailSegment,
  type EmailState,
} from '@mesa-norte/contracts';
import { DateInputMx } from '@/components/common/DateInputMx';
import { EmailContentFields, EmailPreview } from '@/components/email/EmailContentFields';
import { BUTTON, Field, FormDialog, INPUT, Notice, Tabs } from '@/components/suite/kit';
import { suiteApi } from '@/lib/suite-api';

const CARD = 'space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-4';
const people = (n: number) => `${n} ${n === 1 ? 'cliente' : 'clientes'}`;

export function EmailEditor({
  branchId,
  state,
  campaign,
  copy,
  onReload,
  onDone,
  onCancel,
}: {
  branchId: string;
  state: EmailState;
  campaign: EmailCampaignSummary | null;
  /** Correo del que se parte para hacer uno nuevo */
  copy: EmailCampaignSummary | null;
  onReload: () => Promise<unknown>;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const from = campaign ?? copy;
  const [id, setId] = useState(campaign?.id ?? null);
  const [name, setName] = useState(campaign?.name ?? '');
  const [content, setContent] = useState(from?.content ?? EMPTY_EMAIL);
  const [segment, setSegment] = useState<EmailSegment>(from?.audience.segment ?? 'todos');
  const [tag, setTag] = useState(from?.audience.tag ?? '');
  const [view, setView] = useState<'editar' | 'vista'>('editar');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [sending, setSending] = useState<number | null>(null);

  const save = async () => {
    const saved = await suiteApi.saveEmailCampaign(branchId, id, {
      name,
      content,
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

  return (
    <div className="space-y-4">
      <div className="lg:hidden">
        <Tabs
          label="Edición"
          value={view}
          onChange={setView}
          tabs={[
            ['editar', 'Editar'],
            ['vista', 'Vista previa'],
          ]}
        />
      </div>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_440px] lg:items-start lg:gap-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => setSending((await save()).reach));
          }}
          className={`space-y-4 ${view === 'vista' ? 'hidden lg:block' : ''}`}
        >
          <section className={CARD}>
            <h2 className="text-base font-bold">A quién</h2>
            <Field label="Clientes" hint="Solo cuentan los que aceptaron recibir promociones por correo.">
              <select
                value={segment}
                onChange={(e) => setSegment(e.target.value as EmailSegment)}
                className={INPUT}
              >
                {(Object.keys(EMAIL_SEGMENT_LABELS) as EmailSegment[]).map((key) => (
                  <option key={key} value={key}>
                    {EMAIL_SEGMENT_LABELS[key]}: {state.reach[key]}
                  </option>
                ))}
              </select>
            </Field>
            {(state.tags.length > 0 || tag) && (
              <Field label="Con la etiqueta (opcional)">
                <select value={tag} onChange={(e) => setTag(e.target.value)} className={INPUT}>
                  <option value="">Cualquiera</option>
                  {tag && !state.tags.some((t) => t.tag === tag) && (
                    <option value={tag}>{tag}</option>
                  )}
                  {state.tags.map((t) => (
                    <option key={t.tag} value={t.tag}>
                      {t.tag}: {t.count}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </section>
          <section className={CARD}>
            <h2 className="text-base font-bold">El correo</h2>
            <EmailContentFields
              branchId={branchId}
              source={state}
              value={content}
              onChange={setContent}
              onReload={onReload}
            />
            <Field label="Nombre para tu lista (opcional)" hint="Solo lo ves tú. Vacío = el asunto.">
              <input
                maxLength={EMAIL_LIMITS.name}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={INPUT}
              />
            </Field>
          </section>
          <section className={CARD}>
            {!state.connection && (
              <Notice kind="warn">
                Puedes guardar el borrador. Para enviarlo, primero conecta Mailjet en la pestaña Conexión.
              </Notice>
            )}
            {message && <Notice kind={message.kind}>{message.text}</Notice>}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy || !state.connection} className={BUTTON.primary}>
                {busy ? 'Un momento…' : 'Revisar y enviar'}
              </button>
              <button
                type="button"
                disabled={busy || !state.connection}
                onClick={() => setTesting(true)}
                className={BUTTON.plain}
              >
                Enviar prueba
              </button>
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
        <section
          aria-label="Vista previa"
          className={`lg:sticky lg:top-4 ${view === 'editar' ? 'hidden lg:block' : ''}`}
        >
          <EmailPreview content={content} state={state} />
        </section>
      </div>
      {testing && (
        <TestDialog
          onSend={async (to) => {
            await suiteApi.testEmail(branchId, content, to);
            setMessage({ kind: 'ok', text: `Prueba enviada a ${to}. Revisa también la carpeta de no deseados.` });
          }}
          onClose={() => setTesting(false)}
        />
      )}
      {sending !== null && (
        <SendDialog
          reach={sending}
          today={state.today}
          onSend={async (scheduledFor) => {
            await suiteApi.launchEmailCampaign(branchId, id!, scheduledFor);
            onDone(scheduledFor ? 'El correo quedó programado.' : `El correo va en camino a ${people(sending)}.`);
          }}
          onClose={() => setSending(null)}
        />
      )}
    </div>
  );
}

function TestDialog({ onSend, onClose }: { onSend: (to: string) => Promise<void>; onClose: () => void }) {
  const [to, setTo] = useState('');
  return (
    <FormDialog title="Enviar prueba" submitLabel="Enviar prueba" onSubmit={() => onSend(to)} onClose={onClose}>
      <Field label="Tu correo">
        <input
          type="email"
          required
          autoComplete="email"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className={INPUT}
        />
      </Field>
    </FormDialog>
  );
}

function SendDialog({
  reach,
  today,
  onSend,
  onClose,
}: {
  reach: number;
  today: string;
  onSend: (scheduledFor: string | null) => Promise<void>;
  onClose: () => void;
}) {
  const [later, setLater] = useState(false);
  const [date, setDate] = useState(today);
  const [time, setTime] = useState('10:00');
  return (
    <FormDialog
      title={`Enviar a ${people(reach)}`}
      submitLabel={later ? 'Programar envío' : 'Enviar ahora'}
      onSubmit={() => onSend(later ? `${date}T${time}` : null)}
      onClose={onClose}
    >
      {reach === 0 && (
        <Notice kind="warn">
          Ningún cliente de este grupo acepta correos. El permiso se marca en su ficha, o lo dan ellos
          mismos en tus formularios.
        </Notice>
      )}
      <fieldset className="space-y-1">
        <legend className="text-sm font-semibold">Cuándo</legend>
        {(
          [
            [false, 'Ahora'],
            [true, 'Otro día u hora'],
          ] as const
        ).map(([value, label]) => (
          <label key={label} className="flex min-h-[44px] items-center gap-2 text-sm">
            <input
              type="radio"
              name="cuando"
              checked={later === value}
              onChange={() => setLater(value)}
              className="h-5 w-5 accent-[#103D40]"
            />
            {label}
          </label>
        ))}
      </fieldset>
      {later ? (
        <div className="grid grid-cols-[1fr_130px] gap-3">
          <div className="text-sm font-semibold">
            Día
            <DateInputMx title="Día del envío" value={date} onChange={setDate} className="mt-1 min-h-[44px]" />
          </div>
          <Field label="Hora">
            <input
              type="time"
              required
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className={INPUT}
            />
          </Field>
        </div>
      ) : (
        <p className="text-sm text-[#48606A]">Un correo enviado ya no se puede recuperar.</p>
      )}
    </FormDialog>
  );
}
