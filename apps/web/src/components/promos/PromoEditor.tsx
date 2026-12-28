'use client';

import { useState } from 'react';
import { ImagePlus, Sparkles } from 'lucide-react';
import {
  couponIsActiveOn,
  PROMO_BUTTON_LABELS,
  PROMO_BUTTON_TEXT,
  PROMO_LIMITS as LIMITS,
  STORE_DESIGN_LIMITS,
  STORE_FONT_LABELS,
  STORE_FONTS,
  type PromoButtonKind,
  type PromoDraft,
  type PromoPage,
  type PromoPagesState,
  type PromoTemplate,
  type SavePromoInput,
  type StoreFont,
} from '@mesa-norte/contracts';
import { DateInputMx } from '@/components/common/DateInputMx';
import { PromoView } from '@/components/promos/PromoView';
import { BUTTON, Field, INPUT, Notice, Tabs, Toggle } from '@/components/suite/kit';
import { apiClient } from '@/lib/api-client';
import { prepareImage } from '@/lib/prepare-image';
import { suiteApi } from '@/lib/suite-api';

type Draft = Required<SavePromoInput>;

const CARD = 'space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-4';
const COLORS = [
  ['primary', 'Principal'],
  ['accent', 'Botón'],
  ['background', 'Fondo'],
] as const;
const reason = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

export function PromoEditor({
  branchId,
  businessName,
  state,
  page,
  template,
  onReload,
  onSave,
  onCancel,
}: {
  branchId: string;
  businessName: string;
  state: PromoPagesState;
  page: PromoPage | null;
  template: PromoTemplate | null;
  onReload: () => Promise<unknown>;
  onSave: (input: SavePromoInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => {
    const { content } = template ?? {};
    const kind = template?.buttonKind ?? 'ninguno';
    return {
      title: page?.title ?? content?.title ?? '',
      subtitle: page?.subtitle ?? content?.subtitle ?? '',
      body: page?.body ?? content?.body ?? '',
      highlights: page?.highlights ?? content?.highlights ?? [],
      terms: page?.terms ?? content?.terms ?? '',
      imageId: page?.imageId ?? null,
      primary: page?.primary ?? content?.primary ?? '#103D40',
      accent: page?.accent ?? content?.accent ?? '#BD400D',
      background: page?.background ?? content?.background ?? '#F6F7F9',
      font: page?.font ?? content?.font ?? 'moderna',
      buttonKind: page?.buttonKind ?? (kind === 'pedir' && !state.hasStore ? 'ninguno' : kind),
      buttonText: page?.buttonText ?? PROMO_BUTTON_TEXT[kind],
      phone: page?.phone ?? state.pages.find((p) => p.phone)?.phone ?? '',
      formId: page?.formId ?? null,
      couponCode: page?.couponCode ?? null,
      endsOn: page?.endsOn ?? '',
      published: page?.published ?? true,
    };
  });
  // Se escribe un punto por renglón; se separan al mostrar y guardar
  const [points, setPoints] = useState(draft.highlights.join('\n'));
  const [brief, setBrief] = useState('');
  const [previous, setPrevious] = useState<PromoDraft | null>(null);
  const [view, setView] = useState<'editar' | 'vista'>('editar');
  const [busy, setBusy] = useState<'ia' | 'foto' | 'guardar' | null>(null);
  const [error, setError] = useState<{ at: 'ia' | 'foto' | 'guardar'; text: string } | null>(null);

  const edit = (next: Partial<Draft>) => setDraft((prev) => ({ ...prev, ...next }));
  const highlights = points
    .split('\n')
    .map((text) => text.trim().slice(0, LIMITS.highlight))
    .filter(Boolean)
    .slice(0, LIMITS.highlights);
  const applyTexts = (texts: PromoDraft) => {
    edit(texts);
    setPoints(texts.highlights.join('\n'));
  };
  const run = async (at: 'ia' | 'foto' | 'guardar', task: () => Promise<void>, fallback: string) => {
    setBusy(at);
    setError(null);
    try {
      await task();
    } catch (err) {
      setError({ at, text: reason(err, fallback) });
    } finally {
      setBusy(null);
    }
  };
  const problem = (at: 'ia' | 'foto' | 'guardar') =>
    error?.at === at && <Notice kind="error">{error.text}</Notice>;

  const write = () =>
    run(
      'ia',
      async () => {
        const { draft: texts } = await suiteApi.draftPromoPage(branchId, {
          brief,
          couponCode: draft.couponCode,
          endsOn: draft.endsOn,
        });
        setPrevious({
          title: draft.title,
          subtitle: draft.subtitle,
          body: draft.body,
          highlights,
          terms: draft.terms,
          buttonText: draft.buttonText,
        });
        applyTexts({ ...texts, buttonText: texts.buttonText || draft.buttonText });
        // Actualiza los créditos que quedan
        void onReload();
      },
      'No se pudieron escribir los textos. Intenta de nuevo.',
    );
  const addPhoto = (file: File) =>
    run(
      'foto',
      async () => {
        const data = await prepareImage(file, 'foto');
        const { storeDesign } = await apiClient.addStoreImage(branchId, 'foto', data);
        const added = storeDesign.images.filter((i) => i.kind === 'foto').at(-1);
        await onReload();
        if (added) edit({ imageId: added.id });
      },
      'No se pudo subir la foto. Intenta de nuevo.',
    );
  const pickButton = (kind: PromoButtonKind) =>
    edit({
      buttonKind: kind,
      // Conserva el texto si la persona ya lo cambió
      ...(draft.buttonText === PROMO_BUTTON_TEXT[draft.buttonKind] || !draft.buttonText
        ? { buttonText: PROMO_BUTTON_TEXT[kind] }
        : {}),
    });

  const canWrite = Boolean(state.ai.source || state.ai.simulated);
  const needsPhone = draft.buttonKind === 'whatsapp' || draft.buttonKind === 'llamar';
  const coupon = state.coupons.find((c) => c.code === draft.couponCode);
  const couponLive = coupon && couponIsActiveOn(coupon, state.today);

  return (
    <div className="space-y-4">
      <div className="lg:hidden">
        <Tabs
          label="Edición"
          value={view}
          onChange={setView}
          tabs={[
            ['editar', 'Editar'],
            ['vista', 'Vista previa'],
          ]}
        />
      </div>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_390px] lg:items-start lg:gap-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(
              'guardar',
              () => onSave({ ...draft, highlights }),
              'No se pudo guardar. Intenta de nuevo.',
            );
          }}
          className={`space-y-4 ${view === 'vista' ? 'hidden lg:block' : ''}`}
        >
          <section className={CARD}>
            <h2 className="text-base font-bold">Escribir con IA</h2>
            <Field
              label="¿De qué trata tu promoción?"
              hint="Incluye precio, días y condiciones: la IA solo usa lo que le digas."
            >
              <textarea
                rows={3}
                maxLength={LIMITS.brief}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                placeholder="Los miércoles, 2x1 en aguachile de 1 a 6 de la tarde, solo en el restaurante"
                className={`${INPUT} h-auto py-2`}
              />
            </Field>
            {problem('ia')}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void write()}
                disabled={busy !== null || !canWrite || brief.trim().length < 10}
                className={BUTTON.dark}
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                {busy === 'ia' ? 'Escribiendo…' : 'Escribir textos'}
              </button>
              <p className="min-w-0 flex-1 basis-48 text-sm text-[#48606A]">
                {state.ai.simulated
                  ? 'Texto de ejemplo: no hay una clave de IA configurada.'
                  : state.ai.source === 'restia'
                    ? `Usa 1 crédito de IA. Te quedan ${state.ai.creditsLeft} este mes.`
                    : state.ai.source === 'propia'
                      ? 'Se cobra a tu propia clave de IA.'
                      : 'No hay créditos de IA disponibles. Puedes escribir los textos a mano.'}
              </p>
            </div>
            {previous && (
              <Notice kind="ok">
                Revisa los textos antes de publicar.{' '}
                <button
                  type="button"
                  onClick={() => {
                    applyTexts(previous);
                    setPrevious(null);
                  }}
                  className="min-h-[24px] font-semibold underline"
                >
                  Volver a los textos anteriores
                </button>
              </Notice>
            )}
          </section>

          <section className={CARD}>
            <h2 className="text-base font-bold">Textos</h2>
            <Field label="Título">
              <input
                required
                minLength={3}
                maxLength={LIMITS.title}
                value={draft.title}
                onChange={(e) => edit({ title: e.target.value })}
                className={INPUT}
              />
            </Field>
            <Field label="Frase corta (opcional)">
              <input
                maxLength={LIMITS.subtitle}
                value={draft.subtitle}
                onChange={(e) => edit({ subtitle: e.target.value })}
                className={INPUT}
              />
            </Field>
            <Field
              label="Puntos clave (opcional)"
              hint={`Uno por renglón, hasta ${LIMITS.highlights}.`}
            >
              <textarea
                rows={3}
                value={points}
                onChange={(e) => setPoints(e.target.value)}
                className={`${INPUT} h-auto py-2`}
              />
            </Field>
            <Field label="Descripción (opcional)">
              <textarea
                rows={4}
                maxLength={LIMITS.body}
                value={draft.body}
                onChange={(e) => edit({ body: e.target.value })}
                className={`${INPUT} h-auto py-2`}
              />
            </Field>
            <Field label="Condiciones (opcional)">
              <textarea
                rows={2}
                maxLength={LIMITS.terms}
                value={draft.terms}
                onChange={(e) => edit({ terms: e.target.value })}
                className={`${INPUT} h-auto py-2`}
              />
            </Field>
          </section>

          <section className={CARD}>
            <h2 className="text-base font-bold">Foto y colores</h2>
            {problem('foto')}
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              <button
                type="button"
                aria-pressed={draft.imageId === null}
                onClick={() => edit({ imageId: null })}
                className={`flex aspect-[4/3] items-center justify-center rounded-lg border-2 text-sm ${
                  draft.imageId === null ? 'border-[#103D40] font-bold' : 'border-[#DFE5E8]'
                }`}
              >
                Sin foto
              </button>
              {state.photos.map((photo, index) => (
                <button
                  key={photo.id}
                  type="button"
                  aria-pressed={draft.imageId === photo.id}
                  aria-label={`Usar foto ${index + 1}`}
                  onClick={() => edit({ imageId: photo.id })}
                  className={`aspect-[4/3] overflow-hidden rounded-lg border-2 ${
                    draft.imageId === photo.id ? 'border-[#103D40]' : 'border-transparent'
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={apiClient.storeImageUrl(photo.id)}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                </button>
              ))}
              {state.hasStore && state.photos.length < STORE_DESIGN_LIMITS.photos && (
                <label className="flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-[#8FA0A8] text-center text-sm focus-within:border-[#103D40]">
                  <ImagePlus className="h-5 w-5" aria-hidden="true" />
                  {busy === 'foto' ? 'Subiendo…' : 'Subir foto'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={busy !== null}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void addPhoto(file);
                    }}
                    className="sr-only"
                  />
                </label>
              )}
            </div>
            <p className="text-xs text-[#48606A]">
              {state.photos.length >= STORE_DESIGN_LIMITS.photos
                ? `Ya tienes ${STORE_DESIGN_LIMITS.photos} fotos. Para subir otra, quita una en Diseño de tu tienda.`
                : 'Son las mismas fotos de Diseño de tu tienda.'}
            </p>
            <div className="grid grid-cols-3 gap-3">
              {COLORS.map(([key, label]) => (
                <Field key={key} label={label}>
                  <input
                    type="color"
                    value={draft[key].toLowerCase()}
                    onChange={(e) => edit({ [key]: e.target.value.toUpperCase() })}
                    className="h-11 w-full rounded-xl border border-[#DFE5E8] bg-white p-1"
                  />
                </Field>
              ))}
            </div>
            <Field label="Letra del título">
              <select
                value={draft.font}
                onChange={(e) => edit({ font: e.target.value as StoreFont })}
                className={INPUT}
              >
                {STORE_FONTS.map((font) => (
                  <option key={font} value={font}>
                    {STORE_FONT_LABELS[font]}
                  </option>
                ))}
              </select>
            </Field>
            {state.design && (
              <button
                type="button"
                onClick={() => {
                  const { primary, accent, background, font } = state.design!;
                  edit({ primary, accent, background, font });
                }}
                className={BUTTON.plain}
              >
                Usar los colores de mi tienda
              </button>
            )}
          </section>

          <section className={CARD}>
            <h2 className="text-base font-bold">Botón, cupón y fecha</h2>
            <Field label="Al tocar el botón">
              <select
                value={draft.buttonKind}
                onChange={(e) => pickButton(e.target.value as PromoButtonKind)}
                className={INPUT}
              >
                {Object.entries(PROMO_BUTTON_LABELS)
                  .filter(([kind]) => kind !== 'pedir' || state.hasStore)
                  .filter(([kind]) => kind !== 'formulario' || state.forms.length > 0)
                  .map(([kind, label]) => (
                    <option key={kind} value={kind}>
                      {label}
                    </option>
                  ))}
              </select>
            </Field>
            {draft.buttonKind !== 'ninguno' && (
              <Field label="Texto del botón">
                <input
                  maxLength={LIMITS.buttonText}
                  value={draft.buttonText}
                  onChange={(e) => edit({ buttonText: e.target.value })}
                  className={INPUT}
                />
              </Field>
            )}
            {needsPhone && (
              <Field label="Teléfono (10 dígitos)">
                <input
                  type="tel"
                  required
                  maxLength={30}
                  value={draft.phone}
                  onChange={(e) => edit({ phone: e.target.value })}
                  className={INPUT}
                />
              </Field>
            )}
            {draft.buttonKind === 'formulario' && (
              <Field label="Formulario" hint="Si lo apagas, el botón deja de mostrarse.">
                <select
                  required
                  value={draft.formId ?? ''}
                  onChange={(e) => edit({ formId: e.target.value || null })}
                  className={INPUT}
                >
                  <option value="">Elige uno</option>
                  {state.forms.map((form) => (
                    <option key={form.id} value={form.id}>
                      {form.title}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field
              label="Cupón (opcional)"
              hint={
                draft.couponCode && !couponLive
                  ? 'Este cupón no está vigente hoy: la página no lo muestra.'
                  : 'El cliente enseña el código en caja. No se aplica en la tienda en línea.'
              }
            >
              <select
                value={draft.couponCode ?? ''}
                onChange={(e) => edit({ couponCode: e.target.value || null })}
                className={INPUT}
              >
                <option value="">Sin cupón</option>
                {draft.couponCode && !coupon && (
                  <option value={draft.couponCode}>{draft.couponCode} (eliminado)</option>
                )}
                {state.coupons.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label} ({c.code})
                  </option>
                ))}
              </select>
            </Field>
            <div className="text-sm font-semibold">
              Último día (opcional)
              <div className="mt-1 flex items-center gap-2 font-normal">
                <DateInputMx
                  title="Último día de la promoción"
                  value={draft.endsOn}
                  onChange={(endsOn) => edit({ endsOn })}
                  className="min-h-[44px] flex-1"
                />
                {draft.endsOn && (
                  <button type="button" onClick={() => edit({ endsOn: '' })} className={BUTTON.plain}>
                    Quitar
                  </button>
                )}
              </div>
              <span className="mt-1 block text-xs font-normal text-[#48606A]">
                Al día siguiente, la página avisa que la promoción terminó.
              </span>
            </div>
          </section>

          <section className={CARD}>
            <Toggle
              label="Publicada: cualquiera con el enlace puede verla"
              checked={draft.published}
              onChange={(published) => edit({ published })}
            />
            {problem('guardar')}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy !== null} className={BUTTON.primary}>
                {busy === 'guardar' ? 'Guardando…' : 'Guardar'}
              </button>
              <button type="button" onClick={onCancel} className={BUTTON.plain}>
                Cancelar
              </button>
            </div>
          </section>
        </form>

        <section
          aria-label="Vista previa"
          className={`lg:sticky lg:top-4 ${view === 'editar' ? 'hidden lg:block' : ''}`}
        >
          <h2 className="mb-2 hidden text-sm font-semibold text-[#48606A] lg:block">
            Así se ve en el celular
          </h2>
          {/* «inert» va adentro: así la vista previa se puede desplazar */}
          <div className="overflow-y-auto rounded-2xl border border-[#C3CDD2] lg:max-h-[calc(100dvh-6rem)]">
            <div inert>
              <PromoView
                promo={{
                  ...draft,
                  title: draft.title || 'Tu título',
                  highlights,
                  buttonText: draft.buttonText || PROMO_BUTTON_TEXT[draft.buttonKind],
                  business: businessName,
                  logoId: state.design?.logoId ?? null,
                  ended: draft.endsOn !== '' && draft.endsOn < state.today,
                  coupon: couponLive ? coupon : null,
                  link: draft.buttonKind === 'ninguno' ? null : '#',
                }}
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
