import type { CustomerRecord } from './crm';

// ---------- Contactos ----------

export type ConsentChannel = 'whatsapp' | 'email' | 'sms';

/** Cuándo y cómo dio permiso el cliente para recibir promociones */
export interface ConsentRecord {
  granted: boolean;
  at: string;
  source: 'restaurante' | 'mi_club' | 'importacion' | 'whatsapp' | 'formulario' | 'correo';
  by: string;
}

/** Lo que se sabe del cliente por sus pedidos ya cobrados */
export interface CustomerInsight {
  spentCents: number;
  orders: number;
  /** Pedidos de los últimos 90 días */
  recentOrders: number;
  lastOrderAt: string | null;
  /** Platillos más pedidos, del más al menos */
  favorites: string[];
}

export const EMPTY_INSIGHT: CustomerInsight = {
  spentCents: 0,
  orders: 0,
  recentOrders: 0,
  lastOrderAt: null,
  favorites: [],
};

/**
 * Solo se mandan promociones a quien lo aceptó de forma expresa. Los clientes anteriores tienen
 * la marca puesta por el sistema, sin fecha ni origen, y por eso no cuentan.
 */
export function canReceivePromos(customer: CustomerRecord, channel: ConsentChannel): boolean {
  if (customer.unsubscribed || customer.doNotDisturb) return false;
  if (!customer.consentRecords?.[channel]?.granted) return false;
  if (channel !== 'email') return customer.phone !== '';
  // Insistir a una dirección que rebota perjudica la entrega de todos los demás correos
  return customer.email !== '' && customer.bouncedEmail !== customer.email;
}

export type CustomerSegment =
  | 'nuevos'
  | 'frecuentes'
  | 'sin_volver'
  | 'cumpleanos'
  | 'con_permiso'
  | 'sin_permiso'
  | 'no_molestar';

export const CUSTOMER_SEGMENT_LABELS: Record<CustomerSegment, string> = {
  nuevos: 'Nuevos (30 días)',
  frecuentes: 'Frecuentes (4 o más en 90 días)',
  sin_volver: 'Sin volver (30 días)',
  cumpleanos: 'Cumplen años este mes',
  con_permiso: 'Aceptan promociones',
  sin_permiso: 'Sin permiso de promociones',
  no_molestar: 'No molestar o baja',
};

const DAY_MS = 86_400_000;

/** Última compra conocida: la registrada en su ficha o la de sus pedidos */
export function lastPurchaseOf(
  customer: Pick<CustomerRecord, 'lastPurchaseAt'>,
  insight: CustomerInsight | undefined,
): string | null {
  return [customer.lastPurchaseAt, insight?.lastOrderAt].filter(Boolean).sort().at(-1) ?? null;
}

export function inSegment(
  customer: CustomerRecord,
  insight: CustomerInsight | undefined,
  segment: CustomerSegment,
  /** Día local YYYY-MM-DD */
  today: string,
  now = Date.now(),
): boolean {
  switch (segment) {
    case 'nuevos':
      return now - Date.parse(customer.createdAt) < 30 * DAY_MS;
    case 'frecuentes':
      return (insight?.recentOrders ?? 0) >= 4;
    case 'sin_volver': {
      const last = lastPurchaseOf(customer, insight);
      return last !== null && now - Date.parse(last) >= 30 * DAY_MS;
    }
    case 'cumpleanos':
      return customer.birthday?.slice(0, 2) === today.slice(5, 7);
    case 'con_permiso':
      return canReceivePromos(customer, 'whatsapp') || canReceivePromos(customer, 'email');
    case 'sin_permiso':
      return !canReceivePromos(customer, 'whatsapp') && !canReceivePromos(customer, 'email');
    case 'no_molestar':
      return Boolean(customer.doNotDisturb) || customer.unsubscribed;
  }
}

export interface CustomerTimelineEntry {
  id: string;
  at: string;
  kind: 'pedido' | 'puntos' | 'reserva' | 'mensaje' | 'tarea' | 'respuesta';
  title: string;
  detail: string;
}

export interface CustomerProfile {
  customer: CustomerRecord;
  insight: CustomerInsight;
  timeline: CustomerTimelineEntry[];
}

// ---------- Tareas ----------

export type TaskStatus = 'pendiente' | 'hecha' | 'no_hecha' | 'cancelada';

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  pendiente: 'Pendiente',
  hecha: 'Hecha',
  no_hecha: 'No se hizo',
  cancelada: 'Cancelada',
};

export type TaskRepeat = 'nunca' | 'diaria' | 'semanal' | 'mensual';

export const TASK_REPEAT_LABELS: Record<TaskRepeat, string> = {
  nunca: 'No se repite',
  diaria: 'Cada día',
  semanal: 'Cada semana',
  mensual: 'Cada mes',
};

export interface TaskRecord {
  id: string;
  organizationId: string;
  branchId: string;
  title: string;
  notes: string;
  urgent: boolean;
  status: TaskStatus;
  /** YYYY-MM-DD */
  dueDate: string;
  /** HH:mm; vacío = durante el día */
  dueTime: string;
  /** Vacío = cualquiera del equipo */
  assigneeId: string;
  assigneeName: string;
  repeat: TaskRepeat;
  /** Días de la semana en que toca (0 domingo); vacío = todos. Solo en las diarias */
  weekdays: number[];
  /** Día del mes original: el 31 vuelve al 31 después de un mes corto */
  anchorDay: number;
  /** Une las repeticiones de una misma rutina */
  seriesId: string;
  customerId: string | null;
  customerName: string;
  reservationId: string | null;
  /** Avisar por WhatsApp al propietario si se vence */
  notifyOwner: boolean;
  notifiedAt?: string;
  origin: 'manual' | 'automatica';
  createdBy: string;
  createdAt: string;
  completedAt: string | null;
  completedBy: string;
}

export type SaveTaskInput = Partial<
  Pick<
    TaskRecord,
    | 'title'
    | 'notes'
    | 'urgent'
    | 'dueDate'
    | 'dueTime'
    | 'assigneeId'
    | 'repeat'
    | 'weekdays'
    | 'customerId'
    | 'notifyOwner'
  >
>;

export interface TasksResponse {
  today: string;
  /** Hora local HH:mm */
  time: string;
  canManage: boolean;
  me: string;
  tasks: TaskRecord[];
  people: Array<{ id: string; name: string }>;
}

export function isTaskOverdue(
  task: Pick<TaskRecord, 'status' | 'dueDate' | 'dueTime'>,
  today: string,
  time: string,
): boolean {
  if (task.status !== 'pendiente') return false;
  return task.dueDate < today || (task.dueDate === today && !!task.dueTime && task.dueTime <= time);
}

const addDaysIso = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** Siguiente fecha de una rutina, siempre después de `after` */
export function nextTaskDate(
  task: Pick<TaskRecord, 'repeat' | 'dueDate' | 'weekdays' | 'anchorDay'>,
  after: string,
): string | null {
  if (task.repeat === 'nunca') return null;
  let date = task.dueDate;
  do {
    if (task.repeat === 'mensual') {
      const [year, month] = date.split('-').map(Number) as [number, number];
      const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      const first = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 8);
      date = `${first}${String(Math.min(task.anchorDay, lastDay)).padStart(2, '0')}`;
    } else {
      date = addDaysIso(date, task.repeat === 'semanal' ? 7 : 1);
    }
  } while (
    date <= after ||
    (task.repeat === 'diaria' &&
      task.weekdays.length > 0 &&
      !task.weekdays.includes(new Date(`${date}T12:00:00Z`).getUTCDay()))
  );
  return date;
}

// ---------- Automatizaciones ----------

export type AutomationKey =
  | 'reserva_confirmacion'
  | 'reserva_recordatorio'
  | 'reserva_respuestas'
  | 'reserva_cambiada'
  | 'reserva_cancelada'
  | 'lista_espera'
  | 'cliente_sin_volver'
  | 'cumpleanos'
  | 'premio_alcanzado'
  | 'resena_google'
  | 'queja_tarea';

export interface AutomationSettings {
  enabled: boolean;
  /** Horas antes de la reserva, días sin volver u horas para resolver, según la receta */
  amount: number;
  text: string;
  /** Plantilla aprobada por Meta, para quien no ha escrito en 24 horas */
  templateName: string;
  templateLanguage: string;
  /** Responsable de la tarea que crea la receta */
  assigneeId: string;
}

export interface AutomationRecipe {
  key: AutomationKey;
  group: 'reservas' | 'clientes' | 'equipo';
  name: string;
  description: string;
  /** Datos del texto, en el orden que usa la plantilla de Meta */
  variables: string[];
  defaultText: string;
  amount?: { label: string; unit: string; min: number; max: number; initial: number };
  /** Solo se manda a quien aceptó promociones */
  promo?: boolean;
  /** Crea una tarea en lugar de escribirle al cliente */
  task?: boolean;
  /** Ya funcionaba antes de existir las recetas */
  initiallyOn?: boolean;
}

export const AUTOMATION_RECIPES: readonly AutomationRecipe[] = [
  {
    key: 'reserva_confirmacion',
    group: 'reservas',
    name: 'Confirmar la reserva',
    description: 'En cuanto se registra una reserva, el cliente recibe la fecha, la hora y las personas.',
    variables: ['nombre', 'negocio', 'fecha', 'hora', 'personas'],
    defaultText:
      'Hola {nombre}, tu reserva en {negocio} quedó confirmada para el {fecha} a las {hora}, {personas}. ¡Te esperamos! Si necesitas cambiarla, responde a este mensaje.',
    initiallyOn: true,
  },
  {
    key: 'reserva_recordatorio',
    group: 'reservas',
    name: 'Recordar la reserva',
    description: 'Le escribe unas horas antes para que no se le olvide.',
    variables: ['nombre', 'negocio', 'fecha', 'hora', 'personas'],
    defaultText:
      'Hola {nombre}, te recordamos tu reserva en {negocio}: {fecha} a las {hora}, {personas}.',
    amount: { label: 'Horas antes', unit: 'horas antes', min: 1, max: 72, initial: 4 },
  },
  {
    key: 'reserva_respuestas',
    group: 'reservas',
    name: 'Confirmar, cambiar o cancelar por WhatsApp',
    description:
      'El cliente responde 1, 2 o 3 y la reserva se actualiza sola. Si no se entiende, la conversación pasa a tu equipo. No gasta créditos de IA.',
    variables: [],
    defaultText: '',
  },
  {
    key: 'reserva_cambiada',
    group: 'reservas',
    name: 'Avisar si cambias la reserva',
    description: 'Cuando tu equipo mueve la fecha, la hora o las personas.',
    variables: ['nombre', 'negocio', 'fecha', 'hora', 'personas'],
    defaultText:
      'Hola {nombre}, tu reserva en {negocio} cambió: ahora es el {fecha} a las {hora}, {personas}.',
  },
  {
    key: 'reserva_cancelada',
    group: 'reservas',
    name: 'Avisar si cancelas la reserva',
    description: 'Cuando tu equipo cancela una reserva que todavía no pasa.',
    variables: ['nombre', 'negocio', 'fecha', 'hora'],
    defaultText:
      'Hola {nombre}, tu reserva en {negocio} del {fecha} a las {hora} quedó cancelada. Si quieres otra fecha, responde a este mensaje.',
  },
  {
    key: 'lista_espera',
    group: 'equipo',
    name: 'Mesa liberada con lista de espera',
    description:
      'Si se cancela una reserva y hay clientes en espera ese día, crea una tarea para llamarles.',
    variables: [],
    defaultText: '',
    task: true,
  },
  {
    key: 'queja_tarea',
    group: 'equipo',
    name: 'Dar seguimiento a las quejas',
    description:
      'Cada queja que llega por WhatsApp crea una tarea urgente con lo que pasó. Las calificaciones bajas de tus encuestas usan el mismo plazo y responsable.',
    variables: [],
    defaultText: '',
    amount: { label: 'Horas para resolverla', unit: 'horas para resolver', min: 1, max: 48, initial: 2 },
    task: true,
  },
  {
    key: 'resena_google',
    group: 'clientes',
    name: 'Pedir una reseña en Google',
    description:
      'Unas horas después de pagar, una sola vez por cliente y a todos por igual. No ofrezcas nada a cambio: Google lo prohíbe.',
    variables: ['nombre', 'negocio', 'enlace'],
    defaultText:
      'Hola {nombre}, gracias por tu visita a {negocio}. ¿Nos cuentas cómo te fue en Google? {enlace}',
    amount: { label: 'Horas después de pagar', unit: 'horas después', min: 1, max: 24, initial: 2 },
    promo: true,
  },
  {
    key: 'cliente_sin_volver',
    group: 'clientes',
    name: 'Invitar a quien no ha vuelto',
    description: 'Una sola invitación por cada vez que el cliente deja de venir.',
    variables: ['nombre', 'negocio'],
    defaultText: 'Hola {nombre}, hace tiempo que no te vemos en {negocio}. ¡Te esperamos pronto!',
    amount: { label: 'Días sin volver', unit: 'días sin volver', min: 7, max: 180, initial: 30 },
    promo: true,
  },
  {
    key: 'cumpleanos',
    group: 'clientes',
    name: 'Felicitar en su cumpleaños',
    description: 'El mismo día, una vez al año.',
    variables: ['nombre', 'negocio'],
    defaultText: '¡Feliz cumpleaños, {nombre}! En {negocio} nos encantaría celebrarlo contigo.',
    promo: true,
  },
  {
    key: 'premio_alcanzado',
    group: 'clientes',
    name: 'Avisar que ya ganó un premio',
    description: 'Cuando sus puntos alcanzan para un premio de tu programa.',
    variables: ['nombre', 'negocio', 'premio', 'puntos'],
    defaultText:
      'Hola {nombre}, ya tienes {puntos} puntos en {negocio} y te alcanzan para: {premio}. ¡Ven por tu premio!',
    promo: true,
  },
];

/** Límites que comparten todas las recetas de una sucursal */
export interface AutomationLimits {
  /** Hora local desde la que se puede escribir */
  fromHour: number;
  /** Hora local en que se deja de escribir */
  toHour: number;
  /** Promociones por día */
  promosPerDay: number;
  /** Días de descanso entre dos promociones al mismo cliente */
  restDays: number;
}

export const DEFAULT_AUTOMATION_LIMITS: AutomationLimits = {
  fromHour: 9,
  toHour: 21,
  promosPerDay: 20,
  restDays: 7,
};

export interface BranchAutomations {
  organizationId: string;
  branchId: string;
  recipes: Partial<Record<AutomationKey, AutomationSettings>>;
  limits: AutomationLimits;
}

export type AutomationRunStatus = 'enviando' | 'hecho' | 'omitido' | 'fallido';

export const AUTOMATION_RUN_LABELS: Record<AutomationRunStatus, string> = {
  enviando: 'Enviando',
  hecho: 'Hecho',
  omitido: 'No se envió',
  fallido: 'Falló',
};

/** Una ejecución. Su clave impide repetirla aunque se reinicie el servidor */
export interface AutomationRun {
  id: string;
  key: string;
  recipe: AutomationKey | 'flujo';
  /** Nombre del flujo, tal como estaba al enviarse */
  flowName?: string;
  /** Sin él es WhatsApp o una tarea */
  channel?: 'correo';
  branchId: string;
  customerId: string | null;
  customerName: string;
  phone: string;
  /** Texto con el que se mandó, aunque después cambie la receta */
  text: string;
  status: AutomationRunStatus;
  detail: string;
  attempts: number;
  at: string;
}

export interface AutomationsState {
  recipes: Record<AutomationKey, AutomationSettings>;
  limits: AutomationLimits;
  runs: AutomationRun[];
  connected: boolean;
  usesMeta: boolean;
  /** El plan incluye WhatsApp */
  whatsappIncluded: boolean;
  people: Array<{ id: string; name: string }>;
}

export interface UpdateAutomationsInput {
  recipe?: AutomationKey;
  settings?: Partial<AutomationSettings>;
  limits?: Partial<AutomationLimits>;
}
