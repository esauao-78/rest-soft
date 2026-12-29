import {
  allFlowSteps,
  FLOW_TEST_LABELS,
  FLOW_TRIGGER_LABELS,
  formatMxn,
  type FlowStep,
  type FlowsState,
  type FlowTrigger,
} from '@mesa-norte/contracts';

const UNITS = {
  minutos: ['minuto', 'minutos'],
  horas: ['hora', 'horas'],
  dias: ['día', 'días'],
} as const;

export const countOf = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function describeTrigger(trigger: FlowTrigger, forms: FlowsState['forms']): string {
  switch (trigger.kind) {
    case 'compra':
      return trigger.minCents > 0
        ? `Paga una cuenta de ${formatMxn(trigger.minCents)} o más`
        : FLOW_TRIGGER_LABELS.compra;
    case 'etiqueta':
      return trigger.tag ? `Se le pone la etiqueta «${trigger.tag}»` : 'Falta elegir la etiqueta';
    case 'formulario': {
      const form = forms.find((f) => f.id === trigger.formId);
      return form ? `Contesta «${form.title}»` : 'Falta elegir el formulario';
    }
    case 'sin_volver':
      return `Lleva ${trigger.days} días sin volver`;
    default:
      return FLOW_TRIGGER_LABELS[trigger.kind];
  }
}

export function describeStep(step: FlowStep, people: FlowsState['people']): string {
  switch (step.kind) {
    case 'esperar': {
      const [one, many] = UNITS[step.unit];
      return countOf(step.amount, one, many);
    }
    case 'whatsapp':
      return step.text;
    case 'correo':
      return step.content.subject;
    case 'etiqueta':
      return `${step.action === 'agregar' ? 'Poner' : 'Quitar'} «${step.tag}»`;
    case 'tarea': {
      const person = people.find((p) => p.id === step.assigneeId)?.name ?? 'cualquiera del equipo';
      return `${step.title} · para ${person}`;
    }
    case 'condicion':
      if (step.test === 'etiqueta') return `¿Tiene la etiqueta «${step.tag}»?`;
      if (step.test === 'gasto') return `¿Ha gastado ${formatMxn(step.cents)} o más?`;
      return `¿${FLOW_TEST_LABELS[step.test]}?`;
  }
}

type Channels = Pick<FlowsState, 'whatsapp' | 'emailConnected'>;

/** Lo que impide que el paso funcione del todo */
export function problemOf(step: FlowStep, { whatsapp, emailConnected }: Channels): string | null {
  if (step.kind === 'whatsapp') {
    if (!step.text) return 'Falta escribir el mensaje.';
    if (!whatsapp.included) return 'Tu plan no incluye WhatsApp: este paso se salta.';
    if (!whatsapp.connected) return 'WhatsApp no está conectado.';
    if (whatsapp.usesMeta && !step.templateName) {
      return 'Sin plantilla de Meta solo llega a quien escribió en las últimas 24 horas.';
    }
  }
  if (step.kind === 'correo') {
    if (!step.content.subject || !step.content.body) return 'Falta el asunto o el mensaje.';
    if (!emailConnected) return 'Mailjet no está conectado.';
  }
  return null;
}

export const flowProblems = (steps: readonly FlowStep[], state: Channels): string[] => [
  ...new Set(allFlowSteps(steps).flatMap((s) => problemOf(s, state) ?? [])),
];
