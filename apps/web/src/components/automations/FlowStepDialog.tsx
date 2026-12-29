'use client';

import { useState } from 'react';
import {
  EMPTY_EMAIL,
  FLOW_LIMITS,
  FLOW_TEST_LABELS,
  FLOW_TRIGGER_LABELS,
  FLOW_VARIABLES,
  type FlowsState,
  type FlowStep,
  type FlowStepKind,
  type FlowTest,
  type FlowTrigger,
  type FlowTriggerKind,
  type FlowWaitUnit,
} from '@mesa-norte/contracts';
import { EmailContentFields, EmailPreview } from '@/components/email/EmailContentFields';
import { useResource } from '@/components/suite/hooks';
import { Field, FormDialog, INPUT, MoneyInput, Notice, Toggle } from '@/components/suite/kit';
import { centsToInput, pesosToCents } from '@/lib/checkout';
import { suiteApi } from '@/lib/suite-api';

const MAX_WAIT: Record<FlowWaitUnit, number> = { minutos: 1440, horas: 720, dias: 180 };
/** El directorio de clientes es uno para todas las sucursales */
const SHARED: readonly FlowTriggerKind[] = ['cliente_nuevo', 'etiqueta', 'cumpleanos', 'sin_volver'];

export function newStep(kind: FlowStepKind): FlowStep {
  const id = `p-${Math.random().toString(36).slice(2, 12)}`;
  switch (kind) {
    case 'esperar':
      return { id, kind, amount: 1, unit: 'dias' };
    case 'whatsapp':
      return { id, kind, text: '', templateName: '', templateLanguage: 'es_MX' };
    case 'correo':
      return { id, kind, content: EMPTY_EMAIL };
    case 'etiqueta':
      return { id, kind, tag: '', action: 'agregar' };
    case 'tarea':
      return { id, kind, title: '', notes: '', urgent: false, dueHours: 24, assigneeId: '' };
    case 'condicion':
      return { id, kind, test: 'compro', tag: '', cents: 0, yes: [], no: [] };
  }
}

function TagInput({
  value,
  tags,
  onChange,
}: {
  value: string;
  tags: string[];
  onChange: (tag: string) => void;
}) {
  return (
    <Field label="Etiqueta" hint="Elige una que ya usas o escribe una nueva.">
      <input
        required
        list="etiquetas-del-directorio"
        maxLength={FLOW_LIMITS.tag}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={INPUT}
      />
      <datalist id="etiquetas-del-directorio">
        {tags.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
    </Field>
  );
}

function Variables({ onAdd }: { onAdd: (text: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span>Agregar dato:</span>
      {FLOW_VARIABLES.map((name) => (
        <button
          key={name}
          type="button"
          onClick={() => onAdd(` {${name}}`)}
          className="min-h-[44px] rounded-lg border border-[#C3CDD2] px-3 text-sm font-semibold"
        >
          {name}
        </button>
      ))}
    </div>
  );
}

export function TriggerDialog({
  trigger,
  once,
  state,
  onSave,
  onClose,
}: {
  trigger: FlowTrigger;
  once: boolean;
  state: FlowsState;
  onSave: (trigger: FlowTrigger, once: boolean) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState(trigger);
  const [min, setMin] = useState(trigger.minCents > 0 ? centsToInput(trigger.minCents) : '');
  const [onlyOnce, setOnlyOnce] = useState(once);
  const edit = (next: Partial<FlowTrigger>) => setForm((prev) => ({ ...prev, ...next }));
  return (
    <FormDialog
      title="Cuándo empieza"
      submitLabel="Aceptar"
      onSubmit={async () => onSave({ ...form, minCents: min ? pesosToCents(min) : 0 }, onlyOnce)}
      onClose={onClose}
    >
      <Field label="El cliente entra cuando…">
        <select
          value={form.kind}
          onChange={(e) => edit({ kind: e.target.value as FlowTriggerKind })}
          className={INPUT}
        >
          {Object.entries(FLOW_TRIGGER_LABELS).map(([kind, label]) => (
            <option key={kind} value={kind}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      {form.kind === 'compra' && (
        <Field
          label="Compra mínima (opcional)"
          hint="Solo cuentan las cuentas en las que se registró al cliente."
        >
          <MoneyInput value={min} onChange={setMin} required={false} />
        </Field>
      )}
      {form.kind === 'etiqueta' && (
        <TagInput value={form.tag} tags={state.tags} onChange={(tag) => edit({ tag })} />
      )}
      {form.kind === 'formulario' && (
        <Field
          label="Formulario"
          hint="Entra quien deja su nombre y teléfono y queda en tu directorio."
        >
          <select
            required
            value={form.formId}
            onChange={(e) => edit({ formId: e.target.value })}
            className={INPUT}
          >
            <option value="">Elige uno</option>
            {state.forms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.title}
              </option>
            ))}
          </select>
        </Field>
      )}
      {form.kind === 'sin_volver' && (
        <Field label="Días sin volver">
          <input
            type="number"
            required
            min={7}
            max={180}
            value={form.days || ''}
            onChange={(e) => edit({ days: Number(e.target.value) })}
            className={INPUT}
          />
        </Field>
      )}
      <Toggle label="Cada cliente entra una sola vez" checked={onlyOnce} onChange={setOnlyOnce} />
      {SHARED.includes(form.kind) && (
        <p className="text-sm text-[#48606A]">
          Si tienes varias sucursales, comparten el directorio de clientes. Enciende este flujo en
          una sola para no escribirle dos veces a la misma persona.
        </p>
      )}
    </FormDialog>
  );
}

export function StepDialog({
  branchId,
  step,
  state,
  onSave,
  onClose,
}: {
  branchId: string;
  step: FlowStep;
  state: FlowsState;
  onSave: (step: FlowStep) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState(step);
  const [cents, setCents] = useState(
    step.kind === 'condicion' && step.cents > 0 ? centsToInput(step.cents) : '',
  );
  const titles: Record<FlowStepKind, string> = {
    esperar: 'Cuánto esperar',
    whatsapp: 'Mensaje de WhatsApp',
    correo: 'Correo',
    etiqueta: 'Etiqueta del cliente',
    tarea: 'Tarea para tu equipo',
    condicion: 'Condición',
  };
  return (
    <FormDialog
      title={titles[form.kind]}
      submitLabel="Aceptar"
      onSubmit={async () =>
        onSave(form.kind === 'condicion' ? { ...form, cents: cents ? pesosToCents(cents) : 0 } : form)
      }
      onClose={onClose}
    >
      {form.kind === 'esperar' && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Cantidad">
            <input
              type="number"
              required
              min={1}
              max={MAX_WAIT[form.unit]}
              value={form.amount || ''}
              onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
              className={INPUT}
            />
          </Field>
          <Field label="Tiempo">
            <select
              value={form.unit}
              onChange={(e) => setForm({ ...form, unit: e.target.value as FlowWaitUnit })}
              className={INPUT}
            >
              <option value="minutos">Minutos</option>
              <option value="horas">Horas</option>
              <option value="dias">Días</option>
            </select>
          </Field>
        </div>
      )}
      {form.kind === 'whatsapp' && (
        <>
          <Field label="Mensaje" hint="Al final se agrega cómo darse de baja respondiendo BAJA.">
            <textarea
              rows={5}
              required
              minLength={3}
              maxLength={FLOW_LIMITS.text}
              value={form.text}
              onChange={(e) => setForm({ ...form, text: e.target.value })}
              className={`${INPUT} h-auto py-2`}
            />
          </Field>
          <Variables onAdd={(text) => setForm({ ...form, text: form.text + text })} />
          {state.whatsapp.usesMeta && (
            <fieldset className="space-y-3 rounded-lg border border-[#DFE5E8] p-3">
              <legend className="px-1 text-sm font-semibold">Plantilla aprobada por Meta</legend>
              <p className="text-sm text-[#48606A]">
                Para escribirle a quien no te ha escrito en 24 horas, Meta pide una plantilla
                aprobada. Créala con estos datos, en este orden: {'{{1}}'} nombre, {'{{2}}'}{' '}
                negocio. Incluye en ella cómo darse de baja respondiendo BAJA.
              </p>
              <div className="grid grid-cols-[1fr_110px] gap-3">
                <Field label="Nombre">
                  <input
                    value={form.templateName}
                    onChange={(e) => setForm({ ...form, templateName: e.target.value })}
                    placeholder="te_extranamos"
                    className={INPUT}
                  />
                </Field>
                <Field label="Idioma">
                  <input
                    value={form.templateLanguage}
                    onChange={(e) => setForm({ ...form, templateLanguage: e.target.value })}
                    className={INPUT}
                  />
                </Field>
              </div>
            </fieldset>
          )}
        </>
      )}
      {form.kind === 'correo' && (
        <EmailFields
          branchId={branchId}
          value={form.content}
          onChange={(content) => setForm({ ...form, content })}
        />
      )}
      {form.kind === 'etiqueta' && (
        <>
          <Field label="Qué hacer">
            <select
              value={form.action}
              onChange={(e) => setForm({ ...form, action: e.target.value as 'agregar' | 'quitar' })}
              className={INPUT}
            >
              <option value="agregar">Poner la etiqueta</option>
              <option value="quitar">Quitar la etiqueta</option>
            </select>
          </Field>
          <TagInput value={form.tag} tags={state.tags} onChange={(tag) => setForm({ ...form, tag })} />
        </>
      )}
      {form.kind === 'tarea' && (
        <>
          <Field label="Qué hay que hacer">
            <input
              required
              minLength={3}
              maxLength={FLOW_LIMITS.taskTitle}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Llamar a {nombre}"
              className={INPUT}
            />
          </Field>
          <Variables
            onAdd={(text) =>
              setForm({ ...form, title: (form.title + text).slice(0, FLOW_LIMITS.taskTitle) })
            }
          />
          <Field label="Notas (opcional)">
            <textarea
              rows={3}
              maxLength={FLOW_LIMITS.taskNotes}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={`${INPUT} h-auto py-2`}
            />
          </Field>
          <Field label="Responsable">
            <select
              value={form.assigneeId}
              onChange={(e) => setForm({ ...form, assigneeId: e.target.value })}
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
          <Field label="Horas para hacerla">
            <input
              type="number"
              required
              min={1}
              max={720}
              value={form.dueHours || ''}
              onChange={(e) => setForm({ ...form, dueHours: Number(e.target.value) })}
              className={INPUT}
            />
          </Field>
          <Toggle
            label="Es urgente"
            checked={form.urgent}
            onChange={(urgent) => setForm({ ...form, urgent })}
          />
        </>
      )}
      {form.kind === 'condicion' && (
        <>
          <Field label="El cliente…">
            <select
              value={form.test}
              onChange={(e) => setForm({ ...form, test: e.target.value as FlowTest })}
              className={INPUT}
            >
              {Object.entries(FLOW_TEST_LABELS).map(([test, label]) => (
                <option key={test} value={test}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          {form.test === 'etiqueta' && (
            <TagInput value={form.tag} tags={state.tags} onChange={(tag) => setForm({ ...form, tag })} />
          )}
          {form.test === 'gasto' && (
            <Field label="Cantidad">
              <MoneyInput value={cents} onChange={setCents} />
            </Field>
          )}
          <p className="text-sm text-[#48606A]">
            Después agrega los pasos de cada camino. Al terminar, los dos continúan con lo que siga
            abajo.
          </p>
        </>
      )}
    </FormDialog>
  );
}

function EmailFields({
  branchId,
  value,
  onChange,
}: {
  branchId: string;
  value: Extract<FlowStep, { kind: 'correo' }>['content'];
  onChange: (content: Extract<FlowStep, { kind: 'correo' }>['content']) => void;
}) {
  const { data, error, reload } = useResource(branchId, () => suiteApi.email(branchId));
  if (!data) {
    return error ? (
      <Notice kind="error">{error}</Notice>
    ) : (
      <p className="p-4 text-center text-sm text-[#48606A]">Cargando…</p>
    );
  }
  return (
    <>
      <EmailContentFields
        branchId={branchId}
        source={data}
        value={value}
        onChange={onChange}
        onReload={reload}
      />
      <details>
        <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-[#134B9A]">
          Ver cómo queda
        </summary>
        <EmailPreview content={value} state={data} />
      </details>
    </>
  );
}
