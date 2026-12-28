'use client';

import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import {
  DEFAULT_FORM_THANKS,
  FORM_CONTACT_LABELS,
  FORM_KIND_LABELS,
  FORM_QUESTION_LABELS,
  type FormContact,
  type FormKind,
  type FormQuestion,
  type FormQuestionKind,
  type FormRecord,
  type FormTemplate,
  type SaveFormInput,
} from '@mesa-norte/contracts';
import { BUTTON, Field, INPUT, Notice, Toggle } from '@/components/suite/kit';

type Draft = FormQuestion;

const CARD = 'space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-4';
const ICON =
  'inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[#C3CDD2] bg-white hover:bg-[#F6F7F9] disabled:opacity-40';
const choices = (kind: FormQuestionKind) => kind === 'opcion' || kind === 'opciones';
let drafts = 0;
/** El id provisional lo cambia el servidor al guardar */
const blank = (kind: FormQuestionKind): Draft => ({
  id: `nueva-${++drafts}`,
  kind,
  label: '',
  required: true,
  options: choices(kind) ? ['', ''] : [],
  correct: null,
});

export function FormEditor({
  form,
  template,
  hasReviewUrl,
  onSave,
  onCancel,
}: {
  form: FormRecord | null;
  template: FormTemplate | null;
  hasReviewUrl: boolean;
  onSave: (input: SaveFormInput) => Promise<void>;
  onCancel: () => void;
}) {
  const start = form ?? template;
  const [kind, setKind] = useState<FormKind>(start?.kind ?? 'encuesta');
  const [title, setTitle] = useState(start?.title ?? '');
  const [intro, setIntro] = useState(start?.intro ?? '');
  const [thanks, setThanks] = useState(form?.thanks ?? DEFAULT_FORM_THANKS);
  const [contact, setContact] = useState<FormContact>(start?.contact ?? 'opcional');
  const [askPromos, setAskPromos] = useState(form?.askPromos ?? false);
  const [showReview, setShowReview] = useState(form?.showReview ?? false);
  const [alertAt, setAlertAt] = useState(form?.alertAt ?? 3);
  const [active, setActive] = useState(form?.active ?? true);
  const [questions, setQuestions] = useState<Draft[]>(
    () => form?.questions ?? (template?.questions ?? []).map((q) => ({ ...q, id: blank(q.kind).id })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const quiz = kind === 'cuestionario';

  const change = (index: number, next: Partial<Draft>) =>
    setQuestions(questions.map((q, i) => (i === index ? { ...q, ...next } : q)));
  const move = (index: number, by: number) => {
    const next = [...questions];
    const [moved] = next.splice(index, 1);
    next.splice(index + by, 0, moved!);
    setQuestions(next);
  };
  const pickKind = (next: FormKind) => {
    setKind(next);
    if (next !== 'cuestionario') return;
    setQuestions(
      questions.map((q) => ({
        ...q,
        kind: 'opcion',
        options: q.options.length ? q.options : ['', ''],
      })),
    );
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave({
        ...(form ? {} : { kind }),
        title,
        intro,
        thanks,
        contact,
        askPromos,
        showReview,
        alertAt,
        active,
        questions,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar. Intenta de nuevo.');
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="mx-auto max-w-3xl space-y-4"
    >
      <section className={CARD}>
        {!form && (
          <Field label="Tipo">
            <select
              value={kind}
              onChange={(e) => pickKind(e.target.value as FormKind)}
              className={INPUT}
            >
              {Object.entries(FORM_KIND_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Título">
          <input
            required
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className={INPUT}
          />
        </Field>
        <Field label="Texto de bienvenida (opcional)">
          <textarea
            maxLength={500}
            rows={2}
            value={intro}
            onChange={(e) => setIntro(e.target.value)}
            className={`${INPUT} h-auto py-2`}
          />
        </Field>
      </section>

      <h2 className="text-base font-bold">Preguntas</h2>
      {questions.map((q, index) => (
        <fieldset key={q.id} className={CARD}>
          <legend className="sr-only">Pregunta {index + 1}</legend>
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold">Pregunta {index + 1}</p>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={index === 0}
                onClick={() => move(index, -1)}
                aria-label={`Subir pregunta ${index + 1}`}
                className={ICON}
              >
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={index === questions.length - 1}
                onClick={() => move(index, 1)}
                aria-label={`Bajar pregunta ${index + 1}`}
                className={ICON}
              >
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setQuestions(questions.filter((_, i) => i !== index))}
                aria-label={`Quitar pregunta ${index + 1}`}
                className={`${ICON} text-[#9B1C1C]`}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
          <Field label="Pregunta">
            <input
              required
              maxLength={200}
              value={q.label}
              onChange={(e) => change(index, { label: e.target.value })}
              className={INPUT}
            />
          </Field>
          {!quiz && (
            <Field label="Cómo se contesta">
              <select
                value={q.kind}
                onChange={(e) => {
                  const next = e.target.value as FormQuestionKind;
                  change(index, {
                    kind: next,
                    options: choices(next) ? (q.options.length ? q.options : ['', '']) : [],
                  });
                }}
                className={INPUT}
              >
                {Object.entries(FORM_QUESTION_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {choices(q.kind) && (
            <div className="space-y-2">
              <p className="text-sm font-semibold">
                Opciones{quiz && ': marca la respuesta correcta'}
              </p>
              {q.options.map((option, at) => (
                <div key={at} className="flex items-center gap-2">
                  {quiz && (
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center">
                      <input
                        type="radio"
                        name={`correcta-${q.id}`}
                        checked={q.correct === at}
                        onChange={() => change(index, { correct: at })}
                        aria-label={`La opción ${at + 1} es la correcta`}
                        className="h-5 w-5 accent-[#0B6640]"
                      />
                    </span>
                  )}
                  <input
                    maxLength={120}
                    value={option}
                    onChange={(e) =>
                      change(index, {
                        options: q.options.map((o, i) => (i === at ? e.target.value : o)),
                      })
                    }
                    aria-label={`Opción ${at + 1} de la pregunta ${index + 1}`}
                    className={INPUT}
                  />
                  <button
                    type="button"
                    disabled={q.options.length <= 2}
                    onClick={() =>
                      change(index, {
                        options: q.options.filter((_, i) => i !== at),
                        correct:
                          q.correct === null || q.correct === at
                            ? null
                            : q.correct - (q.correct > at ? 1 : 0),
                      })
                    }
                    aria-label={`Quitar opción ${at + 1}`}
                    className={`${ICON} shrink-0`}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
              {q.options.length < 12 && (
                <button
                  type="button"
                  onClick={() => change(index, { options: [...q.options, ''] })}
                  className="min-h-[44px] text-sm font-semibold text-[#134B9A] underline"
                >
                  Agregar opción
                </button>
              )}
            </div>
          )}
          <Toggle
            label="Es obligatoria"
            checked={q.required}
            onChange={(required) => change(index, { required })}
          />
        </fieldset>
      ))}
      {questions.length < 20 && (
        <button
          type="button"
          onClick={() => setQuestions([...questions, blank(quiz ? 'opcion' : 'estrellas')])}
          className={BUTTON.plain}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Agregar pregunta
        </button>
      )}

      <section className={CARD}>
        <h2 className="text-base font-bold">Datos del cliente</h2>
        <Field
          label="Nombre, teléfono y correo"
          hint="Quien deja su nombre y teléfono se guarda en Clientes."
        >
          <select
            value={contact}
            onChange={(e) => setContact(e.target.value as FormContact)}
            className={INPUT}
          >
            {Object.entries(FORM_CONTACT_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        {contact !== 'no' && (
          <Toggle
            label="Preguntar si quiere recibir promociones"
            checked={askPromos}
            onChange={setAskPromos}
          />
        )}
      </section>

      <section className={CARD}>
        <h2 className="text-base font-bold">Al terminar</h2>
        <Field label="Mensaje de agradecimiento">
          <input
            maxLength={300}
            value={thanks}
            onChange={(e) => setThanks(e.target.value)}
            className={INPUT}
          />
        </Field>
        <Toggle
          label="Invitar a dejar una reseña en Google"
          checked={showReview}
          onChange={setShowReview}
        />
        {showReview && !hasReviewUrl && (
          <Notice kind="warn">
            Guarda tu enlace en la pestaña «Reseñas en Google» para que aparezca la invitación.
          </Notice>
        )}
        {questions.some((q) => q.kind === 'estrellas') && (
          <Field
            label="Avisarme de calificaciones bajas"
            hint="Crea una tarea urgente y, si diste de alta tu número en WhatsApp e IA, te escribe."
          >
            <select
              value={alertAt}
              onChange={(e) => setAlertAt(Number(e.target.value))}
              className={INPUT}
            >
              <option value={0}>No avisar</option>
              <option value={1}>Con 1 estrella</option>
              <option value={2}>Con 2 estrellas o menos</option>
              <option value={3}>Con 3 estrellas o menos</option>
              <option value={4}>Con 4 estrellas o menos</option>
            </select>
          </Field>
        )}
        <Toggle label="Recibir respuestas" checked={active} onChange={setActive} />
      </section>

      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex justify-end gap-2 pb-6">
        <button type="button" onClick={onCancel} disabled={busy} className={BUTTON.plain}>
          Cancelar
        </button>
        <button type="submit" disabled={busy} className={BUTTON.primary}>
          {busy ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </form>
  );
}
