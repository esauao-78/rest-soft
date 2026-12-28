'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  AUTOMATION_RECIPES,
  AUTOMATION_RUN_LABELS,
  type AutomationLimits,
  type AutomationRecipe,
  type AutomationRun,
  type AutomationsState,
  type AutomationSettings,
  type UpdateAutomationsInput,
} from '@mesa-norte/contracts';
import {
  Badge,
  BUTTON,
  DataTable,
  Field,
  FormDialog,
  INPUT,
  Notice,
  Tabs,
  type Column,
} from '@/components/suite/kit';
import { useResource, useUrlTab } from '@/components/suite/hooks';
import { suiteApi } from '@/lib/suite-api';

const GROUPS: ReadonlyArray<readonly [AutomationRecipe['group'], string]> = [
  ['reservas', 'Reservas'],
  ['clientes', 'Que los clientes regresen'],
  ['equipo', 'Tu equipo'],
];

const SAMPLE: Record<string, string> = {
  nombre: 'Lupita',
  negocio: 'tu restaurante',
  fecha: 'viernes, 15 de enero',
  hora: '20:00',
  personas: '4 personas',
  premio: 'Postre gratis',
  puntos: '120',
  enlace: 'https://g.page/r/tu-restaurante/review',
};

const RUN_TONE = { hecho: 'ok', omitido: 'warn', fallido: 'error', enviando: 'info' } as const;
const recipeName = (key: string) => AUTOMATION_RECIPES.find((r) => r.key === key)?.name ?? key;
const whenText = (iso: string) =>
  new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });

/** Con Meta, estos mensajes necesitan plantilla para quien no ha escrito en 24 horas */
const usesTemplate = (recipe: AutomationRecipe) =>
  recipe.defaultText !== '' && recipe.key !== 'reserva_confirmacion';

/** Lo que impide que una receta encendida funcione del todo */
function problemOf(recipe: AutomationRecipe, state: AutomationsState): string | null {
  if (!state.recipes[recipe.key].enabled || recipe.task || !state.connected) return null;
  if (recipe.key === 'reserva_respuestas' && !state.recipes.reserva_recordatorio.enabled) {
    return 'Enciende también «Recordar la reserva»: ahí se le ofrecen las opciones 1, 2 y 3.';
  }
  if (state.usesMeta && usesTemplate(recipe) && !state.recipes[recipe.key].templateName) {
    return 'Sin plantilla de Meta solo llega a quien escribió en las últimas 24 horas.';
  }
  return null;
}

export function AutomationsPanel({ branchId }: { branchId: string }) {
  const loaded = useResource(branchId, () => suiteApi.automations(branchId));
  const [saved, setSaved] = useState<AutomationsState | null>(null);
  const [tab, setTab] = useUrlTab(['recetas', 'historial'] as const, 'recetas');
  const [adjusting, setAdjusting] = useState<AutomationRecipe | null>(null);
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const state = saved ?? loaded.data;

  if (!state) {
    return loaded.error ? (
      <Notice kind="error">{loaded.error}</Notice>
    ) : (
      <p className="p-8 text-center text-sm text-[#48606A]">Cargando automatizaciones…</p>
    );
  }

  const save = async (input: UpdateAutomationsInput) =>
    setSaved(await suiteApi.updateAutomations(branchId, input));
  const act = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
      setMessage({ kind: 'ok', text: done });
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'No se pudo guardar.' });
    } finally {
      setBusy(false);
    }
  };

  const columns: Array<Column<AutomationRun>> = [
    { label: 'Cliente', value: (r) => r.customerName },
    { label: 'Automatización', value: (r) => recipeName(r.recipe), wide: true },
    { label: 'Fecha', value: (r) => whenText(r.at) },
    {
      label: 'Resultado',
      value: (r) => AUTOMATION_RUN_LABELS[r.status],
      render: (r) => (
        <div className="space-y-1">
          <Badge tone={RUN_TONE[r.status]}>{AUTOMATION_RUN_LABELS[r.status]}</Badge>
          {r.detail && <p className="max-w-xs text-xs text-[#48606A]">{r.detail}</p>}
          {r.status === 'fallido' && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void act(
                  async () => setSaved(await suiteApi.retryAutomation(branchId, r.id)),
                  'Se volvió a intentar. Revisa el resultado en la lista.',
                )
              }
              className="min-h-[44px] text-sm font-semibold text-[#134B9A] underline"
            >
              Reintentar
            </button>
          )}
        </div>
      ),
    },
    {
      label: 'Mensaje',
      value: (r) => r.text,
      render: (r) => <p className="max-w-md whitespace-pre-line">{r.text}</p>,
      wide: true,
    },
  ];

  return (
    <div className="space-y-4">
      {!state.whatsappIncluded ? (
        <Notice kind="warn">
          Tu plan no incluye WhatsApp. Las recetas que escriben a clientes no enviarán nada; la
          confirmación de reservas y las tareas sí funcionan.{' '}
          <Link href="/administracion/suscripcion" className="font-semibold underline">
            Ver planes
          </Link>
        </Notice>
      ) : (
        !state.connected && (
          <Notice kind="warn">
            WhatsApp no está conectado. Puedes dejar listas tus recetas, pero no se enviará nada.{' '}
            <Link href="/operacion/whatsapp-ia" className="font-semibold underline">
              Conectar WhatsApp
            </Link>
          </Notice>
        )
      )}
      {message && (
        <Notice kind={message.kind} onClose={() => setMessage(null)}>
          {message.text}
        </Notice>
      )}
      <Tabs
        label="Secciones"
        value={tab}
        onChange={(next) => {
          setTab(next);
          setSaved(null);
          void loaded.reload();
        }}
        tabs={[
          ['recetas', 'Automatizaciones'],
          ['historial', 'Historial'],
        ]}
      />
      {tab === 'historial' ? (
        <DataTable
          rows={state.runs}
          columns={columns}
          rowKey={(r) => r.id}
          loading={loaded.loading}
          empty="Aquí verás cada mensaje enviado y, si alguno no salió, el motivo."
        />
      ) : (
        <>
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
            <p className="text-sm">
              Se escribe de {state.limits.fromHour}:00 a {state.limits.toHour}:00. Promociones: hasta{' '}
              {state.limits.promosPerDay} al día y una por cliente cada {state.limits.restDays} días.
            </p>
            <button type="button" onClick={() => setLimitsOpen(true)} className={BUTTON.plain}>
              Cambiar límites
            </button>
          </section>
          {GROUPS.map(([group, title]) => (
            <section key={group} className="space-y-2">
              <h2 className="text-base font-bold">{title}</h2>
              {group === 'clientes' && (
                <p className="max-w-3xl text-sm text-[#48606A]">
                  Solo se envían a clientes que aceptaron promociones, y cada mensaje explica cómo
                  darse de baja.
                  {!state.usesMeta &&
                    state.connected &&
                    ' Con la conexión por QR, enviar muchas promociones puede hacer que WhatsApp suspenda tu número.'}
                </p>
              )}
              <ul className="divide-y divide-[#EDF1F3] rounded-xl border border-[#DFE5E8] bg-white">
                {AUTOMATION_RECIPES.filter((r) => r.group === group).map((recipe) => {
                  const settings = state.recipes[recipe.key];
                  const problem = problemOf(recipe, state);
                  return (
                    <li
                      key={recipe.key}
                      className="flex flex-wrap items-center justify-between gap-3 p-4"
                    >
                      <div className="min-w-0 flex-1 basis-60">
                        <p className="text-sm font-semibold">{recipe.name}</p>
                        <p className="text-sm text-[#48606A]">
                          {recipe.description}
                          {recipe.amount && ` Ahora: ${settings.amount} ${recipe.amount.unit}.`}
                        </p>
                        {problem && <p className="mt-1 text-sm text-[#8C4300]">{problem}</p>}
                      </div>
                      <div className="flex items-center gap-2">
                        {(recipe.defaultText || recipe.amount || recipe.task) && (
                          <button
                            type="button"
                            onClick={() => setAdjusting(recipe)}
                            aria-label={`Ajustar: ${recipe.name}`}
                            className={BUTTON.plain}
                          >
                            Ajustar
                          </button>
                        )}
                        <Switch
                          label={recipe.name}
                          checked={settings.enabled}
                          disabled={busy}
                          onChange={(enabled) =>
                            void act(
                              () => save({ recipe: recipe.key, settings: { enabled } }),
                              `«${recipe.name}» quedó ${enabled ? 'encendida' : 'apagada'}.`,
                            )
                          }
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </>
      )}
      {adjusting && (
        <RecipeDialog
          recipe={adjusting}
          state={state}
          onSave={async (settings) => {
            await save({ recipe: adjusting.key, settings });
            setMessage({ kind: 'ok', text: `«${adjusting.name}» se guardó.` });
          }}
          onClose={() => setAdjusting(null)}
        />
      )}
      {limitsOpen && (
        <LimitsDialog
          limits={state.limits}
          onSave={async (limits) => {
            await save({ limits });
            setMessage({ kind: 'ok', text: 'Límites guardados.' });
          }}
          onClose={() => setLimitsOpen(false)}
        />
      )}
    </div>
  );
}

function Switch({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex min-h-[44px] w-[124px] items-center justify-end gap-2 text-sm font-semibold disabled:opacity-50"
    >
      {checked ? 'Activa' : 'Apagada'}
      <span
        aria-hidden="true"
        className={`flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 ${
          checked ? 'justify-end bg-[#0B6640]' : 'justify-start bg-[#7B8E97]'
        }`}
      >
        <span className="h-5 w-5 rounded-full bg-white" />
      </span>
    </button>
  );
}

function RecipeDialog({
  recipe,
  state,
  onSave,
  onClose,
}: {
  recipe: AutomationRecipe;
  state: AutomationsState;
  onSave: (settings: Partial<AutomationSettings>) => Promise<void>;
  onClose: () => void;
}) {
  const current = state.recipes[recipe.key];
  const [amount, setAmount] = useState(String(current.amount));
  const [text, setText] = useState(current.text);
  const [templateName, setTemplateName] = useState(current.templateName);
  const [templateLanguage, setTemplateLanguage] = useState(current.templateLanguage);
  const [assigneeId, setAssigneeId] = useState(current.assigneeId);

  return (
    <FormDialog
      title={recipe.name}
      submitLabel="Guardar"
      onSubmit={() =>
        onSave({
          ...(recipe.amount ? { amount: Number(amount) } : {}),
          ...(recipe.defaultText ? { text } : {}),
          ...(state.usesMeta && usesTemplate(recipe) ? { templateName, templateLanguage } : {}),
          ...(recipe.task ? { assigneeId } : {}),
        })
      }
      onClose={onClose}
    >
      {recipe.amount && (
        <Field label={recipe.amount.label}>
          <input
            type="number"
            required
            min={recipe.amount.min}
            max={recipe.amount.max}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={INPUT}
          />
        </Field>
      )}
      {recipe.defaultText && (
        <>
          <Field label="Mensaje">
            <textarea
              rows={5}
              required
              maxLength={900}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className={`${INPUT} h-auto py-2`}
            />
          </Field>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>Agregar dato:</span>
            {recipe.variables.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => setText((prev) => `${prev} {${name}}`)}
                className="min-h-[44px] rounded-lg border border-[#C3CDD2] px-3 text-sm font-semibold"
              >
                {name}
              </button>
            ))}
            {text !== recipe.defaultText && (
              <button
                type="button"
                onClick={() => setText(recipe.defaultText)}
                className="min-h-[44px] px-2 text-sm font-semibold text-[#134B9A] underline"
              >
                Usar el texto original
              </button>
            )}
          </div>
          <div className="text-sm">
            <p className="font-semibold">Así lo verá el cliente</p>
            <p className="mt-1 whitespace-pre-line rounded-lg bg-[#E8F7F0] p-3">
              {text.replace(/\{(\w+)\}/g, (all, name: string) => SAMPLE[name] ?? all)}
              {recipe.promo && '\n\nResponde BAJA para no recibir promociones.'}
              {recipe.key === 'reserva_recordatorio' &&
                state.recipes.reserva_respuestas.enabled &&
                '\n\nResponde:\n1 para confirmar\n2 para cambiarla\n3 para cancelarla'}
            </p>
          </div>
        </>
      )}
      {state.usesMeta && recipe.key === 'reserva_confirmacion' && (
        <p className="text-sm text-[#48606A]">
          Si el cliente no ha escrito en 24 horas se usa la plantilla de confirmación que
          configuraste en{' '}
          <Link href="/operacion/whatsapp-ia" className="font-semibold underline">
            WhatsApp e IA
          </Link>
          , con el texto que aprobó Meta.
        </p>
      )}
      {state.usesMeta && usesTemplate(recipe) && (
        <fieldset className="space-y-3 rounded-lg border border-[#DFE5E8] p-3">
          <legend className="px-1 text-sm font-semibold">Plantilla aprobada por Meta</legend>
          <p className="text-sm text-[#48606A]">
            Para escribirle a quien no te ha escrito en 24 horas, Meta pide una plantilla aprobada.
            Créala con estos datos, en este orden:{' '}
            {recipe.variables.map((name, i) => `{{${i + 1}}} ${name}`).join(', ')}.
            {recipe.promo && ' Incluye en ella cómo darse de baja respondiendo BAJA.'}
            {recipe.key === 'reserva_recordatorio' &&
              ' Incluye las opciones 1 confirmar, 2 cambiar y 3 cancelar.'}
          </p>
          <div className="grid grid-cols-[1fr_110px] gap-3">
            <Field label="Nombre">
              <input
                type="text"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder="recordatorio_reserva"
                className={INPUT}
              />
            </Field>
            <Field label="Idioma">
              <input
                type="text"
                value={templateLanguage}
                onChange={(e) => setTemplateLanguage(e.target.value)}
                className={INPUT}
              />
            </Field>
          </div>
        </fieldset>
      )}
      {recipe.task && (
        <Field label="Responsable de la tarea">
          <select
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value)}
            className={INPUT}
          >
            <option value="">Cualquiera del equipo</option>
            {state.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
      )}
    </FormDialog>
  );
}

function LimitsDialog({
  limits,
  onSave,
  onClose,
}: {
  limits: AutomationLimits;
  onSave: (limits: AutomationLimits) => Promise<void>;
  onClose: () => void;
}) {
  const [form, setForm] = useState({
    fromHour: String(limits.fromHour),
    toHour: String(limits.toHour),
    promosPerDay: String(limits.promosPerDay),
    restDays: String(limits.restDays),
  });
  const hours = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
  const select = (key: 'fromHour' | 'toHour', label: string, options: string[]) => (
    <Field label={label}>
      <select
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        className={INPUT}
      >
        {options.map((h) => (
          <option key={h} value={h}>
            {h.padStart(2, '0')}:00
          </option>
        ))}
      </select>
    </Field>
  );
  return (
    <FormDialog
      title="Límites de envío"
      submitLabel="Guardar límites"
      onSubmit={() =>
        onSave({
          fromHour: Number(form.fromHour),
          toHour: Number(form.toHour),
          promosPerDay: Number(form.promosPerDay),
          restDays: Number(form.restDays),
        })
      }
      onClose={onClose}
    >
      <p className="text-sm text-[#48606A]">
        El horario aplica a recordatorios y promociones. Si un recordatorio cae fuera, se adelanta.
        Las respuestas y los avisos de cambios salen al momento.
      </p>
      <div className="grid grid-cols-2 gap-3">
        {select('fromHour', 'Escribir desde', hours(0, 23))}
        {select('toHour', 'Hasta', hours(1, 24))}
      </div>
      <Field label="Promociones por día" hint="Entre todas las automatizaciones de esta sucursal.">
        <input
          type="number"
          required
          min={0}
          max={500}
          value={form.promosPerDay}
          onChange={(e) => setForm({ ...form, promosPerDay: e.target.value })}
          className={INPUT}
        />
      </Field>
      <Field label="Días de descanso por cliente" hint="Tiempo mínimo entre dos promociones.">
        <input
          type="number"
          required
          min={1}
          max={90}
          value={form.restDays}
          onChange={(e) => setForm({ ...form, restDays: e.target.value })}
          className={INPUT}
        />
      </Field>
    </FormDialog>
  );
}
