'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Clock,
  GitBranch,
  ListTodo,
  Mail,
  MessageCircle,
  Play,
  Plus,
  Tag,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import {
  allFlowSteps,
  EMPTY_TRIGGER,
  FLOW_LIMITS,
  FLOW_STEP_LABELS,
  type FlowsState,
  type FlowStep,
  type FlowStepKind,
  type FlowSummary,
  type FlowTemplate,
} from '@mesa-norte/contracts';
import { countOf, describeStep, describeTrigger, problemOf } from '@/components/automations/flow-text';
import { newStep, StepDialog, TriggerDialog } from '@/components/automations/FlowStepDialog';
import { Badge, BUTTON, Field, FormDialog, INPUT, Notice } from '@/components/suite/kit';
import { suiteApi } from '@/lib/suite-api';

const ICONS: Record<FlowStepKind, LucideIcon> = {
  esperar: Clock,
  whatsapp: MessageCircle,
  correo: Mail,
  etiqueta: Tag,
  tarea: ListTodo,
  condicion: GitBranch,
};
const HELP: Record<FlowStepKind, string> = {
  esperar: 'Minutos, horas o días antes de seguir.',
  whatsapp: 'Un mensaje a quien aceptó promociones.',
  correo: 'Un correo con foto y botón.',
  etiqueta: 'Pone o quita una etiqueta al cliente.',
  tarea: 'Avisa a tu equipo de algo por hacer.',
  condicion: 'Separa el camino en Sí y No.',
};
const ICON_BUTTON =
  'flex h-11 w-11 items-center justify-center rounded-lg text-[#48606A] hover:bg-[#F6F7F9] disabled:opacity-30';

type Open =
  | { name: 'inicio' }
  | { name: 'elegir'; depth: number; add: (step: FlowStep) => void }
  | { name: 'paso'; step: FlowStep; save: (step: FlowStep) => void }
  | { name: 'quitar'; step: FlowStep; remove: () => void };

export function FlowEditor({
  branchId,
  state,
  flow,
  template,
  onSaved,
  onCancel,
}: {
  branchId: string;
  state: FlowsState;
  flow: FlowSummary | null;
  template: FlowTemplate | null;
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const from = flow ?? template;
  const [id, setId] = useState(flow?.id ?? null);
  const [name, setName] = useState(from?.name ?? '');
  const [once, setOnce] = useState(from?.once ?? false);
  const [trigger, setTrigger] = useState({ ...EMPTY_TRIGGER, ...from?.trigger });
  const [steps, setSteps] = useState<FlowStep[]>(from?.steps ?? []);
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const width = useRef(0);

  // El inicio queda al centro aunque las condiciones ensanchen el dibujo
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const next = Math.max(el.scrollWidth, el.clientWidth);
    el.scrollLeft += (next - (width.current || el.clientWidth)) / 2;
    width.current = next;
  }, [steps]);

  const save = async (turnOn: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const saved = await suiteApi.saveFlow(branchId, id, { name, once, trigger, steps });
      setId(saved.flow.id);
      if (turnOn) await suiteApi.toggleFlow(branchId, saved.flow.id, true);
      onSaved(
        turnOn
          ? `«${saved.flow.name}» está encendido. Cuenta lo que pase desde ahora.`
          : `«${saved.flow.name}» se guardó.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar. Intenta de nuevo.');
      setBusy(false);
    }
  };
  const full = allFlowSteps(steps).length >= FLOW_LIMITS.steps;

  return (
    <div className="space-y-4">
      <button type="button" onClick={onCancel} className={BUTTON.plain}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Volver a los flujos
      </button>
      <section className="flex flex-wrap items-end gap-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
        <div className="min-w-0 flex-1 basis-60">
          <Field label="Nombre del flujo">
            <input
              maxLength={FLOW_LIMITS.name}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Bienvenida"
              className={INPUT}
            />
          </Field>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void save(false)}
          className={flow?.enabled ? BUTTON.primary : BUTTON.plain}
        >
          Guardar
        </button>
        {!flow?.enabled && (
          <button type="button" disabled={busy} onClick={() => void save(true)} className={BUTTON.primary}>
            Guardar y encender
          </button>
        )}
      </section>
      {error && <Notice kind="error">{error}</Notice>}
      {flow?.enabled && (
        <Notice kind="warn">
          Este flujo está encendido: al guardar, los cambios aplican también a quienes van a la
          mitad. Si quitas un paso, quien esté en él sale del flujo.
        </Notice>
      )}
      <div
        ref={canvas}
        tabIndex={0}
        role="region"
        aria-label="Dibujo del flujo"
        className="overflow-x-auto rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] py-6"
      >
        <div className="mx-auto flex w-max min-w-full flex-col items-center px-4">
          <button
            type="button"
            onClick={() => setOpen({ name: 'inicio' })}
            className="w-[260px] rounded-xl bg-[#103D40] p-4 text-left text-white hover:bg-[#0B2D30]"
          >
            <span className="flex items-center gap-2 text-xs font-semibold">
              <Play className="h-4 w-4" aria-hidden="true" /> Empieza cuando el cliente…
            </span>
            <span className="mt-1 block text-sm font-bold">{describeTrigger(trigger, state.forms)}</span>
            {once && <span className="mt-1 block text-xs">Una sola vez por cliente</span>}
          </button>
          <StepList
            steps={steps}
            depth={0}
            state={state}
            at={flow?.at ?? {}}
            full={full}
            onChange={setSteps}
            onOpen={setOpen}
          />
          <p className="rounded-full border border-[#C3CDD2] bg-white px-4 py-2 text-xs font-semibold text-[#48606A]">
            Fin
          </p>
        </div>
      </div>
      {open?.name === 'inicio' && (
        <TriggerDialog
          trigger={trigger}
          once={once}
          state={state}
          onSave={(next, onlyOnce) => {
            setTrigger(next);
            setOnce(onlyOnce);
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.name === 'elegir' && (
        <StepPicker
          depth={open.depth}
          onPick={(kind) => setOpen({ name: 'paso', step: newStep(kind), save: open.add })}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.name === 'paso' && (
        <StepDialog
          key={open.step.id}
          branchId={branchId}
          step={open.step}
          state={state}
          onSave={open.save}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.name === 'quitar' && (
        <FormDialog
          title="Quitar la condición"
          submitLabel="Quitar todo"
          danger
          onSubmit={async () => open.remove()}
          onClose={() => setOpen(null)}
        >
          <p className="text-sm">También se quitan los pasos de sus caminos Sí y No.</p>
        </FormDialog>
      )}
    </div>
  );
}

function StepPicker({
  depth,
  onPick,
  onClose,
}: {
  depth: number;
  onPick: (kind: FlowStepKind) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<FlowStepKind>('esperar');
  const kinds = (Object.keys(FLOW_STEP_LABELS) as FlowStepKind[]).filter(
    (k) => k !== 'condicion' || depth < FLOW_LIMITS.depth,
  );
  // FormDialog se cierra al aceptar; el paso elegido se abre justo después
  const picked = useRef<FlowStepKind | null>(null);
  return (
    <FormDialog
      title="Agregar un paso"
      submitLabel="Continuar"
      onSubmit={async () => {
        picked.current = kind;
      }}
      onClose={() => (picked.current ? onPick(picked.current) : onClose())}
    >
      <fieldset className="space-y-2">
        <legend className="sr-only">Tipo de paso</legend>
        {kinds.map((k) => {
          const Icon = ICONS[k];
          return (
            <label
              key={k}
              className={`flex min-h-[56px] cursor-pointer items-center gap-3 rounded-lg border p-3 ${
                kind === k ? 'border-[#103D40] bg-[#EEF5F4]' : 'border-[#DFE5E8]'
              }`}
            >
              <input
                type="radio"
                name="tipo-de-paso"
                checked={kind === k}
                onChange={() => setKind(k)}
                className="h-5 w-5 accent-[#103D40]"
              />
              <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="text-sm">
                <span className="block font-semibold">{FLOW_STEP_LABELS[k]}</span>
                <span className="block text-[#48606A]">{HELP[k]}</span>
              </span>
            </label>
          );
        })}
      </fieldset>
    </FormDialog>
  );
}

const Line = () => <span aria-hidden="true" className="h-4 w-0.5 bg-[#9FB0B8]" />;

function StepList({
  steps,
  depth,
  state,
  at,
  full,
  onChange,
  onOpen,
}: {
  steps: FlowStep[];
  depth: number;
  state: FlowsState;
  at: Record<string, number>;
  full: boolean;
  onChange: (steps: FlowStep[]) => void;
  onOpen: (open: Open) => void;
}) {
  const insert = (index: number) => (
    <>
      <Line />
      <button
        type="button"
        disabled={full}
        title={full ? `Un flujo puede tener hasta ${FLOW_LIMITS.steps} pasos` : undefined}
        aria-label="Agregar un paso aquí"
        onClick={() =>
          onOpen({
            name: 'elegir',
            depth,
            add: (step) => onChange([...steps.slice(0, index), step, ...steps.slice(index)]),
          })
        }
        className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#103D40] bg-white text-[#103D40] hover:bg-[#EEF5F4] disabled:opacity-40"
      >
        <Plus className="h-5 w-5" aria-hidden="true" />
      </button>
      <Line />
    </>
  );
  const replace = (index: number, step: FlowStep) =>
    onChange(steps.map((s, i) => (i === index ? step : s)));
  const move = (index: number, by: 1 | -1) => {
    const next = [...steps];
    [next[index], next[index + by]] = [next[index + by]!, next[index]!];
    onChange(next);
  };
  const branch = (label: string, side: string, children: ReactNode) => (
    <div className="relative flex flex-col items-center px-3">
      <span aria-hidden="true" className={`absolute top-0 h-0.5 bg-[#9FB0B8] ${side}`} />
      <Line />
      <span className="rounded-full bg-[#103D40] px-3 py-1 text-xs font-bold text-white">{label}</span>
      {children}
      <span aria-hidden="true" className="w-0.5 flex-1 bg-[#9FB0B8]" />
      <span aria-hidden="true" className={`absolute bottom-0 h-0.5 bg-[#9FB0B8] ${side}`} />
    </div>
  );
  return (
    <>
      {insert(0)}
      {steps.map((step, i) => {
        const Icon = ICONS[step.kind];
        const label = FLOW_STEP_LABELS[step.kind];
        const problem = problemOf(step, state);
        const inside = step.kind === 'condicion' && step.yes.length + step.no.length > 0;
        const remove = () => onChange(steps.filter((_, n) => n !== i));
        return (
          <div key={step.id} className="flex flex-col items-center">
            <article className="w-[260px] rounded-xl border border-[#C3CDD2] bg-white">
              <button
                type="button"
                onClick={() =>
                  onOpen({ name: 'paso', step, save: (next) => replace(i, next) })
                }
                className="w-full rounded-t-xl p-3 text-left hover:bg-[#F6F7F9]"
              >
                <span className="flex items-center gap-2 text-xs font-semibold text-[#48606A]">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /> {label}
                </span>
                <span className="mt-1 line-clamp-3 block break-words text-sm font-semibold">
                  {describeStep(step, state.people) || 'Toca para escribirlo'}
                </span>
                {problem && <span className="mt-1 block text-xs text-[#8C4300]">{problem}</span>}
              </button>
              <div className="flex items-center gap-1 border-t border-[#EDF1F3] px-1">
                <button
                  type="button"
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                  aria-label={`Subir: ${label}`}
                  className={ICON_BUTTON}
                >
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={i === steps.length - 1}
                  onClick={() => move(i, 1)}
                  aria-label={`Bajar: ${label}`}
                  className={ICON_BUTTON}
                >
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => (inside ? onOpen({ name: 'quitar', step, remove }) : remove())}
                  aria-label={`Quitar: ${label}`}
                  className={ICON_BUTTON}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
                {at[step.id] ? (
                  <span className="ml-auto pr-2">
                    <Badge tone="info">{countOf(at[step.id]!, 'cliente aquí', 'clientes aquí')}</Badge>
                  </span>
                ) : null}
              </div>
            </article>
            {step.kind === 'condicion' && (
              <>
                <Line />
                <div className="flex">
                  {(['yes', 'no'] as const).map((key) => (
                    <div key={key} className="flex">
                      {branch(
                        key === 'yes' ? 'Sí' : 'No',
                        key === 'yes' ? 'left-1/2 right-0' : 'left-0 right-1/2',
                        <StepList
                          steps={step[key]}
                          depth={depth + 1}
                          state={state}
                          at={at}
                          full={full}
                          onChange={(next) => replace(i, { ...step, [key]: next })}
                          onOpen={onOpen}
                        />,
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
            {insert(i + 1)}
          </div>
        );
      })}
    </>
  );
}
