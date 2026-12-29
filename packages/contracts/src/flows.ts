import { EMPTY_EMAIL, type EmailContent } from './email-campaigns';

export const FLOW_LIMITS = {
  flows: 20,
  steps: 30,
  /** Condiciones dentro de condiciones */
  depth: 3,
  name: 60,
  text: 900,
  tag: 30,
  taskTitle: 100,
  taskNotes: 500,
} as const;

export const FLOW_VARIABLES = ['nombre', 'negocio'] as const;

export type FlowTriggerKind =
  | 'cliente_nuevo'
  | 'compra'
  | 'etiqueta'
  | 'formulario'
  | 'reserva_creada'
  | 'reserva_cancelada'
  | 'cumpleanos'
  | 'sin_volver';

export const FLOW_TRIGGER_LABELS: Record<FlowTriggerKind, string> = {
  cliente_nuevo: 'Se registra un cliente',
  compra: 'Paga una cuenta',
  etiqueta: 'Se le pone una etiqueta',
  formulario: 'Contesta un formulario',
  reserva_creada: 'Hace una reserva',
  reserva_cancelada: 'Se cancela su reserva',
  cumpleanos: 'Es su cumpleaños',
  sin_volver: 'Lleva días sin volver',
};

export interface FlowTrigger {
  kind: FlowTriggerKind;
  /** Compra mínima; 0 = cualquiera */
  minCents: number;
  tag: string;
  formId: string;
  /** Días sin volver */
  days: number;
}

export type FlowWaitUnit = 'minutos' | 'horas' | 'dias';
export type FlowTest = 'compro' | 'respondio' | 'etiqueta' | 'gasto';

export const FLOW_TEST_LABELS: Record<FlowTest, string> = {
  compro: 'Volvió a comprar desde que entró al flujo',
  respondio: 'Respondió por WhatsApp desde que entró al flujo',
  etiqueta: 'Tiene una etiqueta',
  gasto: 'Ha gastado en total al menos',
};

export type FlowStep =
  | { id: string; kind: 'esperar'; amount: number; unit: FlowWaitUnit }
  | { id: string; kind: 'whatsapp'; text: string; templateName: string; templateLanguage: string }
  | { id: string; kind: 'correo'; content: EmailContent }
  | { id: string; kind: 'etiqueta'; tag: string; action: 'agregar' | 'quitar' }
  | {
      id: string;
      kind: 'tarea';
      title: string;
      notes: string;
      urgent: boolean;
      dueHours: number;
      assigneeId: string;
    }
  | {
      id: string;
      kind: 'condicion';
      test: FlowTest;
      tag: string;
      cents: number;
      yes: FlowStep[];
      no: FlowStep[];
    };

export type FlowStepKind = FlowStep['kind'];

export const FLOW_STEP_LABELS: Record<FlowStepKind, string> = {
  esperar: 'Esperar',
  whatsapp: 'Enviar WhatsApp',
  correo: 'Enviar correo',
  etiqueta: 'Cambiar etiqueta',
  tarea: 'Crear tarea',
  condicion: 'Condición: sí o no',
};

export interface FlowRecord {
  id: string;
  organizationId: string;
  branchId: string;
  name: string;
  enabled: boolean;
  /** Solo cuenta lo que pasa después de encenderlo */
  enabledAt: string | null;
  /** Cada cliente entra una sola vez */
  once: boolean;
  trigger: FlowTrigger;
  steps: FlowStep[];
  /** Último hecho por el que entró cada cliente; evita que entre dos veces por lo mismo */
  entered: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export type FlowEnrollmentStatus = 'activo' | 'terminado' | 'detenido';

export interface FlowEnrollment {
  id: string;
  flowId: string;
  branchId: string;
  customerId: string;
  customerName: string;
  stepId: string | null;
  /** Ya empezó a contar la espera de este paso */
  waiting: boolean;
  dueAt: string;
  /** Desde cuándo no puede avanzar, por horario o límites */
  heldSince: string | null;
  enteredAt: string;
  endedAt: string | null;
  status: FlowEnrollmentStatus;
  detail: string;
}

export interface FlowSummary extends Omit<FlowRecord, 'entered'> {
  active: number;
  finished: number;
  /** Clientes que están en cada paso */
  at: Record<string, number>;
}

export interface FlowsState {
  flows: FlowSummary[];
  tags: string[];
  forms: Array<{ id: string; title: string }>;
  people: Array<{ id: string; name: string }>;
  whatsapp: { included: boolean; connected: boolean; usesMeta: boolean };
  emailConnected: boolean;
}

export interface SaveFlowInput {
  name?: string;
  once?: boolean;
  trigger?: Partial<FlowTrigger>;
  steps?: FlowStep[];
}

// ---------- Recorrido ----------

function after(steps: readonly FlowStep[], id: string, end: string | null): string | null | undefined {
  for (const [i, step] of steps.entries()) {
    const next = steps[i + 1]?.id ?? end;
    if (step.id === id) return next;
    if (step.kind !== 'condicion') continue;
    const inside = after(step.yes, id, next);
    const found = inside === undefined ? after(step.no, id, next) : inside;
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Paso que sigue; null si ahí termina y undefined si el paso ya no existe */
export const nextFlowStep = (steps: readonly FlowStep[], id: string) => after(steps, id, null);

export function allFlowSteps(steps: readonly FlowStep[]): FlowStep[] {
  return steps.flatMap((s) =>
    s.kind === 'condicion' ? [s, ...allFlowSteps(s.yes), ...allFlowSteps(s.no)] : [s],
  );
}

// ---------- Plantillas ----------

export interface FlowTemplate {
  key: string;
  name: string;
  description: string;
  once: boolean;
  trigger: Partial<FlowTrigger> & { kind: FlowTriggerKind };
  steps: FlowStep[];
}

export const EMPTY_TRIGGER: FlowTrigger = {
  kind: 'cliente_nuevo',
  minCents: 0,
  tag: '',
  formId: '',
  days: 30,
};

const whatsapp = (id: string, text: string): FlowStep => ({
  id,
  kind: 'whatsapp',
  text,
  templateName: '',
  templateLanguage: 'es_MX',
});
const wait = (id: string, amount: number, unit: FlowWaitUnit): FlowStep => ({
  id,
  kind: 'esperar',
  amount,
  unit,
});
const email = (id: string, content: Partial<EmailContent>): FlowStep => ({
  id,
  kind: 'correo',
  content: { ...EMPTY_EMAIL, ...content },
});
const condition = (id: string, test: FlowTest, yes: FlowStep[], no: FlowStep[]): FlowStep => ({
  id,
  kind: 'condicion',
  test,
  tag: '',
  cents: 0,
  yes,
  no,
});

export const FLOW_TEMPLATES: readonly FlowTemplate[] = [
  {
    key: 'bienvenida',
    name: 'Bienvenida',
    description: 'Saluda a cada cliente nuevo y, si en una semana no compra, lo vuelve a invitar.',
    once: true,
    trigger: { kind: 'cliente_nuevo' },
    steps: [
      wait('p1', 10, 'minutos'),
      whatsapp('p2', 'Hola {nombre}, gracias por registrarte en {negocio}. Aquí te avisaremos de nuestras promociones.'),
      wait('p3', 7, 'dias'),
      condition('p4', 'compro', [], [
        whatsapp('p5', 'Hola {nombre}, en {negocio} tenemos ganas de recibirte. ¿Te apartamos una mesa?'),
      ]),
    ],
  },
  {
    key: 'despues_compra',
    name: 'Después de la compra',
    description: 'Agradece al día siguiente y marca como «Regresó» a quien vuelve en 20 días.',
    once: false,
    trigger: { kind: 'compra' },
    steps: [
      wait('p1', 1, 'dias'),
      email('p2', {
        subject: 'Gracias por tu visita, {nombre}',
        title: 'Gracias por elegirnos',
        body: 'Hola {nombre}:\n\nGracias por comer en {negocio}. Si algo pudo salir mejor, responde a este correo y lo revisamos.',
      }),
      wait('p3', 20, 'dias'),
      condition(
        'p4',
        'compro',
        [{ id: 'p5', kind: 'etiqueta', tag: 'Regresó', action: 'agregar' }],
        [whatsapp('p6', 'Hola {nombre}, ya te extrañamos en {negocio}. ¿Nos visitas esta semana?')],
      ),
    ],
  },
  {
    key: 'recuperar',
    name: 'Recuperar clientes',
    description: 'Invita a quien lleva 30 días sin volver y avisa a tu equipo si no hay respuesta.',
    once: false,
    trigger: { kind: 'sin_volver', days: 30 },
    steps: [
      whatsapp('p1', 'Hola {nombre}, hace tiempo que no te vemos en {negocio}. ¿Todo bien? Nos dará gusto recibirte.'),
      wait('p2', 5, 'dias'),
      condition('p3', 'compro', [], [
        condition('p4', 'respondio', [], [
          email('p5', {
            subject: '{nombre}, te esperamos en {negocio}',
            title: 'Te extrañamos',
            body: 'Hola {nombre}:\n\nHace tiempo que no nos visitas. Nos dará mucho gusto recibirte de nuevo.',
          }),
          {
            id: 'p6',
            kind: 'tarea',
            title: 'Llamar a {nombre}: no ha vuelto',
            notes: 'Se le escribió y no respondió ni ha comprado.',
            urgent: false,
            dueHours: 48,
            assigneeId: '',
          },
        ]),
      ]),
    ],
  },
  {
    key: 'cumpleanos',
    name: 'Cumpleaños',
    description: 'Felicita por correo y WhatsApp el mismo día.',
    once: false,
    trigger: { kind: 'cumpleanos' },
    steps: [
      email('p1', {
        subject: '¡Feliz cumpleaños, {nombre}!',
        title: '¡Feliz cumpleaños!',
        body: 'Hola {nombre}:\n\nTodo el equipo de {negocio} te desea un gran día. Nos encantaría celebrarlo contigo.',
      }),
      whatsapp('p2', '¡Feliz cumpleaños, {nombre}! En {negocio} nos encantaría celebrarlo contigo.'),
    ],
  },
];
