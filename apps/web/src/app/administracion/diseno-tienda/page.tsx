'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, ImagePlus, Sparkles, Trash2 } from 'lucide-react';
import {
  DEFAULT_STORE_DESIGN,
  EMPTY_STORE_CONTACT,
  STORE_DESIGN_LIMITS as LIMITS,
  STORE_FONTS,
  STORE_FONT_LABELS,
  type CatalogProduct,
  type StoreDesign,
  type StoreDesignOverview,
  type StoreFont,
  type StoreImageKind,
} from '@mesa-norte/contracts';
import { StoreContactForm } from '@/components/store/StoreContactForm';
import { StoreDesignPreview } from '@/components/store/StoreDesignPreview';
import { apiClient, getStoredBranchId } from '@/lib/api-client';
import { prepareImage } from '@/lib/prepare-image';
import { ModuleNav } from '@/components/suite/ModuleNav';

const PRIMARY =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#BD400D] px-4 py-2 text-sm font-bold text-white hover:bg-[#9F350A] disabled:opacity-50';
const SECONDARY =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#DFE5E8] bg-white px-4 py-2 text-sm font-semibold hover:bg-[#EEF4F4] disabled:opacity-50';
const CARD = 'space-y-4 rounded-2xl border border-[#DFE5E8] bg-white p-5';
const FIELD = 'mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] bg-white px-3 py-2 text-sm';

const COLORS = [
  ['primary', 'Color principal'],
  ['accent', 'Botón de comprar'],
  ['background', 'Fondo'],
] as const;

interface StoreInfo {
  title: string;
  schedule: string;
  products: CatalogProduct[];
}

export default function DisenoTiendaPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [data, setData] = useState<StoreDesignOverview | null>(null);
  const [store, setStore] = useState<StoreInfo>({ title: 'Tu restaurante', schedule: '', products: [] });
  const [draft, setDraft] = useState<StoreDesign>(DEFAULT_STORE_DESIGN);
  const [brief, setBrief] = useState('');
  const [busy, setBusy] = useState<'imagen' | 'ia' | 'publicar' | 'contacto' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { session } = await apiClient.getMe();
    const branch =
      session.allowedBranches.find((b) => b.id === getStoredBranchId()) ??
      session.allowedBranches[0];
    if (!branch) throw new Error('No tienes sucursales asignadas.');
    const { storeDesign } = await apiClient.getStoreDesign(branch.id);
    const current = await apiClient.getPublicStorefront(storeDesign.slug);
    // Primero los platillos con foto: así se ve la tienda en su mejor versión
    const products = [...current.products].sort(
      (a, b) => Number(Boolean(b.imageUrl)) - Number(Boolean(a.imageUrl)),
    );
    setStore({
      title: current.config.brandTitle,
      schedule: current.config.scheduleLabel,
      products: products.slice(0, 4),
    });
    setDraft(storeDesign.published ?? DEFAULT_STORE_DESIGN);
    setData(storeDesign);
    setBranchId(branch.id);
  }, []);

  useEffect(() => {
    load().catch((err: unknown) =>
      setError(err instanceof Error ? err.message : 'No se pudo cargar el diseño.'),
    );
  }, [load]);

  const run = async (
    kind: NonNullable<typeof busy>,
    work: (branch: string) => Promise<StoreDesignOverview>,
    done?: string,
  ): Promise<StoreDesignOverview | null> => {
    if (!branchId) return null;
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      const next = await work(branchId);
      setData(next);
      if (done) setNotice(done);
      return next;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar.');
      return null;
    } finally {
      setBusy(null);
    }
  };

  const addImages = async (kind: StoreImageKind, files: File[]) => {
    const known = new Set(data?.images.map((i) => i.id));
    const next = await run('imagen', async (branch) => {
      let latest = data!;
      for (const file of files) {
        const image = await prepareImage(file, kind);
        latest = (await apiClient.addStoreImage(branch, kind, image)).storeDesign;
        setData(latest);
      }
      return latest;
    });
    const logo = next?.images.find((i) => i.kind === 'logo' && !known.has(i.id));
    if (logo) setDraft((d) => ({ ...d, logoId: logo.id }));
  };

  const removeImage = async (imageId: string) => {
    const next = await run(
      'imagen',
      async (branch) => (await apiClient.removeStoreImage(branch, imageId)).storeDesign,
    );
    if (!next) return;
    setDraft((d) => ({
      ...d,
      logoId: d.logoId === imageId ? null : d.logoId,
      heroId: d.heroId === imageId ? null : d.heroId,
    }));
  };

  const generate = async () => {
    const next = await run(
      'ia',
      async (branch) => (await apiClient.generateStoreDesign(branch, brief)).storeDesign,
      'Tus diseños están listos. Elige uno; tu tienda no cambia hasta que lo publiques.',
    );
    if (next?.proposals[0]) setDraft(next.proposals[0]);
  };

  const publish = () =>
    run(
      'publicar',
      async (branch) => (await apiClient.publishStoreDesign(branch, draft)).storeDesign,
      'Diseño publicado. Tus clientes ya lo ven en la tienda.',
    );

  const restore = async () => {
    const next = await run(
      'publicar',
      async (branch) => (await apiClient.restoreStoreDesign(branch)).storeDesign,
      'Tu tienda regresó al diseño anterior.',
    );
    if (next) setDraft(next.published ?? DEFAULT_STORE_DESIGN);
  };

  const edit = (change: Partial<StoreDesign>) => setDraft((d) => ({ ...d, ...change }));
  const logos = data?.images.filter((i) => i.kind === 'logo') ?? [];
  const photos = data?.images.filter((i) => i.kind === 'foto') ?? [];
  const canGenerate = Boolean(data && (data.ai.source || data.ai.simulated));
  const hasMaterial = Boolean(logos.length || photos.length || brief.trim());
  const pending =
    data !== null &&
    JSON.stringify(sorted(draft)) !== JSON.stringify(sorted(data.published ?? DEFAULT_STORE_DESIGN));

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex flex-wrap items-center justify-between gap-3 bg-[#103D40] px-4 py-3 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <ModuleNav />
          <h1 className="text-lg font-bold">Diseño de tu tienda en línea</h1>
        </div>
        {data && (
          <Link
            href={`/tienda?slug=${encodeURIComponent(data.slug)}`}
            target="_blank"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/15 px-3 text-sm font-semibold hover:bg-white/25"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            Ver mi tienda
          </Link>
        )}
      </header>

      <main className="mx-auto max-w-6xl space-y-5 p-4">
        {error && (
          <p
            role="alert"
            className="rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3 text-sm font-semibold text-[#9B1C1C]"
          >
            {error}
          </p>
        )}
        {notice && (
          <p
            role="status"
            className="rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3 text-sm font-semibold text-[#0B6640]"
          >
            {notice}
          </p>
        )}
        {!data && !error && <p className="p-8 text-center text-sm">Cargando tu tienda…</p>}

        {data && (
          <>
            <section className={CARD}>
              <h2 className="text-base font-extrabold">1. Logo y fotos</h2>
              <div className="flex flex-wrap items-start gap-3">
                {[...logos, ...photos].map((image) => (
                  <figure key={image.id} className="w-28 space-y-1 text-center text-xs">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={apiClient.storeImageUrl(image.id)}
                      alt={image.kind === 'logo' ? 'Tu logo' : 'Foto de tu restaurante'}
                      className={`h-24 w-28 rounded-xl border border-[#DFE5E8] ${
                        image.kind === 'logo' ? 'object-contain p-1' : 'object-cover'
                      }`}
                    />
                    <figcaption className="flex items-center justify-between">
                      <span className="font-semibold">
                        {image.kind === 'logo' ? 'Logo' : `Foto ${photos.indexOf(image) + 1}`}
                      </span>
                      <button
                        type="button"
                        aria-label={image.kind === 'logo' ? 'Quitar logo' : `Quitar foto ${photos.indexOf(image) + 1}`}
                        disabled={busy !== null}
                        onClick={() => void removeImage(image.id)}
                        className="flex h-11 w-11 items-center justify-center text-[#9B1C1C] disabled:opacity-50"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </figcaption>
                  </figure>
                ))}
                <UploadButton
                  label={logos.length ? 'Cambiar logo' : 'Subir logo'}
                  disabled={busy !== null}
                  onFiles={(files) => void addImages('logo', files.slice(0, 1))}
                />
                {photos.length < LIMITS.photos && (
                  <UploadButton
                    label="Agregar fotos"
                    multiple
                    disabled={busy !== null}
                    onFiles={(files) =>
                      void addImages('foto', files.slice(0, LIMITS.photos - photos.length))
                    }
                  />
                )}
              </div>
              <p className="text-xs text-[#48606A]">
                {busy === 'imagen'
                  ? 'Guardando imagen…'
                  : `Hasta ${LIMITS.photos} fotos de tus platillos o tu local. Usa fotos tuyas: tus clientes esperan recibir lo que ven.`}
              </p>
            </section>

            <section className={CARD}>
              <h2 className="text-base font-extrabold">2. Crea tu diseño con IA</h2>
              <label className="block text-sm font-semibold">
                Describe tu negocio en una frase
                <textarea
                  value={brief}
                  maxLength={LIMITS.brief}
                  rows={2}
                  onChange={(e) => setBrief(e.target.value)}
                  placeholder="Ej. Sushi y mariscos para la familia, ambiente relajado junto al mar."
                  className={FIELD}
                />
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className={PRIMARY}
                  disabled={busy !== null || !canGenerate || !hasMaterial}
                  onClick={() => void generate()}
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  {busy === 'ia'
                    ? 'Creando tus diseños…'
                    : data.proposals.length
                      ? 'Crear otros 3 diseños'
                      : 'Crear 3 diseños'}
                </button>
                <p className="text-xs text-[#48606A]">
                  {busy === 'ia'
                    ? 'Puede tardar hasta un minuto y medio.'
                    : data.ai.simulated
                      ? 'Propuestas de ejemplo: no hay una clave de IA configurada.'
                      : data.ai.source === 'restia'
                        ? `Usa 1 crédito de IA. Te quedan ${data.ai.creditsLeft} este mes.`
                        : data.ai.source === 'propia'
                          ? 'Se cobra a tu propia clave de IA.'
                          : 'No hay créditos de IA disponibles. Puedes personalizar tu tienda a mano en el paso 3.'}
                </p>
              </div>
              {data.proposals.length > 0 && (
                <div className="grid gap-4 md:grid-cols-3">
                  {data.proposals.map((proposal, index) => {
                    const selected = JSON.stringify(sorted(proposal)) === JSON.stringify(sorted(draft));
                    return (
                      <div key={index} className="space-y-2">
                        <StoreDesignPreview design={proposal} {...store} short />
                        <button
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setDraft(proposal)}
                          className={`min-h-[44px] w-full rounded-xl border-2 px-4 py-2 text-sm font-semibold ${
                            selected
                              ? 'border-[#103D40] bg-[#103D40] text-white'
                              : 'border-[#DFE5E8] bg-white hover:bg-[#EEF4F4]'
                          }`}
                        >
                          {selected ? `Elegido: ${proposal.name}` : `Elegir ${proposal.name}`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className={CARD}>
              <h2 className="text-base font-extrabold">3. Ajusta y publica</h2>
              <div className="grid gap-6 lg:grid-cols-[1fr_390px]">
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    {COLORS.map(([key, label]) => (
                      <label key={key} className="block text-sm font-semibold">
                        {label}
                        <input
                          type="color"
                          value={draft[key].toLowerCase()}
                          onChange={(e) => edit({ [key]: e.target.value.toUpperCase() })}
                          className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] bg-white p-1"
                        />
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-[#48606A]">
                    Si un color dificulta la lectura, la tienda ajusta el texto o el fondo sola.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-sm font-semibold">
                      Letra de los títulos
                      <select
                        value={draft.font}
                        onChange={(e) => edit({ font: e.target.value as StoreFont })}
                        className={FIELD}
                      >
                        {STORE_FONTS.map((font) => (
                          <option key={font} value={font}>
                            {STORE_FONT_LABELS[font]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-sm font-semibold">
                      Foto de portada
                      <select
                        value={draft.heroId ?? ''}
                        onChange={(e) => edit({ heroId: e.target.value || null })}
                        className={FIELD}
                      >
                        <option value="">Sin foto, solo color</option>
                        {photos.map((photo, index) => (
                          <option key={photo.id} value={photo.id}>
                            Foto {index + 1}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {logos.length > 0 && (
                    <label className="flex min-h-[44px] items-center gap-2 text-sm font-semibold">
                      <input
                        type="checkbox"
                        checked={draft.logoId !== null}
                        onChange={(e) =>
                          edit({ logoId: e.target.checked ? logos[logos.length - 1]!.id : null })
                        }
                        className="h-5 w-5 accent-[#103D40]"
                      />
                      Mostrar mi logo
                    </label>
                  )}
                  <label className="block text-sm font-semibold">
                    Frase de bienvenida
                    <input
                      value={draft.tagline}
                      maxLength={LIMITS.tagline}
                      onChange={(e) => edit({ tagline: e.target.value })}
                      className={FIELD}
                    />
                  </label>
                  <label className="block text-sm font-semibold">
                    Descripción
                    <textarea
                      value={draft.description}
                      maxLength={LIMITS.description}
                      rows={3}
                      onChange={(e) => edit({ description: e.target.value })}
                      className={FIELD}
                    />
                  </label>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      className={PRIMARY}
                      disabled={busy !== null || !pending}
                      onClick={() => void publish()}
                    >
                      {busy === 'publicar'
                        ? 'Publicando…'
                        : pending
                          ? 'Publicar en mi tienda'
                          : 'Ya está publicado'}
                    </button>
                    {data.canRestore && (
                      <button
                        type="button"
                        className={SECONDARY}
                        disabled={busy !== null}
                        onClick={() => void restore()}
                      >
                        Volver al diseño anterior
                      </button>
                    )}
                    <button
                      type="button"
                      className={SECONDARY}
                      disabled={busy !== null}
                      onClick={() => setDraft(DEFAULT_STORE_DESIGN)}
                    >
                      Usar diseño de Restia
                    </button>
                  </div>
                </div>
                <StoreDesignPreview design={draft} {...store} />
              </div>
            </section>

            <section className={CARD}>
              <h2 className="text-base font-extrabold">4. Contacto, redes y facturación</h2>
              <StoreContactForm
                saved={{ ...EMPTY_STORE_CONTACT, ...data.contact }}
                selfInvoice={data.selfInvoice === true}
                busy={busy !== null}
                onSave={async (contact) => {
                  const next = await run(
                    'contacto',
                    async (branch) => (await apiClient.saveStoreContact(branch, contact)).storeDesign,
                    'Datos guardados. Tus clientes ya los ven en la tienda.',
                  );
                  return next && { ...EMPTY_STORE_CONTACT, ...next.contact };
                }}
              />
            </section>
          </>
        )}
      </main>
    </div>
  );
}

/** Comparar sin depender del orden en que llegan los campos */
const sorted = (design: StoreDesign) =>
  Object.entries(design).sort(([a], [b]) => a.localeCompare(b));

function UploadButton({
  label,
  multiple = false,
  disabled,
  onFiles,
}: {
  label: string;
  multiple?: boolean;
  disabled: boolean;
  onFiles: (files: File[]) => void;
}) {
  return (
    <label
      className={`flex h-24 w-28 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#9FB3BA] text-center text-xs font-semibold focus-within:border-[#103D40] hover:bg-[#EEF4F4] ${
        disabled ? 'pointer-events-none opacity-50' : ''
      }`}
    >
      <ImagePlus className="h-5 w-5" aria-hidden="true" />
      {label}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple={multiple}
        disabled={disabled}
        className="sr-only"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </label>
  );
}
