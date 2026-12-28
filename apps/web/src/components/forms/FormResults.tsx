'use client';

import { useMemo, useState } from 'react';
import { ArrowLeft, Trash2 } from 'lucide-react';
import {
  averageRating,
  summarizeForm,
  type FormQuestion,
  type FormQuestionSummary,
  type FormResponse,
} from '@mesa-norte/contracts';
import {
  Badge,
  BUTTON,
  DataTable,
  ExportButton,
  Facts,
  FormDialog,
  Kpis,
  MasterDetail,
  Notice,
  Tabs,
  type Column,
} from '@/components/suite/kit';
import { useResource } from '@/components/suite/hooks';
import { momentLabel } from '@/lib/inventory-units';
import { suiteApi } from '@/lib/suite-api';

const shown = (kind: FormQuestion['kind'], value: string[]) =>
  kind === 'fecha' ? (value[0] ?? '').split('-').reverse().join('/') : value.join(', ');

export function FormResults({
  branchId,
  formId,
  onBack,
}: {
  branchId: string;
  formId: string;
  onBack: () => void;
}) {
  const { data, error, loading, reload } = useResource(`${branchId}:${formId}`, () =>
    suiteApi.formResponses(branchId, formId),
  );
  const [view, setView] = useState<'resumen' | 'respuestas'>('resumen');
  const [selected, setSelected] = useState<string | null>(null);
  const [removing, setRemoving] = useState<FormResponse | null>(null);
  const summary = useMemo(() => (data ? summarizeForm(data.form, data.responses) : []), [data]);

  const header = (
    <button type="button" onClick={onBack} className={BUTTON.plain}>
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Volver
    </button>
  );
  if (!data) {
    return (
      <div className="space-y-4">
        {header}
        {error ? (
          <Notice kind="error">{error}</Notice>
        ) : (
          <p className="p-8 text-center text-sm text-[#48606A]">Cargando respuestas…</p>
        )}
      </div>
    );
  }
  const { form, responses } = data;
  const rating = averageRating(responses);
  const low = responses.filter((r) => r.rating !== null && r.rating <= form.alertAt).length;
  const hits = responses.filter((r) => r.score);
  const open = responses.find((r) => r.id === selected) ?? null;

  const columns: Array<Column<FormResponse>> = [
    { label: 'Fecha', value: (r) => momentLabel(r.at) },
    { label: 'Cliente', value: (r) => r.name || 'Sin nombre' },
    ...(rating !== null
      ? [
          {
            label: 'Calificación más baja',
            value: (r: FormResponse) => r.rating ?? '',
            render: (r: FormResponse) =>
              r.rating && (
                <Badge tone={r.rating <= Math.max(form.alertAt, 2) ? 'error' : 'ok'}>
                  {r.rating} de 5
                </Badge>
              ),
          },
        ]
      : []),
    ...(form.kind === 'cuestionario'
      ? [
          {
            label: 'Aciertos',
            value: (r: FormResponse) => (r.score ? `${r.score.correct} de ${r.score.total}` : ''),
          },
        ]
      : []),
  ];
  const exported: Array<Column<FormResponse>> = [
    ...columns,
    { label: 'Teléfono', value: (r) => r.phone },
    { label: 'Correo', value: (r) => r.email },
    { label: 'Acepta promociones', value: (r) => (r.acceptsPromos ? 'Sí' : 'No') },
    ...form.questions.map((q, i) => ({
      label: `${i + 1}. ${q.label}`,
      value: (r: FormResponse) =>
        shown(q.kind, r.answers.find((a) => a.questionId === q.id)?.value ?? []),
    })),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {header}
        <ExportButton name={`respuestas-${form.slug}`} rows={responses} columns={exported} />
      </div>
      <h2 className="break-words text-lg font-bold">{form.title}</h2>
      {error && <Notice kind="error">{error}</Notice>}
      <Kpis
        items={[
          { label: 'Respuestas', value: String(responses.length) },
          ...(rating !== null
            ? [
                { label: 'Calificación promedio', value: `${rating.toFixed(1)} de 5` },
                ...(form.alertAt > 0
                  ? [
                      {
                        label: `Con ${form.alertAt} estrellas o menos`,
                        value: String(low),
                        ...(low > 0 ? { tone: 'error' as const } : {}),
                      },
                    ]
                  : []),
              ]
            : []),
          ...(hits.length > 0
            ? [
                {
                  label: 'Aciertos promedio',
                  value: `${Math.round(
                    (hits.reduce((sum, r) => sum + r.score!.correct / r.score!.total, 0) /
                      hits.length) *
                      100,
                  )}%`,
                },
              ]
            : []),
        ]}
      />
      <Tabs
        label="Resultados"
        value={view}
        onChange={setView}
        tabs={[
          ['resumen', 'Resumen'],
          ['respuestas', 'Una por una'],
        ]}
      />
      {responses.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[#C3CDD2] bg-white p-10 text-center text-sm text-[#48606A]">
          Todavía nadie contesta. Comparte el enlace o imprime el QR.
        </p>
      ) : view === 'resumen' ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {summary.map((item) => (
            <QuestionResult key={item.question.id} item={item} responses={responses} />
          ))}
        </div>
      ) : (
        <MasterDetail
          title={open?.name || 'Respuesta'}
          hint="Elige una respuesta para verla completa."
          onClose={() => setSelected(null)}
          detail={
            open && (
              <div className="space-y-4">
                <Facts
                  rows={[
                    ['Fecha', momentLabel(open.at)],
                    open.phone !== '' && ['Teléfono', open.phone],
                    open.email !== '' && ['Correo', open.email],
                    form.askPromos && ['Acepta promociones', open.acceptsPromos ? 'Sí' : 'No'],
                  ]}
                />
                <dl className="space-y-3 text-sm">
                  {open.answers.map((a) => (
                    <div key={a.questionId}>
                      <dt className="text-[#48606A]">{a.label}</dt>
                      <dd className="whitespace-pre-line break-words font-semibold">
                        {a.kind === 'estrellas' ? `${a.value[0]} de 5` : shown(a.kind, a.value)}
                      </dd>
                    </div>
                  ))}
                </dl>
                <button type="button" onClick={() => setRemoving(open)} className={BUTTON.danger}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Eliminar respuesta
                </button>
              </div>
            )
          }
        >
          <DataTable
            rows={responses}
            columns={columns}
            rowKey={(r) => r.id}
            rowLabel={(r) => `respuesta de ${r.name || 'sin nombre'}, ${momentLabel(r.at)}`}
            selected={selected}
            onSelect={setSelected}
            loading={loading}
            empty=""
          />
        </MasterDetail>
      )}
      {removing && (
        <FormDialog
          title="Eliminar respuesta"
          submitLabel="Eliminar"
          danger
          onSubmit={async () => {
            await suiteApi.deleteFormResponse(branchId, form.id, removing.id);
            setSelected(null);
            await reload();
          }}
          onClose={() => setRemoving(null)}
        >
          <p className="text-sm">
            Deja de contar en los resultados y no se puede recuperar. Si el cliente se guardó en
            Clientes, su ficha se conserva.
          </p>
        </FormDialog>
      )}
    </div>
  );
}

function QuestionResult({
  item: { question, answered, average, counts },
  responses,
}: {
  item: FormQuestionSummary;
  responses: FormResponse[];
}) {
  const written = counts.length
    ? []
    : responses
        .map((r) => ({ r, a: r.answers.find((x) => x.questionId === question.id) }))
        .filter((x) => x.a)
        .slice(0, 5);
  return (
    <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
      <div>
        <h3 className="break-words text-sm font-bold">{question.label}</h3>
        <p className="text-sm text-[#48606A]">
          {average !== null && `Promedio ${average.toFixed(1)} de 5 · `}
          {answered} {answered === 1 ? 'respuesta' : 'respuestas'}
        </p>
      </div>
      {counts.length > 0 && (
        <ul className="space-y-2 text-sm">
          {counts.map(({ label, count }) => {
            const percent = answered ? Math.round((count / answered) * 100) : 0;
            const right = question.correct !== null && question.options[question.correct] === label;
            return (
              <li key={label}>
                <div className="flex justify-between gap-3">
                  <span className="min-w-0 break-words">
                    {question.kind === 'estrellas'
                      ? `${label} ${label === '1' ? 'estrella' : 'estrellas'}`
                      : label}
                    {right && <span className="font-semibold text-[#0B6640]"> (correcta)</span>}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {count} · {percent}%
                  </span>
                </div>
                <div aria-hidden="true" className="mt-1 h-2 rounded bg-[#EDF1F3]">
                  <div className="h-2 rounded bg-[#103D40]" style={{ width: `${percent}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {written.length > 0 && (
        <ul className="divide-y divide-[#EDF1F3] text-sm">
          {written.map(({ r, a }) => (
            <li key={r.id} className="py-2">
              <p className="whitespace-pre-line break-words">{shown(a!.kind, a!.value)}</p>
              <p className="text-xs text-[#48606A]">
                {r.name || 'Sin nombre'} · {momentLabel(r.at)}
              </p>
            </li>
          ))}
          {answered > written.length && (
            <li className="pt-2 text-xs text-[#48606A]">
              Las demás están en «Una por una» y en el archivo que exportas.
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
