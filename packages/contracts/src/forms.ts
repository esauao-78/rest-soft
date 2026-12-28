/** Formularios, encuestas y cuestionarios que el cliente contesta desde un enlace o un QR */
export type FormKind = 'encuesta' | 'formulario' | 'cuestionario';

export const FORM_KIND_LABELS: Record<FormKind, string> = {
  encuesta: 'Encuesta',
  formulario: 'Formulario',
  cuestionario: 'Cuestionario',
};

export type FormQuestionKind = 'estrellas' | 'opcion' | 'opciones' | 'texto' | 'fecha';

export const FORM_QUESTION_LABELS: Record<FormQuestionKind, string> = {
  estrellas: 'Calificación de 1 a 5 estrellas',
  opcion: 'Elegir una opción',
  opciones: 'Elegir varias opciones',
  texto: 'Respuesta escrita',
  fecha: 'Fecha',
};

export interface FormQuestion {
  id: string;
  kind: FormQuestionKind;
  label: string;
  required: boolean;
  /** Solo en las de elegir */
  options: string[];
  /** Posición de la respuesta correcta; solo en cuestionarios */
  correct: number | null;
}

export type FormContact = 'no' | 'opcional' | 'obligatorio';

export const FORM_CONTACT_LABELS: Record<FormContact, string> = {
  no: 'No pedir datos',
  opcional: 'Pedirlos, sin obligar',
  obligatorio: 'Obligatorios',
};

export interface FormRecord {
  id: string;
  organizationId: string;
  branchId: string;
  /** Parte del enlace público; no se puede adivinar ni cambia */
  slug: string;
  kind: FormKind;
  title: string;
  intro: string;
  thanks: string;
  questions: FormQuestion[];
  contact: FormContact;
  /** Ofrece la casilla para aceptar promociones, siempre sin marcar */
  askPromos: boolean;
  /** Invita a dejar reseña en Google al terminar, sin importar lo que contestó */
  showReview: boolean;
  /** Avisa con esta calificación o menos; 0 = no avisa */
  alertAt: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type SaveFormInput = Partial<
  Pick<
    FormRecord,
    | 'kind'
    | 'title'
    | 'intro'
    | 'thanks'
    | 'contact'
    | 'askPromos'
    | 'showReview'
    | 'alertAt'
    | 'active'
  >
> & {
  questions?: Array<Partial<FormQuestion>>;
};

/** Guarda la pregunta como estaba al contestarla */
export interface FormAnswer {
  questionId: string;
  label: string;
  kind: FormQuestionKind;
  value: string[];
}

export interface FormResponse {
  id: string;
  organizationId: string;
  branchId: string;
  formId: string;
  /** Lo pone la página: reenviar la misma respuesta no la duplica */
  submissionId: string;
  at: string;
  answers: FormAnswer[];
  /** La calificación más baja que dio */
  rating: number | null;
  score: { correct: number; total: number } | null;
  customerId: string | null;
  name: string;
  phone: string;
  email: string;
  acceptsPromos: boolean;
}

export interface FormListItem extends FormRecord {
  responses: number;
  averageRating: number | null;
  lastResponseAt: string | null;
}

export interface FormsState {
  forms: FormListItem[];
  googleReviewUrl: string;
}

/** Lo que ve quien abre el enlace: sin las respuestas correctas */
export interface PublicForm {
  business: string;
  kind: FormKind;
  title: string;
  intro: string;
  questions: Array<Omit<FormQuestion, 'correct'>>;
  contact: FormContact;
  askPromos: boolean;
}

export interface SubmitFormInput {
  submissionId: string;
  /** Por id de pregunta */
  answers: Record<string, string[]>;
  name?: string;
  phone?: string;
  email?: string;
  acceptsPromos?: boolean;
  /** Casilla invisible: solo la llenan los robots */
  website?: string;
}

export interface FormSubmitted {
  thanks: string;
  score: { correct: number; total: number } | null;
  googleReviewUrl: string | null;
}

export const DEFAULT_FORM_THANKS = '¡Gracias por tu respuesta!';

const question = (
  kind: FormQuestionKind,
  label: string,
  options: string[] = [],
  required = true,
  correct: number | null = null,
): Omit<FormQuestion, 'id'> => ({ kind, label, options, required, correct });

export interface FormTemplate {
  key: string;
  name: string;
  description: string;
  kind: FormKind;
  title: string;
  intro: string;
  questions: Array<Omit<FormQuestion, 'id'>>;
  contact: FormContact;
}

export const FORM_TEMPLATES: readonly FormTemplate[] = [
  {
    key: 'satisfaccion',
    name: '¿Cómo te atendimos?',
    description: 'Califica la comida, el servicio y el lugar. Te avisa si alguien salió molesto.',
    kind: 'encuesta',
    title: '¿Cómo estuvo tu visita?',
    intro: 'Te toma menos de un minuto y nos ayuda a mejorar.',
    questions: [
      question('estrellas', '¿Qué te pareció la comida?'),
      question('estrellas', '¿Cómo fue el servicio?'),
      question('estrellas', '¿Qué tal el lugar y la limpieza?'),
      question('texto', '¿Qué podemos mejorar?', [], false),
    ],
    contact: 'opcional',
  },
  {
    key: 'platillo',
    name: 'Opinión de un platillo nuevo',
    description: 'Prueba un platillo antes de dejarlo fijo en la carta.',
    kind: 'encuesta',
    title: 'Ayúdanos con un platillo nuevo',
    intro: '',
    questions: [
      question('estrellas', '¿Qué te pareció?'),
      question('opcion', '¿Lo volverías a pedir?', ['Sí', 'Tal vez', 'No']),
      question('opcion', '¿Qué te pareció el precio?', ['Barato', 'Justo', 'Caro']),
      question('texto', '¿Le cambiarías algo?', [], false),
    ],
    contact: 'no',
  },
  {
    key: 'eventos',
    name: 'Cotización de eventos',
    description: 'Recibe solicitudes para fiestas, grupos y banquetes.',
    kind: 'formulario',
    title: 'Cotiza tu evento con nosotros',
    intro: 'Cuéntanos qué necesitas y te contactamos.',
    questions: [
      question('fecha', '¿Para qué fecha?'),
      question('opcion', '¿Cuántas personas?', ['Hasta 20', '21 a 50', '51 a 100', 'Más de 100']),
      question('texto', 'Cuéntanos de tu evento', [], false),
    ],
    contact: 'obligatorio',
  },
  {
    key: 'trivia',
    name: 'Trivia para tus clientes',
    description: 'Preguntas con respuesta correcta. Al terminar ven cuántas acertaron.',
    kind: 'cuestionario',
    title: '¿Cuánto sabes de comida?',
    intro: 'Contesta y descubre cuántas aciertas.',
    questions: [
      question('opcion', '¿Cuál es el ingrediente principal del guacamole?', ['Aguacate', 'Tomate', 'Chile'], true, 0),
      question('opcion', '¿De qué está hecha la masa de las tortillas de maíz?', ['Trigo', 'Maíz nixtamalizado', 'Arroz'], true, 1),
    ],
    contact: 'opcional',
  },
  {
    key: 'blanco',
    name: 'Empezar en blanco',
    description: 'Escribe tus propias preguntas.',
    kind: 'formulario',
    title: '',
    intro: '',
    questions: [question('texto', '')],
    contact: 'opcional',
  },
];

export interface FormQuestionSummary {
  question: FormQuestion;
  answered: number;
  /** Solo en las de estrellas */
  average: number | null;
  /** Opciones o estrellas con cuántas veces se eligieron */
  counts: Array<{ label: string; count: number }>;
}

const average = (values: number[]) =>
  values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;

/** Resultados por pregunta. Las opciones que ya se quitaron siguen contando */
export function summarizeForm(
  form: Pick<FormRecord, 'questions'>,
  responses: ReadonlyArray<Pick<FormResponse, 'answers'>>,
): FormQuestionSummary[] {
  return form.questions.map((q) => {
    const values = responses
      .map((r) => r.answers.find((a) => a.questionId === q.id)?.value ?? [])
      .filter((v) => v.length > 0);
    const known =
      q.kind === 'estrellas'
        ? ['5', '4', '3', '2', '1']
        : q.kind === 'opcion' || q.kind === 'opciones'
          ? [...new Set([...q.options, ...values.flat()])]
          : [];
    return {
      question: q,
      answered: values.length,
      average: q.kind === 'estrellas' ? average(values.map((v) => Number(v[0]))) : null,
      counts: known.map((label) => ({
        label,
        count: values.filter((v) => v.includes(label)).length,
      })),
    };
  });
}

/** Promedio de todas las estrellas recibidas */
export function averageRating(
  responses: ReadonlyArray<Pick<FormResponse, 'answers'>>,
): number | null {
  return average(
    responses.flatMap((r) =>
      r.answers.filter((a) => a.kind === 'estrellas').map((a) => Number(a.value[0])),
    ),
  );
}

/** Solo direcciones de Google: el enlace se abre desde una página pública */
export function isGoogleReviewUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      /^(?:(?:www|search|maps)\.)?google\.(?:com|com\.[a-z]{2}|[a-z]{2}|co\.[a-z]{2})$|^g\.page$|^maps\.app\.goo\.gl$|^share\.google$|^g\.co$/.test(
        url.hostname,
      )
    );
  } catch {
    return false;
  }
}
