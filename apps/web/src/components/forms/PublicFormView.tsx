'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Star } from 'lucide-react';
import type { FormSubmitted, PublicForm } from '@mesa-norte/contracts';
import { suiteApi } from '@/lib/suite-api';

const INPUT =
  'w-full rounded-xl border border-[#8FA0A8] bg-white px-3 py-3 text-base text-[#162A32]';
const BUTTON =
  'inline-flex min-h-[52px] w-full items-center justify-center rounded-xl bg-[#BD400D] px-5 text-base font-bold text-white hover:bg-[#9F350A] disabled:opacity-60';
const CARD = 'space-y-3 rounded-2xl border border-[#DFE5E8] bg-white p-5';

const newSubmission = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Página que abre el cliente desde el enlace o el QR */
export function PublicFormView({ slug }: { slug: string }) {
  const [form, setForm] = useState<PublicForm | null>(null);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [contact, setContact] = useState({ name: '', phone: '', email: '', website: '' });
  const [promos, setPromos] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<FormSubmitted | null>(null);
  // Si falla la red, al reintentar se manda el mismo envío y no se duplica
  const submission = useRef('');
  const thanks = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let active = true;
    suiteApi
      .publicForm(slug)
      .then((loaded) => active && setForm(loaded))
      .catch(
        (err: unknown) =>
          active && setError(err instanceof Error ? err.message : 'No se pudo abrir. Intenta de nuevo.'),
      );
    return () => {
      active = false;
    };
  }, [slug]);
  useEffect(() => {
    if (done) thanks.current?.focus();
  }, [done]);

  const answer = (id: string, value: string[]) => setAnswers((prev) => ({ ...prev, [id]: value }));
  const submit = async () => {
    const missing = form!.questions.find((q) => q.required && !answers[q.id]?.some((v) => v.trim()));
    if (missing) {
      setError(`Falta contestar: ${missing.label}`);
      return;
    }
    submission.current ||= newSubmission();
    setBusy(true);
    setError(null);
    try {
      setDone(
        await suiteApi.submitForm(slug, {
          submissionId: submission.current,
          answers,
          ...contact,
          acceptsPromos: promos,
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar. Intenta de nuevo.');
      setBusy(false);
    }
  };

  if (!form) {
    return (
      <main id="contenido-principal" className="mx-auto max-w-lg p-6 text-center text-base">
        {error ? <p role="alert">{error}</p> : <p>Cargando…</p>}
      </main>
    );
  }
  if (done) {
    return (
      <main id="contenido-principal" className="mx-auto max-w-lg space-y-4 p-4 pt-10">
        <div className={`${CARD} text-center`}>
          <CheckCircle2 className="mx-auto h-12 w-12 text-[#0B6640]" aria-hidden="true" />
          <h1 ref={thanks} tabIndex={-1} className="break-words text-xl font-bold outline-none">
            {done.thanks}
          </h1>
          {done.score && (
            <p className="text-base">
              Acertaste{' '}
              <b>
                {done.score.correct} de {done.score.total}
              </b>
              .
            </p>
          )}
          <p className="text-sm text-[#48606A]">{form.business}</p>
        </div>
        {done.googleReviewUrl && (
          <div className={`${CARD} text-center`}>
            <p className="text-base">¿Quieres contar tu experiencia en Google?</p>
            <a href={done.googleReviewUrl} target="_blank" rel="noreferrer" className={BUTTON}>
              Escribir reseña en Google
            </a>
          </div>
        )}
      </main>
    );
  }

  const optional = form.contact === 'opcional' && !promos;
  return (
    <main id="contenido-principal" className="mx-auto max-w-lg p-4 pb-10 pt-6">
      <header className="mb-5 space-y-1">
        <p className="text-sm font-semibold text-[#48606A]">{form.business}</p>
        <h1 className="break-words text-2xl font-bold">{form.title}</h1>
        {form.intro && <p className="whitespace-pre-line break-words text-base">{form.intro}</p>}
      </header>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="space-y-4"
      >
        {form.questions.map((q) => {
          const value = answers[q.id] ?? [];
          const title = (
            <>
              {q.label}
              {!q.required && <span className="font-normal text-[#48606A]"> (opcional)</span>}
            </>
          );
          if (q.kind === 'texto' || q.kind === 'fecha') {
            return (
              <div key={q.id} className={CARD}>
                <label htmlFor={q.id} className="block break-words text-base font-semibold">
                  {title}
                </label>
                {q.kind === 'texto' ? (
                  <textarea
                    id={q.id}
                    rows={3}
                    maxLength={1000}
                    value={value[0] ?? ''}
                    onChange={(e) => answer(q.id, [e.target.value])}
                    className={INPUT}
                  />
                ) : (
                  <input
                    id={q.id}
                    type="date"
                    value={value[0] ?? ''}
                    onChange={(e) => answer(q.id, [e.target.value])}
                    className={INPUT}
                  />
                )}
              </div>
            );
          }
          return (
            <fieldset key={q.id} className={CARD}>
              <legend className="float-left mb-3 w-full break-words text-base font-semibold">
                {title}
              </legend>
              {q.kind === 'estrellas' ? (
                <div className="clear-both flex justify-between gap-1">
                  {['1', '2', '3', '4', '5'].map((n) => (
                    <label
                      key={n}
                      className="flex h-14 flex-1 cursor-pointer items-center justify-center rounded-xl focus-within:ring-2 focus-within:ring-[#103D40]"
                    >
                      <input
                        type="radio"
                        name={q.id}
                        checked={value[0] === n}
                        onChange={() => answer(q.id, [n])}
                        className="sr-only"
                      />
                      <span className="sr-only">
                        {n} {n === '1' ? 'estrella' : 'estrellas'}
                      </span>
                      <Star
                        aria-hidden="true"
                        className={`h-10 w-10 ${
                          Number(value[0] ?? 0) >= Number(n)
                            ? 'fill-[#E8A33D] text-[#B87514]'
                            : 'fill-white text-[#7B8E97]'
                        }`}
                      />
                    </label>
                  ))}
                </div>
              ) : (
                <div className="clear-both space-y-2">
                  {q.options.map((option) => {
                    const checked = value.includes(option);
                    const many = q.kind === 'opciones';
                    return (
                      <label
                        key={option}
                        className={`flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-base ${
                          checked ? 'border-[#103D40] bg-[#E9F1F1]' : 'border-[#C3CDD2]'
                        }`}
                      >
                        <input
                          type={many ? 'checkbox' : 'radio'}
                          name={q.id}
                          checked={checked}
                          onChange={() =>
                            answer(
                              q.id,
                              !many
                                ? [option]
                                : checked
                                  ? value.filter((v) => v !== option)
                                  : [...value, option],
                            )
                          }
                          className="h-5 w-5 shrink-0 accent-[#103D40]"
                        />
                        <span className="min-w-0 break-words">{option}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </fieldset>
          );
        })}

        {form.contact !== 'no' && (
          <section className={CARD}>
            <h2 className="text-base font-semibold">
              Tus datos{optional && <span className="font-normal text-[#48606A]"> (opcional)</span>}
            </h2>
            <label className="block text-sm font-semibold">
              Nombre
              <input
                autoComplete="name"
                maxLength={80}
                value={contact.name}
                onChange={(e) => setContact({ ...contact, name: e.target.value })}
                className={`${INPUT} mt-1 font-normal`}
              />
            </label>
            <label className="block text-sm font-semibold">
              Teléfono (10 dígitos)
              <input
                type="tel"
                autoComplete="tel-national"
                maxLength={30}
                value={contact.phone}
                onChange={(e) => setContact({ ...contact, phone: e.target.value })}
                className={`${INPUT} mt-1 font-normal`}
              />
            </label>
            <label className="block text-sm font-semibold">
              Correo (opcional)
              <input
                type="email"
                autoComplete="email"
                maxLength={120}
                value={contact.email}
                onChange={(e) => setContact({ ...contact, email: e.target.value })}
                className={`${INPUT} mt-1 font-normal`}
              />
            </label>
            {form.askPromos && (
              <label className="flex cursor-pointer items-start gap-3 py-2 text-sm">
                <input
                  type="checkbox"
                  checked={promos}
                  onChange={(e) => setPromos(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[#103D40]"
                />
                <span>
                  Acepto recibir promociones de {form.business} por WhatsApp y correo. Puedo darme de
                  baja cuando quiera.
                </span>
              </label>
            )}
            <p className="text-xs text-[#48606A]">
              {form.business} guarda tus datos para atender tu respuesta.
            </p>
          </section>
        )}
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <input
            tabIndex={-1}
            autoComplete="off"
            name="website"
            value={contact.website}
            onChange={(e) => setContact({ ...contact, website: e.target.value })}
          />
        </div>
        {error && (
          <p role="alert" className="rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3 text-base text-[#9B1C1C]">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy} className={BUTTON}>
          {busy ? 'Enviando…' : 'Enviar'}
        </button>
      </form>
    </main>
  );
}
