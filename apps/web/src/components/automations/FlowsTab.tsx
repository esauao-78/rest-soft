'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Pencil, Plus, Trash2, UserPlus, Users } from 'lucide-react';
import {
  allFlowSteps,
  FLOW_LIMITS,
  FLOW_STEP_LABELS,
  FLOW_TEMPLATES,
  type FlowEnrollment,
  type FlowSummary,
  type FlowTemplate,
} from '@mesa-norte/contracts';
import { countOf, describeStep, describeTrigger, flowProblems } from '@/components/automations/flow-text';
import { FlowEditor } from '@/components/automations/FlowEditor';
import { Switch } from '@/components/automations/Switch';
import {
  Badge,
  BUTTON,
  DataTable,
  Field,
  FormDialog,
  INPUT,
  Notice,
  type Column,
} from '@/components/suite/kit';
import { useResource } from '@/components/suite/hooks';
import { apiClient } from '@/lib/api-client';
import { suiteApi } from '@/lib/suite-api';

type Screen =
  | { name: 'lista' }
  | { name: 'editor'; flow: FlowSummary | null; template: FlowTemplate | null }
  | { name: 'clientes'; id: string };

const STATUS = {
  activo: ['info', 'En camino'],
  terminado: ['ok', 'Terminó'],
  detenido: ['muted', 'Salió'],
} as const;
const whenText = (iso: string) =>
  new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });

export function FlowsTab({ branchId }: { branchId: string }) {
  const { data, error, reload } = useResource(branchId, () => suiteApi.flows(branchId));
  const [screen, setScreen] = useState<Screen>({ name: 'lista' });
  const [removing, setRemoving] = useState<FlowSummary | null>(null);
  const [stopping, setStopping] = useState<FlowSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  if (!data) {
    return error ? (
      <Notice kind="error">{error}</Notice>
    ) : (
      <p className="p-8 text-center text-sm text-[#48606A]">Cargando flujos…</p>
    );
  }
  const toggle = async (flow: FlowSummary, enabled: boolean) => {
    await suiteApi.toggleFlow(branchId, flow.id, enabled);
    setMessage({
      kind: 'ok',
      text: enabled
        ? `«${flow.name}» está encendido. Cuenta lo que pase desde ahora.`
        : `«${flow.name}» quedó apagado.`,
    });
    await reload();
  };
  const back = () => {
    setScreen({ name: 'lista' });
    void reload();
  };

  if (screen.name === 'editor') {
    return (
      <FlowEditor
        branchId={branchId}
        state={data}
        flow={screen.flow}
        template={screen.template}
        onSaved={(text) => {
          setMessage({ kind: 'ok', text });
          back();
        }}
        onCancel={back}
      />
    );
  }
  const viewed = screen.name === 'clientes' && data.flows.find((f) => f.id === screen.id);
  if (viewed) return <FlowPeople branchId={branchId} flow={viewed} onBack={back} onChange={reload} />;

  const create = (template: FlowTemplate | null) => {
    setMessage(null);
    setScreen({ name: 'editor', flow: null, template });
  };
  const full = data.flows.length >= FLOW_LIMITS.flows;

  return (
    <div className="space-y-4">
      {message && (
        <Notice kind={message.kind} onClose={() => setMessage(null)}>
          {message.text}
        </Notice>
      )}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-[#48606A]">
          Arma el recorrido de tus clientes paso a paso: qué lo empieza, cuánto esperar y qué enviar.
          Los mensajes solo llegan a quien aceptó promociones y respetan tu horario y tus límites.
        </p>
        <button type="button" disabled={full} onClick={() => create(null)} className={BUTTON.primary}>
          <Plus className="h-4 w-4" aria-hidden="true" /> Crear desde cero
        </button>
      </section>
      {data.flows.length > 0 && (
        <ul className="divide-y divide-[#EDF1F3] rounded-xl border border-[#DFE5E8] bg-white">
          {data.flows.map((flow) => (
            <li key={flow.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0 flex-1 basis-60">
                <p className="text-sm font-semibold">{flow.name}</p>
                <p className="text-sm text-[#48606A]">
                  {describeTrigger(flow.trigger, data.forms)} ·{' '}
                  {countOf(allFlowSteps(flow.steps).length, 'paso', 'pasos')}
                </p>
                <p className="text-sm text-[#48606A]">
                  {countOf(flow.active, 'cliente en camino', 'clientes en camino')} · {flow.finished}{' '}
                  {flow.finished === 1 ? 'terminó' : 'terminaron'}
                </p>
                {flowProblems(flow.steps, data).map((problem) => (
                  <p key={problem} className="mt-1 text-sm text-[#8C4300]">
                    {problem}{' '}
                    {problem.startsWith('WhatsApp') && (
                      <Link href="/operacion/whatsapp-ia" className="font-semibold underline">
                        Conectar WhatsApp
                      </Link>
                    )}
                    {problem.startsWith('Mailjet') && (
                      <Link href="/operacion/correos?ver=conexion" className="font-semibold underline">
                        Conectar Mailjet
                      </Link>
                    )}
                  </p>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMessage(null);
                    setScreen({ name: 'editor', flow, template: null });
                  }}
                  aria-label={`Editar: ${flow.name}`}
                  className={BUTTON.plain}
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" /> Editar
                </button>
                <button
                  type="button"
                  onClick={() => setScreen({ name: 'clientes', id: flow.id })}
                  aria-label={`Ver clientes: ${flow.name}`}
                  className={BUTTON.plain}
                >
                  <Users className="h-4 w-4" aria-hidden="true" /> Clientes
                </button>
                <button
                  type="button"
                  onClick={() => setRemoving(flow)}
                  aria-label={`Eliminar: ${flow.name}`}
                  className={BUTTON.plain}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
                <Switch
                  label={flow.name}
                  checked={flow.enabled}
                  disabled={busy}
                  onChange={(enabled) => {
                    if (!enabled && flow.active > 0) {
                      setStopping(flow);
                      return;
                    }
                    setBusy(true);
                    toggle(flow, enabled)
                      .catch((err: unknown) =>
                        setMessage({
                          kind: 'error',
                          text: err instanceof Error ? err.message : 'No se pudo cambiar.',
                        }),
                      )
                      .finally(() => setBusy(false));
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      <section className="space-y-2">
        <h2 className="text-base font-bold">Empieza con una plantilla</h2>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {FLOW_TEMPLATES.map((t) => (
            <li
              key={t.key}
              className="flex flex-col justify-between gap-3 rounded-xl border border-[#DFE5E8] bg-white p-4"
            >
              <div>
                <p className="text-sm font-semibold">{t.name}</p>
                <p className="text-sm text-[#48606A]">{t.description}</p>
              </div>
              <button
                type="button"
                disabled={full}
                onClick={() => create(t)}
                aria-label={`Usar plantilla: ${t.name}`}
                className={BUTTON.plain}
              >
                Usar plantilla
              </button>
            </li>
          ))}
        </ul>
      </section>
      {stopping && (
        <FormDialog
          title={`Apagar «${stopping.name}»`}
          submitLabel="Apagar"
          danger
          onSubmit={() => toggle(stopping, false)}
          onClose={() => setStopping(null)}
        >
          <p className="text-sm">
            {stopping.active === 1
              ? 'Hay 1 cliente a la mitad del recorrido: saldrá'
              : `Hay ${stopping.active} clientes a la mitad del recorrido: saldrán`}{' '}
            y no recibirá{stopping.active === 1 ? '' : 'n'} los mensajes que faltan, aunque lo vuelvas
            a encender.
          </p>
        </FormDialog>
      )}
      {removing && (
        <FormDialog
          title={`Eliminar «${removing.name}»`}
          submitLabel="Eliminar"
          danger
          onSubmit={async () => {
            await suiteApi.deleteFlow(branchId, removing.id);
            setMessage({ kind: 'ok', text: `«${removing.name}» se eliminó.` });
            await reload();
          }}
          onClose={() => setRemoving(null)}
        >
          <p className="text-sm">
            Se borra el flujo con su lista de clientes.
            {removing.active > 0 &&
              ` ${countOf(removing.active, 'cliente va', 'clientes van')} a la mitad y ya no recibirá${removing.active === 1 ? '' : 'n'} lo que falta.`}{' '}
            Los mensajes que ya salieron siguen en el historial.
          </p>
        </FormDialog>
      )}
    </div>
  );
}

function FlowPeople({
  branchId,
  flow,
  onBack,
  onChange,
}: {
  branchId: string;
  flow: FlowSummary;
  onBack: () => void;
  onChange: () => Promise<unknown>;
}) {
  const { data, loading, error, reload } = useResource(flow.id, () =>
    suiteApi.flowPeople(branchId, flow.id),
  );
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const refresh = () => Promise.all([reload(), onChange()]);
  const stepName = (e: FlowEnrollment) => {
    if (e.status === 'terminado') return 'Completó el recorrido';
    const step = allFlowSteps(flow.steps).find((s) => s.id === e.stepId);
    return step ? `${FLOW_STEP_LABELS[step.kind]}: ${describeStep(step, [])}` : '—';
  };
  const columns: Array<Column<FlowEnrollment>> = [
    { label: 'Cliente', value: (e) => e.customerName },
    { label: 'Va en', value: stepName, wide: true },
    { label: 'Entró', value: (e) => whenText(e.enteredAt) },
    {
      label: 'Estado',
      value: (e) => STATUS[e.status][1],
      render: (e) => (
        <div className="space-y-1">
          <Badge tone={STATUS[e.status][0]}>{STATUS[e.status][1]}</Badge>
          {e.detail && <p className="max-w-xs text-xs text-[#48606A]">{e.detail}</p>}
          {e.status === 'activo' && e.waiting && (
            <p className="text-xs text-[#48606A]">Sigue el {whenText(e.dueAt)}</p>
          )}
        </div>
      ),
    },
    {
      label: 'Acción',
      value: () => '',
      render: (e) =>
        e.status === 'activo' && (
          <button
            type="button"
            onClick={() => {
              setProblem(null);
              suiteApi
                .stopInFlow(branchId, flow.id, e.id)
                .then(refresh)
                .catch((err: unknown) =>
                  setProblem(err instanceof Error ? err.message : 'No se pudo sacar del flujo.'),
                );
            }}
            aria-label={`Sacar del flujo: ${e.customerName}`}
            className="min-h-[44px] text-sm font-semibold text-[#134B9A] underline"
          >
            Sacar del flujo
          </button>
        ),
    },
  ];
  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className={BUTTON.plain}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Volver a los flujos
      </button>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-bold">Clientes en «{flow.name}»</h2>
        <button
          type="button"
          disabled={!flow.enabled}
          onClick={() => setAdding(true)}
          className={BUTTON.primary}
        >
          <UserPlus className="h-4 w-4" aria-hidden="true" /> Meter un cliente
        </button>
      </div>
      {!flow.enabled && (
        <p className="text-sm text-[#48606A]">Enciende el flujo para meter clientes a mano.</p>
      )}
      {(problem ?? error) && <Notice kind="error">{problem ?? error}</Notice>}
      <DataTable
        rows={data?.enrollments ?? []}
        columns={columns}
        rowKey={(e) => e.id}
        loading={loading}
        empty="Nadie ha entrado todavía. Los clientes entran solos cuando pasa lo que elegiste al inicio."
      />
      {adding && (
        <EnrollDialog
          branchId={branchId}
          onEnroll={async (customerId) => {
            await suiteApi.enrollInFlow(branchId, flow.id, customerId);
            await refresh();
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
}

function EnrollDialog({
  branchId,
  onEnroll,
  onClose,
}: {
  branchId: string;
  onEnroll: (customerId: string) => Promise<void>;
  onClose: () => void;
}) {
  const { data, error } = useResource(branchId, () => apiClient.getBranchCrm(branchId));
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState('');
  const text = query.trim().toLowerCase();
  const found = (data?.customers ?? [])
    .filter((c) => `${c.name} ${c.phone} ${c.email}`.toLowerCase().includes(text))
    .slice(0, 50);
  return (
    <FormDialog
      title="Meter un cliente"
      submitLabel="Meter al flujo"
      onSubmit={() => onEnroll(picked)}
      onClose={onClose}
    >
      <p className="text-sm text-[#48606A]">
        Empieza en el primer paso y recibe los mensajes de verdad. Sirve para probar el flujo contigo.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      <Field label="Buscar por nombre, teléfono o correo">
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPicked('');
          }}
          className={INPUT}
        />
      </Field>
      <Field label="Cliente">
        <select required value={picked} onChange={(e) => setPicked(e.target.value)} className={INPUT}>
          <option value="">Elige uno</option>
          {found.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.phone && ` · ${c.phone}`}
            </option>
          ))}
        </select>
      </Field>
    </FormDialog>
  );
}
