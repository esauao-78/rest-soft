'use client';

import { useState } from 'react';
import { BarChart3, Pencil, Plus, QrCode, Star, Trash2 } from 'lucide-react';
import {
  FORM_KIND_LABELS,
  FORM_TEMPLATES,
  type FormListItem,
  type FormTemplate,
} from '@mesa-norte/contracts';
import { FormEditor } from '@/components/forms/FormEditor';
import { FormResults } from '@/components/forms/FormResults';
import { QrDialog } from '@/components/forms/QrDialog';
import { Badge, BUTTON, Field, FormDialog, INPUT, Notice, Tabs } from '@/components/suite/kit';
import { useResource, useUrlTab } from '@/components/suite/hooks';
import { momentLabel } from '@/lib/inventory-units';
import { suiteApi } from '@/lib/suite-api';

type Screen =
  | { name: 'lista' }
  | { name: 'plantillas' }
  | { name: 'editor'; form: FormListItem | null; template: FormTemplate | null }
  | { name: 'resultados'; form: FormListItem };

export const publicFormUrl = (slug: string) => `${window.location.origin}/f/${slug}`;

export function FormsPanel({ branchId, businessName }: { branchId: string; businessName: string }) {
  const { data, error, reload } = useResource(branchId, () => suiteApi.forms(branchId));
  const [tab, setTab] = useUrlTab(['formularios', 'resenas'] as const, 'formularios');
  const [screen, setScreen] = useState<Screen>({ name: 'lista' });
  const [qr, setQr] = useState<{ title: string; url: string } | null>(null);
  const [removing, setRemoving] = useState<FormListItem | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  if (!data) {
    return error ? (
      <Notice kind="error">{error}</Notice>
    ) : (
      <p className="p-8 text-center text-sm text-[#48606A]">Cargando formularios…</p>
    );
  }
  const back = () => {
    setScreen({ name: 'lista' });
    void reload();
  };

  if (screen.name === 'editor') {
    return (
      <FormEditor
        form={screen.form}
        template={screen.template}
        hasReviewUrl={data.googleReviewUrl !== ''}
        onSave={async (input) => {
          const { form } = await suiteApi.saveForm(branchId, screen.form?.id ?? null, input);
          await reload();
          setScreen({ name: 'lista' });
          setMessage(`«${form.title}» se guardó.`);
          if (!screen.form) setQr({ title: form.title, url: publicFormUrl(form.slug) });
        }}
        onCancel={back}
      />
    );
  }
  if (screen.name === 'resultados') {
    return <FormResults branchId={branchId} formId={screen.form.id} onBack={back} />;
  }
  if (screen.name === 'plantillas') {
    return (
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold">¿Con qué quieres empezar?</h2>
          <button type="button" onClick={back} className={BUTTON.plain}>
            Cancelar
          </button>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FORM_TEMPLATES.map((template) => (
            <li key={template.key}>
              <button
                type="button"
                onClick={() => setScreen({ name: 'editor', form: null, template })}
                className="flex h-full w-full flex-col items-start gap-2 rounded-xl border border-[#DFE5E8] bg-white p-4 text-left hover:border-[#103D40]"
              >
                <span className="text-sm font-bold">{template.name}</span>
                <span className="text-sm text-[#48606A]">{template.description}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      {error && <Notice kind="error">{error}</Notice>}
      {message && (
        <Notice kind="ok" onClose={() => setMessage(null)}>
          {message}
        </Notice>
      )}
      <Tabs
        label="Secciones"
        value={tab}
        onChange={setTab}
        tabs={[
          ['formularios', 'Formularios y encuestas'],
          ['resenas', 'Reseñas en Google'],
        ]}
      />
      {tab === 'resenas' ? (
        <ReviewLink
          url={data.googleReviewUrl}
          onSave={async (url) => {
            await suiteApi.saveGoogleReview(branchId, url);
            await reload();
          }}
          onQr={() => setQr({ title: 'Cuéntanos cómo te fue en Google', url: data.googleReviewUrl })}
        />
      ) : (
        <>
          <button
            type="button"
            onClick={() => setScreen({ name: 'plantillas' })}
            className={BUTTON.primary}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Crear
          </button>
          {data.forms.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#C3CDD2] bg-white p-10 text-center text-sm text-[#48606A]">
              Crea tu primera encuesta, imprime su QR y ponlo en las mesas. Aquí verás cuántos
              contestan y cómo te califican.
            </p>
          ) : (
            <ul className="divide-y divide-[#EDF1F3] rounded-xl border border-[#DFE5E8] bg-white">
              {data.forms.map((form) => (
                <li key={form.id} className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1 basis-64">
                    <p className="break-words text-sm font-bold">{form.title}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#48606A]">
                      <Badge tone={form.active ? 'ok' : 'muted'}>
                        {form.active ? 'Activo' : 'Apagado'}
                      </Badge>
                      <span>{FORM_KIND_LABELS[form.kind]}</span>
                      <span>
                        {form.responses} {form.responses === 1 ? 'respuesta' : 'respuestas'}
                      </span>
                      {form.averageRating !== null && (
                        <span className="inline-flex items-center gap-1 font-semibold text-[#162A32]">
                          <Star className="h-4 w-4 fill-[#E8A33D] text-[#E8A33D]" aria-hidden="true" />
                          {form.averageRating.toFixed(1)} de 5
                        </span>
                      )}
                      {form.lastResponseAt && <span>Última: {momentLabel(form.lastResponseAt)}</span>}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setScreen({ name: 'resultados', form })}
                      aria-label={`Ver respuestas de ${form.title}`}
                      className={BUTTON.plain}
                    >
                      <BarChart3 className="h-4 w-4" aria-hidden="true" />
                      Respuestas
                    </button>
                    <button
                      type="button"
                      onClick={() => setQr({ title: form.title, url: publicFormUrl(form.slug) })}
                      aria-label={`Enlace y QR de ${form.title}`}
                      className={BUTTON.plain}
                    >
                      <QrCode className="h-4 w-4" aria-hidden="true" />
                      QR
                    </button>
                    <button
                      type="button"
                      onClick={() => setScreen({ name: 'editor', form, template: null })}
                      aria-label={`Editar ${form.title}`}
                      className={BUTTON.plain}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRemoving(form)}
                      aria-label={`Eliminar ${form.title}`}
                      className={BUTTON.danger}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {qr && <QrDialog {...qr} businessName={businessName} onClose={() => setQr(null)} />}
      {removing && (
        <FormDialog
          title="Eliminar"
          submitLabel="Eliminar"
          danger
          onSubmit={async () => {
            await suiteApi.deleteForm(branchId, removing.id);
            await reload();
            setMessage(`«${removing.title}» se eliminó.`);
          }}
          onClose={() => setRemoving(null)}
        >
          <p className="text-sm">
            Se elimina «{removing.title}» con {removing.responses}{' '}
            {removing.responses === 1 ? 'respuesta' : 'respuestas'}, y su QR deja de funcionar. No se
            puede deshacer. Si solo quieres dejar de recibir respuestas, apágalo desde Editar.
          </p>
        </FormDialog>
      )}
    </div>
  );
}

function ReviewLink({
  url,
  onSave,
  onQr,
}: {
  url: string;
  onSave: (url: string) => Promise<void>;
  onQr: () => void;
}) {
  const [value, setValue] = useState(url);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setMessage(null);
        onSave(value.trim())
          .then(() => setMessage({ kind: 'ok', text: 'Enlace guardado.' }))
          .catch((err: unknown) =>
            setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'No se pudo guardar.' }),
          )
          .finally(() => setBusy(false));
      }}
      className="max-w-2xl space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-4"
    >
      {message && <Notice kind={message.kind}>{message.text}</Notice>}
      <Field
        label="Tu enlace para pedir reseñas"
        hint="En Google, entra a tu Perfil de Empresa, elige «Pedir reseñas» y copia el enlace."
      >
        <input
          type="url"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="https://g.page/r/…/review"
          className={INPUT}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={BUTTON.primary}>
          {busy ? 'Guardando…' : 'Guardar enlace'}
        </button>
        {url && (
          <button type="button" onClick={onQr} className={BUTTON.plain}>
            <QrCode className="h-4 w-4" aria-hidden="true" />
            QR para imprimir
          </button>
        )}
      </div>
      <div className="space-y-2 text-sm text-[#48606A]">
        <p>Con el enlace guardado puedes invitar a tus clientes de tres formas:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Imprimir su QR para las mesas o la cuenta.</li>
          <li>Mostrar la invitación al terminar una encuesta. Se activa al editarla.</li>
          <li>Pedirla por WhatsApp después de pagar, desde Automatizaciones.</li>
        </ul>
        <p>
          La invitación se muestra igual a quien te calificó bien o mal, y no debe ofrecer regalos ni
          descuentos: Google puede borrar tus reseñas si lo haces.
        </p>
      </div>
    </form>
  );
}
